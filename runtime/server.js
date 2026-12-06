import {mcpMessage} from './mcp.js';
import {DeskError, object, openStore} from './store.js';

const protectedHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function reply(payload, status = 200, headers = {}) {
  return Response.json(payload, {status, headers: {...protectedHeaders, ...headers}});
}

function empty(status, headers = {}) {
  return new Response(null, {status, headers: {...protectedHeaders, ...headers}});
}

function rejectMethod(...methods) {
  return reply({message: 'Method not allowed.'}, 405, {Allow: methods.join(', ')});
}

async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new DeskError(415, 'Send JSON with Content-Type: application/json.');
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  if (reader) {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 65_536) {
        await reader.cancel();
        throw new DeskError(413, 'The request exceeds 64 KB.');
      }
      text += decoder.decode(value, {stream: true});
    }
    text += decoder.decode();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new DeskError(400, 'The request is not valid JSON.');
  }
}

function access(request, path, {ownerId, ownerEmail, localMode}) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (path === '/mcp' && (origin || fetchSite)) {
    throw new DeskError(403, 'Use the private Site tool connection for Dot operations.');
  }
  if (request.method === 'POST' && path === '/api/desk' && origin !== new URL(request.url).origin) {
    throw new DeskError(403, 'Send desk edits from the same Site.');
  }
  if (localMode) return 'local-owner';
  if (!ownerId && !ownerEmail) throw new DeskError(503, 'The private owner boundary has not been configured.');
  const identity = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  if (!identity || !email) throw new DeskError(401, 'Sign in to this private Site.');
  if ((ownerId && identity !== ownerId) || (ownerEmail && email.toLowerCase() !== ownerEmail)) {
    throw new DeskError(403, 'This desk is available to its owner.');
  }
  return identity;
}

export async function serveDesk(request, {db, metadata, getAsset, ownerId, ownerEmail, localMode = false}) {
  const path = new URL(request.url).pathname;
  try {
    const scope = access(request, path, {ownerId, ownerEmail, localMode});
    if (path === '/mcp') {
      if (request.method !== 'POST') return rejectMethod('POST');
      if (!db) throw new DeskError(503, 'Desk storage is unavailable.');
      const response = await mcpMessage(await readJson(request), openStore(db, metadata, scope), metadata);
      return response === null ? empty(202) : reply(response);
    }
    if (path === '/api/desk') {
      if (!db) throw new DeskError(503, 'Desk storage is unavailable.');
      const store = openStore(db, metadata, scope);
      if (request.method === 'GET') {
        const match = /^"desk-(\d+)"$/.exec(request.headers.get('if-none-match') ?? '');
        const state = await store.read(match ? Number(match[1]) : -1);
        const tag = '"desk-' + state.revision + '"';
        if (state.items === null) return empty(304, {ETag: tag});
        return reply({kind: metadata.kind, ...state}, 200, {ETag: tag});
      }
      if (request.method !== 'POST') return rejectMethod('GET', 'POST');
      const body = await readJson(request);
      if (!object(body) || !['seed', 'create', 'update', 'comment', 'remove'].includes(body.action)) {
        throw new DeskError(400, 'Unknown desk operation.');
      }
      const {action, operationId, id, fields, expectedVersion, text, seeds} = body;
      if (action === 'seed') {
        if (!localMode) return reply({demoFixtures: false});
        return reply(await store.mutate('human', {action, operationId, seeds}));
      }
      const operation = {action, operationId, id, fields, expectedVersion, text};
      return reply(await store.mutate('human', operation));
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return rejectMethod('GET', 'HEAD');
    const asset = await getAsset(path === '/' ? '/index.html' : path);
    if (!asset) return reply({message: 'Not found.'}, 404);
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      headers: {...protectedHeaders, 'Content-Type': asset.contentType},
    });
  } catch (failure) {
    if (failure instanceof DeskError) return reply({message: failure.message}, failure.status);
    console.error('Desk request failed:', failure instanceof Error ? failure.name : 'unknown error');
    return reply({message: 'The desk could not complete this request.'}, 500);
  }
}
