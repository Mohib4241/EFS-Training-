// One-off: turns the reference app's data (src/*.js) into the Phase 2 JSON fixtures in Data/. Run: node scripts/generate-fixtures.mjs
// The fixtures are committed. After that, Data/*.json is the source of truth for the Project frontend.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hardModules } from '../src/hard-content.js';
import { scrubberModule, vacuumModules } from '../src/soft-content.js';
import { faultsFor } from '../src/look/faults.js';
import { GUIDE_KINDS, GUIDE_LANGUAGES, guideFrames } from '../src/guide-content.js';
import { tasksFor } from '../src/sim3d/tasks/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'Data');
const write = async (path, data) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), `${JSON.stringify(data, null, 2)}\n`);
};

const MACHINES = [
  ['junior-103', 'soft', 'Vacuum Cleaner · Dry', vacuumModules['junior-103']],
  ['junior-429', 'soft', 'Vacuum Cleaner · Wet and dry', vacuumModules['junior-429']],
  ['hyper-2000b', 'soft', 'Scrubber Dryer', scrubberModule],
  ['motor-1ph', 'hard', 'Motors · Induction', hardModules['motor-1ph']],
  ['motor-3ph', 'hard', 'Motors · Induction', hardModules['motor-3ph']],
  ['alternator', 'hard', 'Motors · Alternator', hardModules.alternator],
  ['megger', 'hard', 'Instruments', hardModules.megger],
  ['multimeter', 'hard', 'Instruments', hardModules.multimeter],
  ['cascade', 'hard', 'HVAC', hardModules.cascade],
];
const base = (department) => (department === 'soft' ? '#/soft-services' : '#/hard-services');
const routes = (id, department) => ({ route: `${base(department)}/equipment/${id}`, maintenanceRoute: `${base(department)}/maintenance/${id}` });

const sourcesOf = (module) => {
  if (module.sources) {
    return module.sources;
  }
  return [
    module.product && { title: `${module.name} · product listing`, url: module.product },
    module.sheet && { title: `${module.name} · technical sheet`, url: module.sheet },
  ].filter(Boolean);
};

const summaries = [];
for (const [id, department, category, module] of MACHINES) {
  const machineId = id === 'hyper-2000b' ? 'hyper-2000b' : id;
  const { kind: _kind, ...rest } = module;
  const dto = { ...rest, id, department, category: module.category ?? category, ...routes(id, department), faults: faultsFor(id), sources: sourcesOf(module) };
  const short = module.short ?? module.name;
  dto.short = short;
  dto.brand = module.brand ?? '';
  await write(`Machines/${id}.json`, dto);
  summaries.push({ id, department, name: module.name, short, brand: dto.brand, category: dto.category, ...routes(id, department) });

  const guide = { machineId, languages: [...GUIDE_LANGUAGES], frames: {} };
  for (const kind of GUIDE_KINDS) {
    guide.frames[kind] = {};
    for (const language of GUIDE_LANGUAGES) {
      guide.frames[kind][language] = guideFrames(kind, { ...module, id }, language, false);
    }
  }
  await write(`Guide/${id}.json`, guide);

  const tasks = [];
  if (module.checklists) {
    module.checklists.forEach((list) => tasks.push({ id: list.id, kind: 'inspection', title: list.title, summary: list.summary, checks: list.checks }));
  } else if (department === 'soft' && id.startsWith('junior-')) {
    tasksFor({ id }, 'english').forEach((task) => {
      tasks.push({ id: task.kind, kind: 'lesson', title: task.title, summary: `${task.title}: watch the lesson, then practise it.`, cadence: task.cadence ?? null, sources: task.sources ?? [] });
    });
  } else {
    tasks.push({ id: 'observation', kind: 'inspection', title: 'Isolated observation lesson', summary: 'Look at the machine with it isolated from power, then report what you see.', checks: module.checks ?? [] });
  }
  await write(`Maintenance/${id}.json`, { machineId, tasks });
}
await write('Machines/index.json', { machines: summaries });

const node = (label, extra = {}) => ({ id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label, ...extra });
const machineNode = (summary, tag) => node(summary.short, { route: summary.route, machineId: summary.id, ...(tag ? { tag } : {}) });
const m = Object.fromEntries(summaries.map((s) => [s.id, s]));
await write('Navigation/navigation.json', {
  departments: [
    node('Soft Services', { route: '#/soft-services', children: [
      node('Equipment', { children: [
        node('Vacuum Cleaner', { children: [
          node('Dry', { children: [node('CleanTech', { children: [machineNode(m['junior-103'])] })] }),
          node('Wet', { children: [node('CleanTech', { children: [machineNode(m['junior-429'], 'Wet & dry')] })] }),
        ] }),
        node('Scrubber Dryers', { children: [node('Lavor', { children: [machineNode(m['hyper-2000b'])] })] }),
      ] }),
      node('Maintenance Checklist', { route: '#/soft-services/maintenance' }),
    ] }),
    node('Hard Services', { route: '#/hard-services', children: [
      node('Equipment', { children: [
        node('Motors', { children: [node('Induction', { children: [machineNode(m['motor-1ph']), machineNode(m['motor-3ph'])] }), machineNode(m.alternator)] }),
        node('Instruments', { children: [machineNode(m.megger), machineNode(m.multimeter)] }),
        node('HVAC', { children: [machineNode(m.cascade)] }),
      ] }),
      node('Maintenance Checklist', { route: '#/hard-services/maintenance' }),
    ] }),
  ],
});
console.log(`Wrote ${summaries.length} machines, guides, maintenance and navigation to Data/`);
