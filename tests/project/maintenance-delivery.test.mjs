import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDom } from './helpers/dom.mjs';
import { resetWebGLProbe, supportsWebGL } from '../../Custom-Script/Components/MaintenanceChecklist/MaintenanceChecklistConfig.js';

let dom;
before(() => { dom = createDom(); });
after(() => dom.close());

test('checking for WebGL once per page does not leave a live context behind', () => {
  resetWebGLProbe();
  let probes = 0;
  let lost = 0;
  dom.window.WebGL2RenderingContext = function WebGL2RenderingContext() {};
  const original = dom.window.document.createElement.bind(dom.window.document);
  dom.window.document.createElement = (tag) => {
    const node = original(tag);
    if (tag === 'canvas') {
      node.getContext = () => {
        probes += 1;
        return { getExtension: (name) => (name === 'WEBGL_lose_context' ? { loseContext: () => { lost += 1; } } : null) };
      };
    }
    return node;
  };
  try {
    for (let i = 0; i < 24; i += 1) {
      assert.equal(supportsWebGL(), true);
    }
    assert.equal(probes, 1, 'the probe runs once, not on every task switch');
    assert.equal(lost, 1, 'the probe context is released');
  } finally {
    dom.window.document.createElement = original;
    delete dom.window.WebGL2RenderingContext;
    resetWebGLProbe();
  }
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../Custom-Script');
function closure(entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/^import[^'"]*['"](\.[^'"]+)['"]/gm)) {
      walk(resolve(dirname(file), match[1]));
    }
  };
  walk(entry);
  return [...seen].map((file) => file.slice(root.length + 1));
}

test('a Hard machine page does not download the vacuum bag, filter or terminal rules', () => {
  const files = closure(resolve(root, 'Components/Shared/InspectionPanel.js'));
  ['BagChange', 'FilterWash', 'WetFilter', 'Terminals'].forEach((name) => {
    assert.ok(!files.some((file) => file.endsWith(`Tasks/${name}.js`)), `${name} must not be in the Hard page closure`);
  });
  assert.ok(files.some((file) => file.endsWith('Tasks/HardInspection.js')));
});

const stylesheet = readFileSync(resolve(root, '../Custom-style/MaintenanceChecklist/MaintenanceChecklist.css'), 'utf8');

test('the 3D stage is styled by the stylesheet, and the script only sets attributes', () => {
  const script = readFileSync(resolve(root, 'Components/MaintenanceChecklist/Stage/VacuumStage.js'), 'utf8');
  assert.ok(!/\.css\(/.test(script), 'no inline styling from JavaScript');
  assert.ok(!/#[0-9a-f]{6}/i.test(script), 'no hard-coded colours in the script');
  ['.mc-3d ', '.mc-3d-view', '.mc-3d-canvas', '.mc-3d-tiles', '.mc-3d-tile[data-status=\'current\']', '.mc-3d-actions', "[data-layout='phone']"].forEach((selector) => {
    assert.ok(stylesheet.includes(selector), `the stylesheet has a rule for ${selector}`);
  });
});

test('every maintenance task lists at least one source, each with a title and a web address', () => {
  const dir = resolve(root, '../Data/Maintenance');
  const files = ['alternator', 'cascade', 'hyper-2000b', 'junior-103', 'junior-429', 'megger', 'motor-1ph', 'motor-3ph', 'multimeter'];
  files.forEach((id) => {
    JSON.parse(readFileSync(resolve(dir, `${id}.json`), 'utf8')).tasks.forEach((task) => {
      assert.ok(task.sources?.length > 0, `${id}/${task.id} has no sources`);
      task.sources.forEach((source) => {
        assert.ok(source.title && /^https:\/\//.test(source.url), `${id}/${task.id} has a broken source`);
      });
    });
  });
});

test('no file of the Maintenance Checklist is longer than 450 lines, and the split-out parts exist', async () => {
  const { readdirSync } = await import('node:fs');
  const base = resolve(root, 'Components/MaintenanceChecklist');
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((item) => (item.isDirectory() ? walk(resolve(dir, item.name)) : [resolve(dir, item.name)]));
  const files = walk(base).filter((file) => file.endsWith('.js'));
  files.forEach((file) => {
    const lines = readFileSync(file, 'utf8').split('\n').length;
    assert.ok(lines <= 450, `${file.slice(base.length + 1)} has ${lines} lines`);
  });
  ['Stage/PracticeInteraction.js', 'Stage/StageDom.js', 'Stage/StagePicking.js', 'Stage/Tasks/FilterModels.js', 'Stage/Tasks/WetFilterModels.js'].forEach((name) => {
    assert.ok(files.some((file) => file.endsWith(name)), `${name} exists`);
  });
});
