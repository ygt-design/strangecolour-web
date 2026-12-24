// Content comes through our own server function (api/arena.js), which holds the
// Are.na token and returns everything a page needs in one response.
// Same origin on Vercel and in dev; the IONOS build sets the full URL.
const PROXY_URL = import.meta.env.VITE_ARENA_PROXY_URL || "/api/arena";
const TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 1000;
/** Moving between pages reuses what was loaded this recently. */
const FRESH_MS = 5 * 60 * 1000;

const PAGE_NAMES = ["current", "past", "project-list", "our-practice"];

/** name → { promise, at } */
const pages = new Map();

async function requestPage(name) {
  const res = await fetch(`${PROXY_URL}?page=${name}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Content for "${name}" failed: ${res.status}`);
  return res.json();
}

/**
 * { contents, entries }: the page channel's items, and the items inside each
 * channel listed there by channel id (null if one couldn't be read).
 */
export function fetchPage(name, { skipCache = false } = {}) {
  const known = pages.get(name);
  if (known && !skipCache && Date.now() - known.at < FRESH_MS) return known.promise;

  const promise = requestPage(name).catch(async () => {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return requestPage(name);
  });
  const entry = { promise, at: Date.now() };
  pages.set(name, entry);
  // Don't hold on to a failure; the next call tries again.
  promise.catch(() => {
    if (pages.get(name) === entry) pages.delete(name);
  });
  return promise;
}

/** Load the other pages in the background, so moving to them is instant. */
export function prefetchPages() {
  PAGE_NAMES.forEach((name) => fetchPage(name).catch(() => {}));
}
