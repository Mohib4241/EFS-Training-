import { $ } from '../../Utils/jq.js';
import { PAGES } from '../../Config/Routes.js';
import { focusRegion } from '../../Utils/DOMUtils.js';
import AppConfig from '../../Config/AppConfig.js';

/** A dynamic import() that failed to fetch: the browser caches that failure, so retrying in place never works. */
export const isChunkLoadError = (error) => error instanceof TypeError && /dynamically imported module|importing a module script|module script failed/i.test(error.message);

/** Short plain text for errors whose own message is technical. The details stay in the console. */
const friendlyMessage = (error) => (error?.name === 'ContractError'
  ? 'The data for this page is not in the expected format.'
  : 'Part of this page could not be downloaded. Check your connection, then try again.');

/**
 * Shows one page at a time. A newer navigation always wins: if the learner clicks again while a page is still loading,
 * the older page is dropped and its styles are released. The previous page is destroyed before the next one is mounted.
 */
export default class PageHost {
  #token = 0;
  #page = null;
  #release = null;

  constructor({ $root, ctx }) {
    this.$root = $root;
    this.ctx = ctx;
  }

  async show(route) {
    const token = ++this.#token;
    this.#teardown();
    const definition = PAGES[route.name];
    if (!definition) {
      // An older load that this navigation superseded will not hide the indicator (its token is stale), so do it here.
      this.ctx.loading.hide();
      this.#notFound(route);
      return;
    }
    this.ctx.loading.show('Loading page');
    let release = null;
    try {
      const [html, module] = await Promise.all([this.ctx.assets.loadHtml(definition.html), definition.load()]);
      release = await this.ctx.assets.useStyles(definition.styles);
      if (token !== this.#token) {
        release();
        return;
      }
      this.$root.html(html);
      const page = new module.default(this.ctx);
      this.#page = page;
      this.#release = release;
      await page.mount(this.$root, route.params);
      if (token !== this.#token) {
        return;
      }
      document.title = `${page.title ?? definition.title} · ${AppConfig.appName}`;
      focusRegion(this.$root.find('h1').first().length ? this.$root.find('h1').first() : this.$root);
    } catch (error) {
      if (token !== this.#token) {
        release?.();
        return;
      }
      this.#teardown();
      this.#failed(error, route);
    } finally {
      if (token === this.#token) {
        this.ctx.loading.hide();
      }
    }
  }

  #teardown() {
    try {
      this.#page?.destroy();
    } catch (error) {
      console.error('Page cleanup failed', error);
    }
    this.#page = null;
    this.#release?.();
    this.#release = null;
    this.$root.empty();
  }

  #failed(error, route) {
    console.error(error);
    const chunkFailed = isChunkLoadError(error);
    const message = chunkFailed || error?.name === 'ContractError' ? friendlyMessage(error) : (error?.message ?? 'Something went wrong.');
    this.$root.html('<section class="page-message" role="alert"><h1>This page could not open</h1><p class="page-message-text"></p><button type="button" class="button" data-retry>Try again</button></section>');
    this.$root.find('.page-message-text').text(message);
    // A failed script chunk is remembered by the browser for the life of the page, so only a reload can fetch it again.
    this.$root.find('[data-retry]').one('click', () => (chunkFailed ? (this.ctx.reload ?? (() => window.location.reload()))() : this.show(route)));
  }

  #notFound(route) {
    document.title = `Page not found · ${AppConfig.appName}`;
    this.$root.html('<section class="page-message"><h1>That page does not exist</h1><p>Check the address, or go back to the start.</p><a class="button" href="#/home">Go to Home</a></section>');
    this.$root.find('.page-message').find('p').first().append($('<code></code>').text(` ${route.hash}`));
    focusRegion(this.$root.find('h1'));
  }

  destroy() {
    this.#token += 1;
    this.#teardown();
  }
}
