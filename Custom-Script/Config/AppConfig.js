// The only place with environment-dependent settings. Change the data source or the backend address here (or with
// <meta name="data-source"> / <meta name="api-base-url"> in index.html) without touching any component.
const readMeta = (name) => (typeof document === 'undefined' ? null : document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null);

const AppConfig = Object.freeze({
  appName: 'Learning Academy',
  /** 'fixtures' reads Data/*.json (Phase 2). 'api' calls the ASP.NET Core MVC endpoints (Phase 3). */
  dataSource: readMeta('data-source') ?? 'fixtures',
  /** Base address of the future backend. Relative, so the same build works behind any host. */
  apiBaseUrl: readMeta('api-base-url') ?? '/api',
  fixtureBaseUrl: '/Data',
  requestTimeoutMs: 30000,
  reducedMotionQuery: '(prefers-reduced-motion: reduce)',
});

export default AppConfig;
