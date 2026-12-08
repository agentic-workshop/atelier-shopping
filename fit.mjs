import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const axes = ['palette', 'surface', 'light', 'motif'];
const paletteKeys = ['bg', 'surface', 'text', 'muted', 'accent', 'accent-text', 'border', 'detail', 'highlight'];
const surfaceKeys = ['texture', 'plate', 'profile'];
const motifKeys = ['mark', 'signal-mark', 'mark-size', 'mark-position', 'mark-turn', 'pin'];
const artworkKeys = ['artwork-crop', 'artwork-position', 'artwork-angle', 'artwork-rise'];
const emptyFit = '/* Apply an Atelier material with npm run fit -- --base NN. */\n';
const surfaceAssetPattern = /^(\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;

function declarations(rule) {
  return Object.fromEntries(
    [...rule.matchAll(/--mk-([a-z-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()])
  );
}

function readKits(css) {
  const defaultRule = css.match(/\.material-kit\s*\{([^}]+)\}/)?.[1] ?? '';
  const defaults = declarations(defaultRule);
  const families = [...css.matchAll(/\.material-kit:is\(\[data-family="([a-z]+)" i\]([^)]*)\)\s*\{([^}]+)\}/g)];
  const artworkRules = [...css.matchAll(/^\.material-kit--sample((?::is\([^)]*\)|\[data-(?:kit|family)="[^"]+"\])?)\s*\{([^}]+)\}/gm)]
    .map(([, selector, body]) => ({
      selector, tokens: Object.fromEntries(Object.entries(declarations(body)).filter(([key]) => artworkKeys.includes(key))),
    }));
  const kits = new Map();
  for (const [, id, label, body] of css.matchAll(/\.material-kit\[data-kit="(\d{2})"\]\s*\{\s*\/\* ([^*]+) \*\/([^}]+)\}/g)) {
    const familyRule = families.find(([, , selectors]) => selectors.includes(`[data-kit="${id}"]`));
    if (!familyRule) throw new Error(`Material kit ${id} has no construction family.`);
    const [, family, , familyBody] = familyRule;
    const artwork = {'artwork-rise': '0%'};
    for (const {selector, tokens} of artworkRules) {
      if (!selector || selector.includes(`[data-family="${family}"]`) || selector.includes(`[data-kit="${id}"]`)) {
        Object.assign(artwork, tokens);
      }
    }
    kits.set(id, { label, family, artwork, tokens: { ...defaults, ...declarations(familyBody), ...declarations(body) } });
  }
  if (kits.size !== 50) throw new Error('Expected the 50 reviewed Atelier material kits.');
  return kits;
}

function swatchId(value) {
  if (!/^\d{1,2}$/.test(String(value)) || Number(value) < 1 || Number(value) > 50) {
    throw new Error(`Choose an Atelier swatch ID from 01 to 50. Received ${JSON.stringify(value)}.`);
  }
  return String(value).padStart(2, '0');
}

export function surfaceAssetName(id, source) {
  const asset = typeof source === 'string' && source.startsWith('assets/') ? source.slice('assets/'.length) : '';
  if (surfaceAssetPattern.exec(asset)?.[1] !== swatchId(id)) {
    throw new Error(`Atelier swatch ${id} has an invalid source image path.`);
  }
  return asset;
}

async function readSurface(root, id, recipe) {
  const directory = join(root, 'surface-sources');
  const entries = JSON.parse(await readFile(join(directory, 'index.json'), 'utf8'));
  const matching = entries.filter((entry) => String(entry.id).padStart(2, '0') === id);
  if (matching.length !== 1 || matching[0].name !== recipe.label) {
    throw new Error(`Atelier swatch ${id} does not match the offline artwork catalogue.`);
  }
  const {image, sha256} = matching[0];
  const name = surfaceAssetName(id, image);
  const bytes = await readFile(join(directory, name));
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error(`Atelier swatch ${id} does not match its recorded artwork checksum.`);
  }
  for (const key of artworkKeys) {
    if (!recipe.artwork[key]) throw new Error(`Atelier swatch ${id} has no ${key} in the source recipe.`);
  }
  return {name, image, bytes};
}

function materialFit(selection) {
  const base = swatchId(selection.base);
  return { schemaVersion: 1, base, ...Object.fromEntries(axes.map((axis) => [axis, swatchId(selection[axis] ?? base)])) };
}

function addTokens(overrides, recipe, keys) {
  for (const key of keys) {
    if (!recipe.tokens[key]) throw new Error(`${recipe.label} has no source token for ${key}.`);
    overrides[key] = recipe.tokens[key];
  }
}

function composeCss(kits, fit, surface) {
  const overrides = {};
  if (fit.palette !== fit.base) addTokens(overrides, kits.get(fit.palette), paletteKeys);
  if (fit.surface !== fit.base) addTokens(overrides, kits.get(fit.surface), surfaceKeys);
  if (fit.motif !== fit.base) addTokens(overrides, kits.get(fit.motif), motifKeys);
  if (fit.light !== fit.base) {
    // The published sheets share a neutral cast. Project the selected light using the
    // recipe's highlight, detail and construction family on the existing seam and rims.
    const { family, tokens } = kits.get(fit.light);
    const cast = {
      technical: 'linear-gradient(154deg, var(--mk-glint), transparent 14% 50%, var(--mk-shadow) 52%, transparent 73%)',
      optical: 'radial-gradient(ellipse at 24% 14%, var(--mk-glint), transparent 65%), radial-gradient(ellipse at 95% 94%, var(--mk-shadow), transparent 52%)',
      botanical: 'linear-gradient(132deg, var(--mk-glint), transparent 53%, var(--mk-shadow) 88%)',
      spectral: 'linear-gradient(142deg, transparent 19%, var(--mk-glint) 31%, transparent 47%, var(--mk-shadow) 78%, transparent 94%)',
      tailored: 'linear-gradient(111deg, var(--mk-glint), transparent 32% 49%, var(--mk-shadow) 62%, transparent 90%)',
      mineral: 'linear-gradient(162deg, var(--mk-glint), transparent 25% 61%, var(--mk-shadow) 83%)',
    };
    overrides.glint = `color-mix(in srgb, ${tokens.highlight} 44%, transparent)`;
    overrides.shadow = `color-mix(in srgb, color-mix(in srgb, ${tokens.detail}, #000 57%) 58%, transparent)`;
    overrides.cast = cast[family];
  }
  const { tokens } = kits.get(fit.palette);
  const [red, green, blue] = tokens.bg.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16));
  const scheme = red * .2126 + green * .7152 + blue * .0722 >= 128 ? 'light' : 'dark';
  const provenance = ['base', ...axes].map((axis) => `${axis} ${fit[axis]} (${kits.get(fit[axis]).label})`).join(', ');
  const properties = Object.entries({...overrides, ...kits.get(fit.surface).artwork})
    .map(([key, value]) => `  --mk-${key}: ${value};\n`).join('');
  return `/* Generated by fit.mjs. ${provenance}.\n   Surface artwork: Atelier ${surface.image}. */\n@import "./material-kits.css";\n@import "./adapter.css";\n\n.material-kit[data-kit="${fit.base}"] {\n  color-scheme: ${scheme};\n${properties}  --mk-artwork-image: url("./surface/${surface.name}");\n}\n`;
}

