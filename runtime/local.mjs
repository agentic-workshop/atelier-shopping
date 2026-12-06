import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {mkdir, readFile} from 'node:fs/promises';
import {isAbsolute, relative, resolve, dirname, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {serveDesk} from './server.js';

const here = dirname(fileURLToPath(import.meta.url));
const app = dirname(here);
const publicFiles = resolve(app, 'public');
const {values} = parseArgs({options: {
  port: {type: 'string', default: '4173'},
  db: {type: 'string', default: resolve(app, '.data', 'desk.sqlite')},
}});
const port = Number(values.port);
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error('Provide a valid port.');
const dbPath = values.db === ':memory:' ? values.db : resolve(values.db);
if (dbPath !== ':memory:') await mkdir(dirname(dbPath), {recursive: true});
const native = new DatabaseSync(dbPath);
native.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
native.exec(await readFile(resolve(here, 'schema.sql'), 'utf8'));

const db = {
  prepare(sql) {
    const prepared = native.prepare(sql);
    return {
      bind(...values) {
        return {
          first: () => prepared.get(...values),
          run: () => ({meta: {changes: prepared.run(...values).changes}}),
        };
      },
    };
  },
  batch(statements) {
    native.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(statement => statement.run());
      native.exec('COMMIT');
      return results;
    } catch (error) {
      native.exec('ROLLBACK');
      throw error;
    }
  },
};

const metadata = JSON.parse(await readFile(resolve(publicFiles, 'desk.json'), 'utf8'));
const mime = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function getAsset(path) {
  const name = path === '/runtime/client.js' ? resolve(here, 'client.js') : resolve(publicFiles, '.' + path);
  const suffix = relative(publicFiles, name);
  if (path !== '/runtime/client.js' && (suffix.startsWith('..') || isAbsolute(suffix))) return null;
  try {
    return {body: await readFile(name), contentType: mime[extname(name)] ?? 'application/octet-stream'};
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

const listener = createServer(async (incoming, outgoing) => {
  const host = incoming.headers.host;
  const localPort = listener.address().port;
  if (![('127.0.0.1:' + localPort), ('localhost:' + localPort)].includes(host)) {
    outgoing.writeHead(403).end('Local desk requires the loopback host.');
    return;
  }
  try {
    if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//')) {
      outgoing.writeHead(400).end('Invalid local request path.');
      return;
    }
    const request = new Request('http://' + host + incoming.url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(incoming.method === 'GET' || incoming.method === 'HEAD' ? {} : {body: Readable.toWeb(incoming), duplex: 'half'}),
    });
    const response = await serveDesk(request, {db, metadata, getAsset, localMode: true});
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end('Local desk could not complete the request.');
  }
});
listener.listen(port, '127.0.0.1', () => {
  console.log(metadata.title + ' is ready at http://127.0.0.1:' + listener.address().port);
});
