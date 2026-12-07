// Every machine module is loaded with a dynamic import, so opening the home page downloads no 3D code. Each machine owns
// its component and its stylesheet; nothing is shared except the base class and the Shared/ helpers.
export const MACHINE_MODULES = Object.freeze({
  'junior-103': { load: () => import('../Components/Junior103/Junior103.js'), styles: ['Custom-style/Junior103/Junior103.css'] },
  'junior-429': { load: () => import('../Components/Junior429/Junior429.js'), styles: ['Custom-style/Junior429/Junior429.css'] },
  'hyper-2000b': { load: () => import('../Components/Hyper2000B/Hyper2000B.js'), styles: ['Custom-style/Hyper2000B/Hyper2000B.css'] },
  'motor-1ph': { load: () => import('../Components/Motor1Phase/Motor1Phase.js'), styles: ['Custom-style/Motor1Phase/Motor1Phase.css'] },
  'motor-3ph': { load: () => import('../Components/Motor3Phase/Motor3Phase.js'), styles: ['Custom-style/Motor3Phase/Motor3Phase.css'] },
  alternator: { load: () => import('../Components/Alternator/Alternator.js'), styles: ['Custom-style/Alternator/Alternator.css'] },
  megger: { load: () => import('../Components/Megger/Megger.js'), styles: ['Custom-style/Megger/Megger.css'] },
  multimeter: { load: () => import('../Components/Multimeter/Multimeter.js'), styles: ['Custom-style/Multimeter/Multimeter.css'] },
  cascade: { load: () => import('../Components/HvacCascade/HvacCascade.js'), styles: ['Custom-style/HvacCascade/HvacCascade.css'] },
});

export const MAINTENANCE_MODULE = Object.freeze({
  load: () => import('../Components/MaintenanceChecklist/MaintenanceChecklist.js'),
  styles: ['Custom-style/MaintenanceChecklist/MaintenanceChecklist.css'],
});
