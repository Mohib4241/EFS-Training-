import Lifecycle from '../Shared/Lifecycle.js';
import { $ } from '../../Utils/jq.js';
import { escapeHtml } from '../../Utils/DOMUtils.js';
import { NARROW_QUERY, STORAGE_KEYS } from '../../Utils/Constants.js';

/** Path of labels from a department down to the node whose route is `hash` (used for the breadcrumb). */
export function findTrail(nodes, hash, trail = []) {
  for (const node of nodes) {
    const here = [...trail, node.label];
    if (node.route === hash) {
      return here;
    }
    const inside = node.children ? findTrail(node.children, hash, here) : null;
    if (inside) {
      return inside;
    }
  }
  return null;
}

/** The label of the navigation node that opens machine `machineId`, or null. */
export function findMachineLabel(nodes, machineId) {
  for (const node of nodes) {
    if (node.machineId === machineId) {
      return node.label;
    }
    const inside = node.children ? findMachineLabel(node.children, machineId) : null;
    if (inside) {
      return inside;
    }
  }
  return null;
}

/** The breadcrumb text for a route: the navigation trail, extended for a machine's maintenance checklist. */
export function breadcrumbFor(departments, route) {
  if (route.name === 'home') {
    return 'Welcome to Learning Academy';
  }
  if (route.name === 'not-found') {
    return 'Page not found';
  }
  const trail = findTrail(departments, route.hash);
  if (trail) {
    return trail.join(' › ');
  }
  const maintenance = /^(#\/[a-z-]+\/maintenance)\//.exec(route.hash);
  const base = maintenance ? findTrail(departments, maintenance[1]) : null;
  if (base) {
    const machine = findMachineLabel(departments, route.params?.id);
    return [...base, ...(machine ? [machine] : [])].join(' › ');
  }
  return 'Learning Academy';
}

/**
 * Sidebar: nested <details> tree, desktop rail (collapse), mobile drawer (menu button, Escape, inert while closed) and
 * the breadcrumb. It reads the NavigationDto and a "current route" and holds only presentation state.
 */
export default class Navigation {
  #lifecycle = new Lifecycle();
  #nav;
  #collapsed = false;
  #drawerOpen = false;
  #narrow = false;

  /** @param {{$sidebar, $nav, $toggle, $menu, $breadcrumb, $scrim}} dom */
  constructor(dom, navigation) {
    this.dom = dom;
    this.#nav = navigation;
  }

  mount() {
    const { $nav, $toggle, $menu, $scrim, $sidebar } = this.dom;
    $nav.html(this.#nav.departments.map((node, index) => this.#branch(node, index === 0)).join(''));
    const media = window.matchMedia(NARROW_QUERY);
    this.#narrow = media.matches;
    this.#lifecycle.listen(media, 'change', (event) => {
      this.#narrow = event.matches;
      this.#drawerOpen = false;
      this.#apply();
    });
    this.#lifecycle.on($toggle, 'click', () => this.toggleCollapsed());
    this.#lifecycle.on($menu, 'click', () => this.#setDrawer(!this.#drawerOpen));
    this.#lifecycle.on($scrim, 'click', () => {
      this.#setDrawer(false);
      $menu.get(0)?.focus();
    });
    this.#lifecycle.on($sidebar, 'click', 'a[href]', () => this.#setDrawer(false));
    this.#lifecycle.listen(document, 'keydown', (event) => {
      if (event.key === 'Escape' && this.#drawerOpen) {
        this.#setDrawer(false);
        $menu.get(0)?.focus();
      }
    });
    // The skip link would otherwise put "#page-root" in the address, which the router reads as an unknown page.
    this.#lifecycle.listen(document, 'click', (event) => {
      if (event.target.closest?.('a.skip-link')) {
        event.preventDefault();
        document.getElementById('page-root')?.focus();
      }
    });
    // In the desktop rail a department is only a dot; activating it opens the full tree instead of doing nothing.
    this.#lifecycle.on($nav, 'click', 'summary', (event) => {
      if (this.#collapsed && !this.#narrow) {
        event.preventDefault();
        this.setCollapsed(false, true);
      }
    });
    this.#apply();
  }

  #branch(node, open) {
    const label = escapeHtml(node.label);
    if (node.children?.length) {
      const route = node.route ? ` data-route="${escapeHtml(node.route)}"` : '';
      return `<details class="nav-group" data-node="${escapeHtml(node.id)}"${open ? ' open' : ''}${route}><summary aria-label="${label}" title="${label}"><span>${label}</span></summary>${node.children.map((child) => this.#branch(child, false)).join('')}</details>`;
    }
    const tag = node.tag ? ` <span class="nav-tag">${escapeHtml(node.tag)}</span>` : '';
    return `<a class="nav-link" href="${escapeHtml(node.route ?? '#/home')}" data-route="${escapeHtml(node.route ?? '')}">${label}${tag}</a>`;
  }

  /** Called on every route change. */
  setRoute(route) {
    const { $nav, $breadcrumb } = this.dom;
    $nav.find('[aria-current]').removeAttr('aria-current');
    $nav.find('.nav-group').removeClass('is-here');
    const $current = $nav.find('a.nav-link').filter((_, node) => node.getAttribute('data-route') === route.hash);
    $current.attr('aria-current', 'page');
    $current.parents('details.nav-group').addClass('is-here').prop('open', true);
    $breadcrumb.text(breadcrumbFor(this.#nav.departments, route));
    this.setCollapsed(route.name !== 'home' && !this.#narrow, false);
  }

  toggleCollapsed() {
    this.setCollapsed(!this.#collapsed, true);
  }

  setCollapsed(value, remember) {
    this.#collapsed = Boolean(value);
    if (remember) {
      try {
        localStorage.setItem(STORAGE_KEYS.navCollapsed, this.#collapsed ? 'on' : 'off');
      } catch { /* storage can be unavailable (private mode); the rail still works */ }
    }
    this.#apply();
  }

  #setDrawer(open) {
    this.#drawerOpen = open;
    this.#apply();
    if (open && this.#narrow) {
      this.dom.$sidebar.find('#nav-tree summary, #nav-tree a[href]').first().get(0)?.focus();
    }
  }

  #apply() {
    const { $sidebar, $toggle, $menu, $scrim } = this.dom;
    const body = $(document.body);
    const railed = this.#collapsed && !this.#narrow;
    body.toggleClass('nav-collapsed', railed).toggleClass('nav-open', this.#narrow && this.#drawerOpen);
    $sidebar.prop('inert', this.#narrow && !this.#drawerOpen);
    // While the drawer covers the page, Tab must stay inside it: the page behind the scrim cannot take focus.
    $menu.closest('.main-column').prop('inert', this.#narrow && this.#drawerOpen);
    $toggle.attr({ 'aria-expanded': String(!railed), 'aria-label': railed ? 'Expand navigation' : 'Collapse navigation' });
    $menu.attr('aria-expanded', String(this.#drawerOpen)).prop('hidden', !this.#narrow);
    $scrim.prop('hidden', !(this.#narrow && this.#drawerOpen));
  }

  get state() {
    return { collapsed: this.#collapsed, drawerOpen: this.#drawerOpen, narrow: this.#narrow };
  }

  destroy() {
    this.#lifecycle.destroy();
  }
}
