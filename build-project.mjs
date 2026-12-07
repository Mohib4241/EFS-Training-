// Production build of the Project frontend (index.html + Custom-Script + Custom-style + Pages(fix) + Data + Assets) into dist-project/.
// Code splitting: every page and every machine module is its own chunk. Stylesheets and page markup are separate hashed files that
// the page host attaches only while that page is open. `main` keeps using build.mjs and dist/.
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('./', import.meta.url));
const dist = join(root, 'dist-project');
const out = join(dist, 'static');
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 10);
const url = (file) => `/${relative(dist, file).split(sep).join('/')}`;
const posix = (file) => relative(root, file).split(sep).join('/');
const slug = (path) => path.toLowerCase().replace(/\.[a-z]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(path);
    } else {
      yield path;
    }
  }
}
const filesIn = async (dir, test) => {
  const found = [];
  for await (const file of walk(join(root, dir))) {
    if (test(file)) {
      found.push(file);
    }
  }
  return found.sort();
};

await rm(dist, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// JavaScript: one entry, everything else reached by dynamic import().
const js = await build({
  entryPoints: { app: join(root, 'Custom-Script/app.js') },
  outdir: out, entryNames: '[name]-[hash]', chunkNames: 'chunks/[name]-[hash]',
  bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', metafile: true, legalComments: 'none', write: true,
  logLevel: 'warning',
});

// Stylesheets: the shared one is linked from index.html; every other one is its own file, named by its source path.
const sharedCss = 'Custom-style/Shared/Shared.css';
const cssSources = [
  ...(await filesIn('Custom-style', (f) => f.endsWith('.css'))),
  ...(await filesIn('Pages(fix)', (f) => f.endsWith('.css'))),
].map(posix).filter((path) => path === sharedCss || !/^Custom-style\/(Shared|Navigation)\//.test(path));
const css = await build({
  entryPoints: Object.fromEntries(cssSources.map((path) => [`css/${slug(path)}`, join(root, path)])),
  outdir: out, entryNames: '[dir]/[name]-[hash]', assetNames: 'assets/[name]-[hash]',
  bundle: true, minify: true, loader: { '.woff2': 'file', '.svg': 'file' }, metafile: true, write: true, logLevel: 'warning',
});

const manifest = {};
for (const [outputPath, meta] of Object.entries(css.metafile.outputs)) {
  if (meta.entryPoint) {
    manifest[meta.entryPoint] = url(join(root, outputPath));
  }
}

// Page markup: small fragments, hashed so they cache for a year.
await mkdir(join(out, 'html'), { recursive: true });
for (const file of await filesIn('Pages(fix)', (f) => f.endsWith('.html'))) {
  const body = await readFile(file);
  const name = `html/${slug(posix(file))}-${hash(body)}.html`;
  await writeFile(join(out, name), body);
  manifest[posix(file)] = `/static/${name}`;
}

// index.html: point at the hashed files, preload the entry's static imports, embed the manifest (data, not script).
const entry = Object.entries(js.metafile.outputs).find(([, meta]) => meta.entryPoint?.endsWith('Custom-Script/app.js'));
const entryFile = join(root, entry[0]);
const preload = entry[1].imports.filter((item) => item.kind === 'import-statement').map((item) => url(join(root, item.path)));
let html = await readFile(join(root, 'index.html'), 'utf8');
const swap = (from, to) => {
  if (html.split(from).length !== 2) {
    throw new Error(`index.html must contain ${from} exactly once`);
  }
  html = html.replace(from, to);
};
swap('/Custom-style/Shared/Shared.css', manifest[sharedCss]);
swap('<script type="module" src="/Custom-Script/app.js"></script>', `${preload.map((href) => `<link rel="modulepreload" href="${href}">`).join('')}<script type="module" src="${url(entryFile)}"></script>`);
swap('<script type="application/json" id="asset-manifest">{}</script>', `<script type="application/json" id="asset-manifest">${JSON.stringify(manifest)}</script>`);
await writeFile(join(dist, 'index.html'), html);

// Data fixtures and static assets are copied as they are (revalidated, not hashed). Fonts are already inside the CSS build.
const copyTree = async (from, to, test = () => true) => {
  for (const file of await filesIn(from, test)) {
    const target = join(dist, to, relative(join(root, from), file));
    await mkdir(dirname(target), { recursive: true });
    await copyFile(file, target);
  }
};
await copyTree('Data', 'Data', (f) => f.endsWith('.json'));
await copyTree('Assets/Audio', 'Assets/Audio');
await copyTree('Assets/Icons', 'Assets/Icons');
await copyTree('Assets/Images', 'Assets/Images', (f) => /\.(png|jpe?g|webp|svg)$/.test(f));
await copyTree('Assets/Models', 'Assets/Models', (f) => /\.(glb|gltf|bin|png|jpe?g)$/.test(f));

// Pre-compress text files once so the server never compresses per request.
const quality = process.env.FAST_BUILD ? 4 : 11;
let raw = 0;
const sizes = new Map();
for await (const file of walk(dist)) {
  if (!['.js', '.css', '.html', '.json', '.svg'].includes(extname(file))) {
    continue;
  }
  const body = await readFile(file);
  const gz = gzipSync(body, { level: 9 });
  await writeFile(`${file}.gz`, gz);
  await writeFile(`${file}.br`, brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
  sizes.set(url(file), { raw: body.length, gzip: gz.length });
  raw += body.length;
}
const size = (path) => sizes.get(path)?.gzip ?? 0;
const first = ['/index.html', manifest[sharedCss], url(entryFile), ...preload];
const kb = (bytes) => (bytes / 1024).toFixed(1);
console.log(`First load (index.html + shared css + entry + ${preload.length} preloaded chunks): ${kb(first.reduce((sum, path) => sum + size(path), 0))} KB gzip`);
console.log(`Chunks: ${[...sizes.keys()].filter((path) => path.startsWith('/static/chunks/')).length}, stylesheets: ${cssSources.length}, pages: ${Object.keys(manifest).filter((key) => key.endsWith('.html')).length}`);
console.log(`Built Project frontend: dist-project/ (${kb(raw)} KB of text before compression)`);
