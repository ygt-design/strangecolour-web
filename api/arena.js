/**
 * Read-only Are.na content for the site (Vercel Function).
 *
 *   GET /api/arena?page=current
 *
 * Returns everything one page needs: { contents, entries }, where `contents` is
 * the page channel's items and `entries` holds the items inside each channel
 * listed there, by channel id (null if one couldn't be read).
 *
 * Holds the Are.na token on the server so it never reaches the browser or the
 * repo. Both strangecolour.com (IONOS) and the Vercel deployment read from it.
 * The token can see more of the account than the site should ever expose, so only
 * the pages below can be asked for, and only the fields the site uses come back.
 *
 * Env: ARENA_API_KEY (secret, never prefix with VITE_), VITE_GROUP_SLUG.
 */

const ARENA_URL = "https://api.are.na/v3";
const PER_PAGE = 100;
const UPSTREAM_TIMEOUT_MS = 8_000;
const RETRY_DELAY_MS = 400;
/** Entries read from Are.na at the same time. */
const PARALLEL = 20;

const PAGES = {
  current: "Page / Current",
  past: "Page / Past",
  "project-list": "Page / Project List",
  "our-practice": "Page / Our Practice",
  loading: "Page / Loading",
};

/**
 * Responses are fresh for a minute. After that the CDN still answers instantly
 * with the old copy and refreshes it in the background, so after a CMS edit the
 * first visit can show the previous version and the next one shows the edit.
 */
const CDN_CACHE = `max-age=60, stale-while-revalidate=${7 * 24 * 60 * 60}`;
/** With something missing, keep it just long enough to protect Are.na. */
const CDN_CACHE_PARTIAL = "max-age=5";

/** Page channels rarely change, so finding them is remembered between requests. */
const GROUP_TTL_MS = 10 * 60_000;
const GROUP_MISS_REFETCH_MS = 5_000;

class ProxyError extends Error {
  constructor(status, message, { retry = false } = {}) {
    super(message);
    this.status = status;
    this.retry = retry;
  }
}

async function requestArena(path, params) {
  const token = process.env.ARENA_API_KEY;
  if (!token) throw new ProxyError(500, "ARENA_API_KEY is not set");

  let res;
  try {
    res = await fetch(`${ARENA_URL}${path}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.ok) return await res.json();
  } catch {
    throw new ProxyError(502, "Could not reach Are.na", { retry: true });
  }
  // A 401/403 here is about our token, not the visitor.
  throw new ProxyError(502, `Are.na responded ${res.status}`, {
    retry: res.status === 429 || res.status >= 500,
  });
}

async function arenaGet(path, params) {
  try {
    return await requestArena(path, params);
  } catch (err) {
    if (!err.retry) throw err;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return requestArena(path, params);
  }
}

/** Every item of a list endpoint: the first page, then any others together. */
async function arenaList(path, params) {
  const getPage = (page) => arenaGet(path, { ...params, page, per: PER_PAGE });
  const first = await getPage(1);
  const rest = await Promise.all(
    Array.from({ length: (first.meta.total_pages ?? 1) - 1 }, (_, i) => getPage(i + 2)),
  );
  return [first, ...rest].flatMap(({ data }) => data);
}

const channelContents = (id) => arenaList(`/channels/${encodeURIComponent(id)}/contents`);

// ─── Finding a page's channel ────────────────────────────

let group = { channels: [], fetchedAt: 0 };
let groupRequest = null;

async function getGroupChannels(maxAgeMs) {
  if (Date.now() - group.fetchedAt < maxAgeMs) return group.channels;
  const slug = process.env.VITE_GROUP_SLUG;
  if (!slug) throw new ProxyError(500, "VITE_GROUP_SLUG is not set");
  groupRequest ??= arenaList(`/groups/${encodeURIComponent(slug)}/contents`, { type: "Channel" })
    .then((channels) => {
      group = { channels, fetchedAt: Date.now() };
      return channels;
    })
    .finally(() => {
      groupRequest = null;
    });
  return groupRequest;
}

async function findPageChannel(title) {
  const match = (channel) => channel.title?.toLowerCase() === title.toLowerCase();
  const known = (await getGroupChannels(GROUP_TTL_MS)).find(match);
  // Might have just been created in the CMS.
  return known ?? (await getGroupChannels(GROUP_MISS_REFETCH_MS)).find(match);
}

// ─── Response ────────────────────────────────────────────

function pickImage(image) {
  if (!image) return undefined;
  const version = (v) => v && { src: v.src, src_2x: v.src_2x, width: v.width, height: v.height };
  return {
    src: image.src,
    width: image.width,
    height: image.height,
    aspect_ratio: image.aspect_ratio,
    content_type: image.content_type,
    small: version(image.small),
    medium: version(image.medium),
    large: version(image.large),
  };
}

/** Leaves out people, dates and counts, which the site doesn't show. */
function pickItem({ id, type, title, slug, content, description, image }) {
  return { id, type, title, slug, content, description, image: pickImage(image) };
}

async function getPage(name) {
  const channel = await findPageChannel(PAGES[name]);
  if (!channel) return { contents: [], entries: {}, complete: true };

  const contents = await channelContents(channel.id);
  const listed = contents.filter(({ type }) => type === "Channel");

  const entries = {};
  let complete = true;
  let next = 0;
  async function worker() {
    while (next < listed.length) {
      const { id } = listed[next++];
      try {
        entries[id] = (await channelContents(id)).map(pickItem);
      } catch (err) {
        // One unreadable entry shouldn't take the page down.
        console.error("[arena] entry", id, err.message);
        entries[id] = null;
        complete = false;
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  return { contents: contents.map(pickItem), entries, complete };
}

export async function GET(request) {
  // The content is public and no cookies are involved, so any origin may read it.
  const headers = { "Access-Control-Allow-Origin": "*" };
  try {
    const { searchParams } = new URL(request.url, "http://localhost");
    const name = searchParams.get("page") ?? "";
    // Nothing else is accepted: every distinct URL would be a separate CDN entry.
    if ([...searchParams.keys()].length !== 1 || !Object.hasOwn(PAGES, name)) {
      throw new ProxyError(404, "Not found");
    }
    const { complete, ...page } = await getPage(name);
    return Response.json(page, {
      headers: {
        ...headers,
        "Cache-Control": "public, max-age=0, must-revalidate",
        "Vercel-CDN-Cache-Control": complete ? CDN_CACHE : CDN_CACHE_PARTIAL,
      },
    });
  } catch (err) {
    const known = err instanceof ProxyError;
    const status = known ? err.status : 500;
    if (status >= 500) console.error("[arena]", err.message);
    return Response.json(
      { error: known ? err.message : "Internal error" },
      { status, headers: { ...headers, "Cache-Control": "no-store" } },
    );
  }
}
