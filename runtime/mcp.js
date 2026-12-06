import {DeskError, object} from './store.js';

const version = '2026-07-28';

function input(properties, required) {
  return {type: 'object', properties, required, additionalProperties: false};
}

const id = {type: 'string', description: 'Stable ID returned by the desk.'};
const operationId = {
  type: 'string',
  maxLength: 156,
  description: 'Unique ID for this intended action. Reuse the same ID and arguments on retry.',
};
const expectedVersion = {
  type: 'integer', minimum: 1,
  description: 'Current item version you reviewed. Refresh and reconsider if it has changed.',
};
const listeners = {tools: {}};

function editableFields(metadata, create) {
  const fields = Object.fromEntries(Object.entries(metadata.fields)
    .filter(([name]) => !['id', 'version', 'createdAt', 'updatedAt', 'comments', 'actor', 'constructor', 'prototype', '__proto__'].includes(name))
    .flatMap(([name, descriptor]) => {
      if (typeof descriptor === 'string') return [[name, {description: descriptor}]];
      const {immutable, ...schema} = descriptor;
      return immutable && !create ? [] : [[name, schema]];
    }));
  return input(fields, create ? ['title', ...new Set((metadata.createRequired ?? []).filter(name => name !== 'title'))] : []);
}

function toolsFor(metadata) {
  return [
    {
      name: 'desk_list',
      description: 'Read the owner’s private desk, including record versions and human and Dot comments. ' + metadata.description,
      inputSchema: input({}, []),
      annotations: {readOnlyHint: true, openWorldHint: false},
    },
    {
      name: 'desk_add',
      description: 'Add one record to the owner’s private desk when requested or in agreed scope.',
      inputSchema: input({operationId, fields: editableFields(metadata, true)}, ['operationId', 'fields']),
      annotations: {idempotentHint: true, destructiveHint: false, openWorldHint: false},
    },
    {
      name: 'desk_edit',
      description: 'Edit selected fields or set status on a current record. Keep other fields and all comments.',
      inputSchema: input({operationId, id, expectedVersion, fields: editableFields(metadata, false)}, ['operationId', 'id', 'expectedVersion', 'fields']),
      annotations: {idempotentHint: true, destructiveHint: false, openWorldHint: false},
    },
    {
      name: 'desk_comment',
      description: 'Add a short Dot update to one record. Avoid repeating unchanged findings.',
      inputSchema: input({operationId, id, text: {type: 'string', minLength: 1, maxLength: 6000}}, ['operationId', 'id', 'text']),
      annotations: {idempotentHint: true, destructiveHint: false, openWorldHint: false},
    },
  ];
}

function result(id, value) {
  return {jsonrpc: '2.0', id, result: value};
}

function error(id, code, message) {
  return {jsonrpc: '2.0', id, error: {code, message}};
}

function content(value, isError = false) {
  return {content: [{type: 'text', text: JSON.stringify(value)}], ...(isError ? {isError} : {})};
}

export async function mcpMessage(body, store, metadata) {
  if (!object(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return error(null, -32600, 'Invalid Request');
  }
  const {id: requestId, method, params} = body;
  if (!Object.hasOwn(body, 'id')) return null;
  if (method === 'server/discover') return result(requestId, {supportedVersions: [version], capabilities: listeners});
  if (method === 'initialize') {
    return result(requestId, {
      protocolVersion: version,
      capabilities: listeners,
      serverInfo: {name: metadata.kind + '-desk', version: '1.0.0'},
    });
  }
  if (method === 'ping') return result(requestId, {});
  if (method === 'tools/list') return result(requestId, {tools: toolsFor(metadata)});
  if (method !== 'tools/call') return error(requestId, -32601, 'Method not found');
  if (!object(params) || typeof params.name !== 'string') return error(requestId, -32602, 'Invalid params');

  try {
    const tool = toolsFor(metadata).find(candidate => candidate.name === params.name);
    if (!tool) throw new DeskError(400, 'Unknown desk tool.');
    const args = params.arguments ?? {};
    if (!object(args)) throw new DeskError(400, 'Provide tool arguments as an object.');
    for (const key of Object.keys(args)) {
      if (!Object.hasOwn(tool.inputSchema.properties, key)) throw new DeskError(400, 'Unknown tool argument: ' + key + '.');
    }
    for (const key of tool.inputSchema.required) {
      if (!Object.hasOwn(args, key)) throw new DeskError(400, 'Missing tool argument: ' + key + '.');
    }
    if (params.name === 'desk_list') {
      return result(requestId, content({...await store.read(), workflow: metadata.workflow ?? metadata.dotWorkflow ?? []}));
    }
    const {operationId, id, fields, expectedVersion, text} = args;
    if (typeof operationId !== 'string' || operationId.length > 156) {
      throw new DeskError(400, 'Provide a stable operation ID of up to 156 characters.');
    }
    const action = {desk_add: 'create', desk_edit: 'update', desk_comment: 'comment'}[params.name];
    const operation = {action, operationId, id: action === 'create' ? 'dot-' + operationId : id};
    if (fields !== undefined) operation.fields = fields;
    if (expectedVersion !== undefined) operation.expectedVersion = expectedVersion;
    if (text !== undefined) operation.text = text;
    return result(requestId, content(await store.mutate('dot', operation)));
  } catch (failure) {
    if (!(failure instanceof DeskError)) throw failure;
    return result(requestId, content({status: failure.status, message: failure.message}, true));
  }
}
