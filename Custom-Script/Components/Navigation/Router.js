import { DEPARTMENTS, machineById, ROUTES } from '../../Utils/Constants.js';

/**
 * Hash router. parseHash() is pure, so every route can be tested without a browser. The Router only listens for
 * hash changes (Back and Forward work) and tells one callback which route is current.
 */
const ID = '([a-z0-9][a-z0-9-]*)';
const TABLE = [
  { name: 'home', pattern: /^\/home$/ },
  { name: 'soft-services', pattern: /^\/soft-services$/ },
  { name: 'soft-equipment', pattern: new RegExp(`^/soft-services/equipment/${ID}$`), department: DEPARTMENTS.SOFT },
  { name: 'soft-maintenance', pattern: new RegExp(`^/soft-services/maintenance(?:/${ID})?$`), department: DEPARTMENTS.SOFT, optionalId: true },
  { name: 'hard-services', pattern: /^\/hard-services$/ },
  { name: 'hard-equipment', pattern: new RegExp(`^/hard-services/equipment/${ID}$`), department: DEPARTMENTS.HARD },
  { name: 'hard-maintenance', pattern: new RegExp(`^/hard-services/maintenance(?:/${ID})?$`), department: DEPARTMENTS.HARD, optionalId: true },
];

export function parseHash(hash) {
  const path = String(hash ?? '').replace(/^#/, '') || '/home';
  const normalised = path.length > 1 ? path.replace(/\/+$/, '') : path;
  for (const entry of TABLE) {
    const match = entry.pattern.exec(normalised);
    if (!match) {
      continue;
    }
    const id = match[1] ?? null;
    if (entry.department && id) {
      const machine = machineById(id);
      if (!machine || machine.department !== entry.department) {
        return { name: 'not-found', params: {}, hash: `#${normalised}` };
      }
    }
    return { name: entry.name, params: id ? { id } : {}, hash: `#${normalised}` };
  }
  return { name: 'not-found', params: {}, hash: `#${normalised}` };
}

/** All routes that must exist: used by tests to prove no link in the data leads nowhere. */
export const allMachineRoutes = (machines) => machines.flatMap((machine) => [
  machine.department === DEPARTMENTS.SOFT ? ROUTES.softEquipment(machine.id) : ROUTES.hardEquipment(machine.id),
  machine.department === DEPARTMENTS.SOFT ? ROUTES.softMaintenance(machine.id) : ROUTES.hardMaintenance(machine.id),
]);

export default class Router {
  #onRoute;
  #listener = null;
  #current = null;

  constructor(onRoute) {
    this.#onRoute = onRoute;
  }

  get current() {
    return this.#current;
  }

  start() {
    this.#listener = () => this.#resolve();
    window.addEventListener('hashchange', this.#listener);
    if (!window.location.hash) {
      window.history.replaceState(null, '', ROUTES.HOME);
    }
    this.#resolve();
  }

  navigate(hash) {
    if (window.location.hash === hash) {
      this.#resolve();
    } else {
      window.location.hash = hash;
    }
  }

  #resolve() {
    this.#current = parseHash(window.location.hash);
    this.#onRoute(this.#current);
  }

  destroy() {
    if (this.#listener) {
      window.removeEventListener('hashchange', this.#listener);
      this.#listener = null;
    }
  }
}
