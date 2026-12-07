/**
 * Pure helpers: which layer (0-3) each part sits in, how parts group into colour-coded categories, and the rows of the parts panel.
 * Ported from the reference look/layers.js. No DOM and no 3D code.
 * Layers: 0 shell and covers, 1 tanks, filters and sensors, 2 deep internals, 3 base-level and innermost parts.
 */
export const LAYER_LABELS = Object.freeze(['Outer shell', 'Filters and sensors', 'Inner parts', 'Base and innermost']);
/** Layer names for machines that are not vacuum cleaners. A machine that is not listed uses LAYER_LABELS. */
const MACHINE_LAYER_LABELS = Object.freeze(Object.fromEntries(
  ['motor-1ph', 'motor-3ph', 'alternator', 'megger', 'multimeter', 'cascade'].map((id) => [id, Object.freeze(['Case and covers', 'Interface and connections', 'Internals', 'Base and innermost'])]),
));
export const LAYER_COUNT = LAYER_LABELS.length;

// Known parts, written as space-separated ids per layer so each machine reads at a glance.
const LAYERS = {
  'junior-103': ['cover handle clips switch', 'tank collector filter float inlet hose wand tool cable plug', 'motor fan', 'base wheels'],
  'junior-429': ['cover handle clips switch', 'tank collector filter float inlet hose wand tool cable plug', 'motor fan', 'base wheels'],
  'hyper-2000b': ['handle controls recovery', 'solution filter solution-filter valve de-bearing nde-bearing bearing exciter-stator start-switch', 'vacuum brush-motor battery recovery-hose drain', 'body wheels brush squeegee'],
  'motor-1ph': ['frame cowl terminal-box endshields', 'fan terminal-board earth capacitors start-switch', 'stator windings auxiliary de-bearing nde-bearing', 'rotor shaft feet'],
  'motor-3ph': ['frame cowl terminal-box endshields', 'fan terminal-board earth', 'stator windings de-bearing nde-bearing', 'rotor shaft feet'],
  alternator: ['frame cowl terminal-box', 'fan avr coupling', 'stator windings exciter-stator bearing rectifier', 'rotor shaft exciter-rotor'],
  megger: ['case back', 'screen dial test-key terminals leads', 'pcb battery', 'discharge'],
  multimeter: ['case body back', 'screen dial terminals leads', 'pcb battery', 'fuses'],
  cascade: ['unit-1 unit-2 unit-3', 'buffer pumps valves sensors flow-switch', 'headers controls', 'base load'],
};

// Parts that cannot be seen or reached until the shell is open.
const HIDDEN = new Set('motor fan filter collector float stator windings rotor avr exciter-rotor rectifier pcb battery discharge fuses auxiliary terminal-board vacuum brush-motor solution-filter valve'.split(' '));

const LOOKUP = Object.fromEntries(
  Object.entries(LAYERS).map(([machineId, layers]) => [machineId, Object.fromEntries(layers.flatMap((names, layer) => names.split(' ').map((part) => [part, layer])))]),
);

// A new machine that is not in the table above is placed by the name of its group.
const GROUP_RULES = [
  [/overview|structure|enclosure|shell|cover|interface|connection|motor head/i, 0],
  [/collection|air path|hydraulic|feedback|protection|cooling|power|water|load|control/i, 1],
  [/electromagnet|generation|excitation|starting|internal|cleaning|recovery|drive/i, 2],
];

/** The layer (0-3) of a part. The known table wins; otherwise the group name decides; otherwise 0. */
export function layerOf(machineId, partId, group = '') {
  const known = LOOKUP[machineId]?.[partId];
  if (known !== undefined) {
    return known;
  }
  const rule = GROUP_RULES.find(([pattern]) => pattern.test(String(group)));
  return rule ? rule[1] : 0;
}

/** True when the part is inside the shell, so it cannot be seen until the shell is opened or hidden. */
export const isHidden = (machineId, partId, group = '') => HIDDEN.has(partId) && layerOf(machineId, partId, group) > 0;

// Vacuums use the categories a learner would name; every other machine uses the groups already in its data.
const VACUUM = {
  shell: { label: 'Shell and covers', color: '#4f7fa8', parts: 'cover handle clips' },
  controls: { label: 'Controls', color: '#c98a1a', parts: 'switch' },
  air: { label: 'Motor and air', color: '#0a8f9c', parts: 'motor fan inlet hose wand tool' },
  filtration: { label: 'Filtration', color: '#7a62c4', parts: 'filter collector tank float' },
  power: { label: 'Power and cable', color: '#d4682f', parts: 'cable plug' },
  base: { label: 'Base and wheels', color: '#6d7b88', parts: 'base wheels' },
};
const PALETTE = ['#4f7fa8', '#c98a1a', '#0a8f9c', '#7a62c4', '#d4682f', '#0f9d6e', '#6d7b88', '#b0517a'];
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** @returns {{categories: {id,label,color,count}[], of: Object<string,string>}} categories with counts, and a part id -> category id lookup */
export function categorise(machineId, parts) {
  const of = {};
  const categories = [];
  if (String(machineId).startsWith('junior-')) {
    Object.entries(VACUUM).forEach(([id, category]) => {
      const names = category.parts.split(' ');
      const members = parts.filter((part) => names.includes(part.id));
      if (members.length > 0) {
        categories.push({ id, label: category.label, color: category.color, count: members.length });
        members.forEach((part) => { of[part.id] = id; });
      }
    });
    return { categories, of };
  }
  parts.forEach((part) => {
    const group = part.group || 'Other';
    let category = categories.find((item) => item.label === group);
    if (!category) {
      category = { id: slug(group) || 'other', label: group, color: PALETTE[categories.length % PALETTE.length], count: 0 };
      categories.push(category);
    }
    category.count += 1;
    of[part.id] = category.id;
  });
  return { categories, of };
}

/**
 * Rows for the parts panel. The "overview" entry (the whole machine) is not a part and is left out.
 * @returns {{categories: object[], rows: {id,name,group,category,color,layer,hidden,tag}[]}}
 */
export function partRows(machineId, parts) {
  const real = parts.filter((part) => part.id !== 'overview');
  const { categories, of } = categorise(machineId, real);
  const rows = real.map((part, index) => {
    const category = categories.find((item) => item.id === of[part.id]);
    const layer = layerOf(machineId, part.id, part.group);
    return {
      id: part.id,
      name: part.name,
      group: part.group || category.label,
      category: category.id,
      color: category.color,
      layer,
      hidden: isHidden(machineId, part.id, part.group),
      tag: `L${layer} · ${String(index + 1).padStart(2, '0')}`,
    };
  });
  return { categories, rows };
}

/** Layers that at least one part uses, with a label and a part count: what the layer dock lists. */
export function layerList(machineId, parts) {
  const counts = new Array(LAYER_COUNT).fill(0);
  parts.filter((part) => part.id !== 'overview').forEach((part) => { counts[layerOf(machineId, part.id, part.group)] += 1; });
  return counts.map((count, layer) => ({ layer, label: (MACHINE_LAYER_LABELS[machineId] ?? LAYER_LABELS)[layer], count })).filter((item) => item.count > 0);
}
