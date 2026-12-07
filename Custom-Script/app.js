import AppConfig from './Config/AppConfig.js';
import * as DataService from './Services/DataService.js';
import * as AssetService from './Services/AssetService.js';
import { onLoadingChange } from './Services/AjaxService.js';
import { $, loadJQuery } from './Utils/jq.js';
import Router from './Components/Navigation/Router.js';
import Navigation from './Components/Navigation/Navigation.js';
import PageHost from './Components/Navigation/PageHost.js';
import Loading from './Components/Shared/Loading.js';
import Notification from './Components/Shared/Notification.js';

let mounted = false;

/** Composition root: builds the shared services once, then wires navigation, router and page host together. */
async function start() {
  await loadJQuery();
  const loading = new Loading($('#page-loading'));
  const notify = new Notification($('#notices'));
  const ctx = { data: DataService, assets: AssetService, loading, notify, router: null, config: AppConfig };

  const navigationData = await DataService.getNavigation();
  if (mounted) {
    return; // a retry must never mount the shell twice
  }
  mounted = true;
  const navigation = new Navigation({
    $sidebar: $('#sidebar'), $nav: $('#nav-tree'), $toggle: $('#nav-toggle'), $menu: $('#menu-button'), $breadcrumb: $('#breadcrumb'), $scrim: $('#scrim'),
  }, navigationData);
  navigation.mount();

  const host = new PageHost({ $root: $('#page-root'), ctx });
  const router = new Router((route) => {
    navigation.setRoute(route);
    host.show(route);
  });
  ctx.router = router;
  onLoadingChange((busy) => $('#page-root').attr('aria-busy', String(busy)));
  router.start();
}

function showStartupError(error) {
  console.error(error);
  const root = document.getElementById('page-root');
  root.innerHTML = '<section class="page-message" role="alert"><h1>The academy could not start</h1><p>Check your connection, then try again. If it keeps happening, the data files may be missing.</p><button type="button" class="button" data-retry>Try again</button></section>';
  root.querySelector('[data-retry]').addEventListener('click', () => {
    root.textContent = '';
    start().catch(showStartupError);
  }, { once: true });
}

start().catch(showStartupError);
