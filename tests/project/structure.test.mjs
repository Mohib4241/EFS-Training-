import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MACHINES } from '../../Custom-Script/Utils/Constants.js';
import { MACHINE_MODULES, MAINTENANCE_MODULE } from '../../Custom-Script/Config/MachineRegistry.js';
import { PAGES } from '../../Custom-Script/Config/Routes.js';

// What a learner would meet as a blank page or a 404: a file that is not where the code says it is, a stylesheet that
// belongs to another machine, JavaScript written into markup, or a name that must not be shipped. Nothing here needs a
// browser: it reads the shipped tree from disk.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHIPPED = ['Custom-Script', 'Custom-style', 'Pages(fix)', 'Data'];

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : [path];
});
const shipped = SHIPPED.flatMap((dir) => files(join(ROOT, dir)));
const ofType = (...extensions) => shipped.filter((path) => extensions.some((ext) => path.endsWith(ext)));
const text = (path) => readFileSync(path, 'utf8');
const rel = (path) => relative(ROOT, path);

// ---- the nine machines ------------------------------------------------------------------------------------------
test('every machine has its own component, state, config, scene and stylesheet on disk', () => {
  assert.equal(MACHINES.length, 9);
  for (const { id, component } of MACHINES) {
    for (const file of [`${component}.js`, `${component}State.js`, `${component}Config.js`, `${component}Scene.js`]) {
      assert.ok(existsSync(join(ROOT, 'Custom-Script/Components', component, file)), `${id}: ${file}`);
    }
    assert.ok(existsSync(join(ROOT, 'Custom-style', component, `${component}.css`)), `${id}: stylesheet`);
    for (const dir of ['Data/Machines', 'Data/Maintenance', 'Data/Guide']) {
      assert.ok(existsSync(join(ROOT, dir, `${id}.json`)), `${id}: ${dir}`);
    }
  }
});

test('the machine registry points each machine at its own module and its own stylesheet, and at no other machine\'s', async () => {
  assert.deepEqual(Object.keys(MACHINE_MODULES).sort(), MACHINES.map((machine) => machine.id).sort());
  for (const { id, component } of MACHINES) {
    const entry = MACHINE_MODULES[id];
    assert.deepEqual(entry.styles, [`Custom-style/${component}/${component}.css`], `${id}: stylesheet`);
    assert.ok(existsSync(join(ROOT, entry.styles[0])), `${id}: stylesheet exists`);
    assert.match(String(entry.load), new RegExp(`Components/${component}/${component}\\.js`), `${id}: module path`);
    const module = await entry.load();
    assert.equal(typeof module.default, 'function', `${id}: the module exports its component`);
    assert.equal(module.default.name, component, `${id}: the component is the right class`);
    for (const other of MACHINES.filter((machine) => machine.id !== id)) {
      assert.doesNotMatch(String(entry.load), new RegExp(`Components/${other.component}/`), `${id} must not load ${other.id}`);
      assert.notEqual(entry.styles[0], MACHINE_MODULES[other.id].styles[0], `${id} and ${other.id} share a stylesheet`);
    }
  }
  assert.ok(existsSync(join(ROOT, MAINTENANCE_MODULE.styles[0])));
  assert.equal(typeof (await MAINTENANCE_MODULE.load()).default, 'function');
});

test('every page route has its markup, stylesheet and script on disk, and the script loads', async () => {
  for (const [name, page] of Object.entries(PAGES)) {
    assert.ok(existsSync(join(ROOT, page.html)), `${name}: ${page.html}`);
    page.styles.forEach((style) => assert.ok(existsSync(join(ROOT, style)), `${name}: ${style}`));
    assert.equal(typeof (await page.load()).default, 'function', `${name}: page class`);
  }
});

