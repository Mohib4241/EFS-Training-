// Fixed names shared by the whole frontend. Nothing here changes at run time.
export const DEPARTMENTS = Object.freeze({ SOFT: 'soft', HARD: 'hard' });

/** Every machine module, in the order the learner meets them (also the previous/next order). */
export const MACHINES = Object.freeze([
  { id: 'junior-103', department: DEPARTMENTS.SOFT, component: 'Junior103' },
  { id: 'junior-429', department: DEPARTMENTS.SOFT, component: 'Junior429' },
  { id: 'hyper-2000b', department: DEPARTMENTS.SOFT, component: 'Hyper2000B' },
  { id: 'motor-1ph', department: DEPARTMENTS.HARD, component: 'Motor1Phase' },
  { id: 'motor-3ph', department: DEPARTMENTS.HARD, component: 'Motor3Phase' },
  { id: 'alternator', department: DEPARTMENTS.HARD, component: 'Alternator' },
  { id: 'megger', department: DEPARTMENTS.HARD, component: 'Megger' },
  { id: 'multimeter', department: DEPARTMENTS.HARD, component: 'Multimeter' },
  { id: 'cascade', department: DEPARTMENTS.HARD, component: 'HvacCascade' },
]);

export const MACHINE_IDS = Object.freeze(MACHINES.map((machine) => machine.id));

export const ROUTES = Object.freeze({
  HOME: '#/home',
  SOFT: '#/soft-services',
  HARD: '#/hard-services',
  softEquipment: (id) => `#/soft-services/equipment/${id}`,
  hardEquipment: (id) => `#/hard-services/equipment/${id}`,
  softMaintenance: (id) => (id ? `#/soft-services/maintenance/${id}` : '#/soft-services/maintenance'),
  hardMaintenance: (id) => (id ? `#/hard-services/maintenance/${id}` : '#/hard-services/maintenance'),
});

export const STORAGE_KEYS = Object.freeze({
  navCollapsed: 'academy-nav-collapsed',
  guideSound: 'academy-guide-sound',
  guideLanguage: 'academy-guide-language',
});

export const NARROW_QUERY = '(max-width: 1050px)';

export const machineById = (id) => MACHINES.find((machine) => machine.id === id) ?? null;
