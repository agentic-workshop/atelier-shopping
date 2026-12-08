import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMaterialFit } from './fit.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dist = resolve(root, 'dist');
const surface = await applyMaterialFit(root);
const surfaceRoute = '/materials/surface';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const assets = {};
async function walk(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const entry of entries) {
    const path = join(dir, entry.name);
    const name = `${prefix}/${entry.name}`;
    if (name === surfaceRoute) continue;
    if (entry.isDirectory()) await walk(path, name);
    else if (entry.isFile()) assets[name] = { contentType: mime[extname(entry.name).toLowerCase()] ?? 'application/octet-stream', data: (await readFile(path)).toString('base64') };
    else throw new Error(`Unsupported asset type: ${name}`);
  }
}
const metadata = JSON.parse(await readFile(resolve(root, 'public/desk.json'), 'utf8'));
await walk(resolve(root, 'public'));
if (surface) {
  const route = `${surfaceRoute}/${surface}`;
  const image = await readFile(join(root, 'public', route));
  assets[route] = {contentType: mime['.webp'], data: image.toString('base64')};
}
assets['/runtime/client.js'] = {contentType: mime['.js'], data: (await readFile(resolve(root, 'runtime/client.js'))).toString('base64')};
await rm(dist, {recursive: true, force: true});
await mkdir(resolve(dist, 'server'), {recursive: true});
for (const file of ['server.js', 'store.js', 'mcp.js']) await cp(resolve(root, 'runtime', file), resolve(dist, 'server', file));
await cp(resolve(root, 'runtime/worker.js'), resolve(dist, 'server/index.js'));
await writeFile(resolve(dist, 'server/content.js'), `export const metadata = ${JSON.stringify(metadata)};\nexport const assets = ${JSON.stringify(assets)};\n`);
// Sites discovers migrations under dist/.openai/drizzle, matching its build plugin.
const migrations = resolve(dist, '.openai/drizzle');
await mkdir(resolve(migrations, 'meta'), {recursive: true});
await cp(resolve(root, 'runtime/schema.sql'), resolve(migrations, '0000_initial.sql'));
await writeFile(resolve(migrations, 'meta/_journal.json'), JSON.stringify({version:'7', dialect:'sqlite', entries:[{idx:0,version:'6',when:0,tag:'0000_initial',breakpoints:true}]}, null, 2) + '\n');
try {
  const manifest = JSON.parse(await readFile(resolve(root, '.openai/hosting.json'), 'utf8'));
  if (!manifest.project_id || manifest.d1 !== 'DB' || !manifest.capabilities?.includes('mcp')) throw new Error('Hosting manifest must contain project_id, d1 DB, and mcp capability');
  await writeFile(resolve(dist, '.openai/hosting.json'), JSON.stringify(manifest, null, 2) + '\n');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  console.log('Local build only: provide a real Site ID before generating hosting configuration.');
}
console.log('Built dist/server and D1 migration.');
