import { ajaxRequest } from './AjaxService.js';

/**
 * Finds the built (hashed) file for a source path, loads page markup, and attaches or removes stylesheets. A page's
 * styles are added when it opens and removed when it closes, so the machine styles never pile up.
 */
let manifest = null;
const markup = new Map();
const links = new Map(); // href -> { href, node, users, ready }

function readManifest() {
  if (manifest) {
    return manifest;
  }
  const node = typeof document === 'undefined' ? null : document.getElementById('asset-manifest');
  try {
    manifest = node ? JSON.parse(node.textContent) : {};
  } catch {
    manifest = {};
  }
  return manifest;
}

export const setManifest = (value) => {
  manifest = value;
  markup.clear();
};

/** The URL to request for a source path such as "Custom-style/Home/Home.css". */
export const urlFor = (sourcePath) => readManifest()[sourcePath] ?? `/${sourcePath}`;

export function loadHtml(sourcePath) {
  if (!markup.has(sourcePath)) {
    const promise = ajaxRequest({ url: urlFor(sourcePath), dataType: 'html' });
    markup.set(sourcePath, promise);
    promise.catch(() => markup.delete(sourcePath));
  }
  return markup.get(sourcePath);
}

/** Attach stylesheets. Resolves when they are loaded. Returns a function that releases them. */
export async function useStyles(sourcePaths) {
  const entries = sourcePaths.map((path) => attach(urlFor(path)));
  const release = () => entries.forEach(detach);
  try {
    await Promise.all(entries.map((entry) => entry.ready));
  } catch (error) {
    // One failed file must not leave the others attached, or a retry would find them still counted as in use.
    release();
    throw error;
  }
  let released = false;
  return () => {
    if (!released) {
      released = true;
      release();
    }
  };
}

function attach(href) {
  const existing = links.get(href);
  if (existing) {
    existing.users += 1;
    return existing;
  }
  const node = document.createElement('link');
  node.rel = 'stylesheet';
  node.href = href;
  const entry = { href, node, users: 1, ready: null };
  entry.ready = new Promise((resolve, reject) => {
    node.addEventListener('load', resolve, { once: true });
    node.addEventListener('error', () => {
      // Forget the failed file, so the next attempt creates a fresh <link> instead of reusing the rejection.
      node.remove();
      if (links.get(href) === entry) {
        links.delete(href);
      }
      reject(new Error(`Style failed to load: ${href}`));
    }, { once: true });
  });
  links.set(href, entry);
  document.head.append(node);
  return entry;
}

function detach(entry) {
  entry.users -= 1;
  if (entry.users <= 0) {
    entry.node.remove();
    if (links.get(entry.href) === entry) {
      links.delete(entry.href);
    }
  }
}

export default { urlFor, loadHtml, useStyles, setManifest };