// ---- references between files ------------------------------------------------------------------------------------
const exists = (from, specifier) => existsSync(resolve(dirname(from), specifier.split(/[?#]/)[0]));

test('every relative import in the scripts points at a file that exists', () => {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
  let checked = 0;
  for (const path of ofType('.js')) {
    for (const [, specifier] of text(path).matchAll(pattern)) {
      checked += 1;
      assert.ok(exists(path, specifier), `${rel(path)} imports ${specifier}, which does not exist`);
    }
  }
  assert.ok(checked > 400, 'the scan found the imports');
});

test('every url() and @import in the stylesheets points at a file that exists', () => {
  for (const path of ofType('.css')) {
    for (const [, , specifier] of text(path).matchAll(/(?:url\(\s*|@import\s+)(['"]?)([^'")\s]+)\1/g)) {
      if (/^(data:|#|https?:)/.test(specifier)) {
        continue;
      }
      assert.ok(specifier.startsWith('/') ? existsSync(join(ROOT, specifier)) : exists(path, specifier), `${rel(path)} refers to ${specifier}`);
    }
  }
});

test('every href and src in the page shell and the page markup points at a file that exists', () => {
  const pages = [join(ROOT, 'index.html'), ...ofType('.html')];
  let checked = 0;
  for (const path of pages) {
    for (const [, specifier] of text(path).matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      if (/^(#|https?:|mailto:|data:)/.test(specifier)) {
        continue;
      }
      checked += 1;
      assert.ok(specifier.startsWith('/') ? existsSync(join(ROOT, specifier)) : exists(path, specifier), `${rel(path)} refers to ${specifier}`);
    }
  }
  assert.ok(checked >= 3, 'the shell links its stylesheet, icon and script');
});

// ---- the rules that cannot be linted ------------------------------------------------------------------------------
const MARKUP = () => [join(ROOT, 'index.html'), ...ofType('.html')];

test('no markup carries JavaScript: no script body, no on* attribute, no javascript: link', () => {
  for (const path of MARKUP()) {
    const html = text(path);
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const json = /type="application\/json"/.test(attributes);
      assert.ok(json || (/\bsrc="/.test(attributes) && body.trim() === ''), `${rel(path)} has an inline script`);
    }
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${rel(path)} has an event attribute`);
    assert.doesNotMatch(html, /javascript:/i, `${rel(path)} has a javascript: link`);
  }
  assert.ok(MARKUP().length >= Object.keys(PAGES).length, 'every page was scanned');
});

test('the shell loads one module script and the policy allows no outside source', () => {
  const html = text(join(ROOT, 'index.html'));
  assert.deepEqual([...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]), ['/Custom-Script/app.js']);
  assert.doesNotMatch(html, /(?:href|src)="https?:/i, 'no outside fonts, scripts or images');
});

test('the shipped tree never uses the old company or centre names, and has no hand tracking', () => {
  const names = /\bEFS\b|Eureka\s+Forbes|Centre of Excellence|Center of Excellence/i;
  const tracking = /mediapipe|tasks-vision|hand[-\s]?landmark|handtracking/i;
  for (const path of [join(ROOT, 'index.html'), ...shipped.filter((file) => /\.(js|css|html|json|svg)$/.test(file))]) {
    const body = text(path);
    assert.doesNotMatch(body, names, `${rel(path)} carries an old name`);
    assert.doesNotMatch(body, tracking, `${rel(path)} carries hand tracking`);
  }
  const assets = files(join(ROOT, 'Assets')).filter((path) => /\.(svg|json|txt|html|css|js)$/.test(path));
  for (const path of assets) {
    assert.doesNotMatch(text(path), names, `${rel(path)} carries an old name`);
  }
});

test('the project check script exists and the package script that runs it points at it', () => {
  const scripts = JSON.parse(text(join(ROOT, 'package.json'))).scripts;
  assert.match(scripts['check:project'], /scripts\/check-project\.mjs/);
  assert.ok(existsSync(join(ROOT, 'scripts/check-project.mjs')));
  assert.match(scripts['test:project'], /--test-timeout=\d+/, 'a leaked lifecycle fails instead of hanging');
});