async function writeChanged(path, previous, next) {
  if (previous !== next) await writeFile(path, next);
}

async function readOptional(path, encoding) {
  try {
    return await readFile(path, encoding);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function removeStaleSurfaces(directory, active) {
  const entries = await readdir(directory, {withFileTypes: true}).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  for (const entry of entries) {
    if (entry.isFile() && entry.name !== active && surfaceAssetPattern.test(entry.name)) {
      await rm(join(directory, entry.name), {force: true});
    }
  }
}

export async function applyMaterialFit(root, requested) {
  const configPath = join(root, 'material-fit.json');
  const htmlPath = join(root, 'public/index.html');
  const cssPath = join(root, 'public/materials/fit.css');
  const surfaceDir = join(root, 'public/materials/surface');
  const [previousConfig, previousHtml, previousCss] = await Promise.all([
    readOptional(configPath, 'utf8'), readFile(htmlPath, 'utf8'), readOptional(cssPath, 'utf8'),
  ]);
  const saved = previousConfig ? JSON.parse(previousConfig) : undefined;
  if (requested === undefined && saved && saved.schemaVersion !== 1) throw new Error('Unsupported material-fit.json schemaVersion.');
  const fit = requested ?? saved;
  const stamp = /(<html\b[^>]*\bdata-fit-desk="(?:actions|shopping|briefing|research)")(?: class="material-kit" data-kit="\d{2}" data-family="[a-z]+"(?: data-fit-surface="\d{2}")?)?>/;
  if (!stamp.test(previousHtml)) throw new Error('Missing data-fit-desk marker in public/index.html.');
  if (!fit) {
    await writeChanged(cssPath, previousCss, emptyFit);
    await writeChanged(htmlPath, previousHtml, previousHtml.replace(stamp, '$1>'));
    await removeStaleSurfaces(surfaceDir);
    return;
  }
  const configured = materialFit(fit);
  const kits = readKits(await readFile(join(root, 'public/materials/material-kits.css'), 'utf8'));
  const surface = await readSurface(root, configured.surface, kits.get(configured.surface));
  const css = composeCss(kits, configured, surface);
  const { family } = kits.get(configured.base);
  const html = previousHtml.replace(stamp, `$1 class="material-kit" data-kit="${configured.base}" data-family="${family}" data-fit-surface="${configured.surface}">`);
  const surfacePath = join(surfaceDir, surface.name);
  const previousSurface = await readOptional(surfacePath);
  if (!previousSurface?.equals(surface.bytes)) {
    await mkdir(surfaceDir, {recursive: true});
    await writeFile(surfacePath, surface.bytes);
  }
  await writeChanged(cssPath, previousCss, css);
  await writeChanged(htmlPath, previousHtml, html);
  await writeChanged(configPath, previousConfig, JSON.stringify(configured, null, 2) + '\n');
  await removeStaleSurfaces(surfaceDir, surface.name);
  return surface.name;
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  try {
    const options = Object.fromEntries(['base', ...axes].map((key) => [key, {type: 'string'}]));
    options.list = {type: 'boolean'};
    const { values } = parseArgs({ options });
    const root = fileURLToPath(new URL('.', import.meta.url));
    if (values.list) {
      const kits = readKits(await readFile(join(root, 'public/materials/material-kits.css'), 'utf8'));
      for (const [id, {label, family}] of kits) console.log(`${id}  ${label} (${family})`);
    } else {
      if (!values.base) throw new Error('Use npm run fit -- --base NN [--palette NN] [--surface NN] [--light NN] [--motif NN], or --list.');
      const configured = materialFit(values);
      await applyMaterialFit(root, configured);
      console.log(`Applied Atelier material ${configured.base} with surface ${configured.surface}. Saved material-fit.json and public/materials/fit.css.`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
