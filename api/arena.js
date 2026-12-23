/**
 * Read-only Are.na proxy (Vercel Function).
 *
 * Holds the Are.na token on the server so it never reaches the browser or the
 * repo. Both strangecolour.com (IONOS) and the Vercel deployment read from it.
 *
 *   GET /api/arena?path=/groups/{group}/contents
 *   GET /api/arena?path=/channels/{slug|id}/contents&page=1
 *
 * Only those two shapes are allowed, and only for channels in our own group:
 * the token can read more of the account than the site should ever expose.
 *
 * Env: ARENA_API_KEY (secret, never prefix with VITE_), VITE_GROUP_SLUG.
 */

const ARENA_URL = "https://api.are.na/v3";
const PER_PAGE = 100;
const MAX_PAGE = 50;
const UPSTREAM_TIMEOUT_MS = 10_000;

/** How long CMS edits can take to show up on the site. */
const CDN_TTL_S = 60;
const GROUP_TTL_MS = 60_000;
/** Floor between group refetches caused by unknown channels. */
const GROUP_MISS_REFETCH_MS = 5_000;

class ProxyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function arenaGet(path, params) {
  const token = process.env.ARENA_API_KEY;
  if (!token) throw new ProxyError(500, "ARENA_API_KEY is not set");

  const url = `${ARENA_URL}${path}?${new URLSearchParams(params)}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    throw new ProxyError(502, "Could not reach Are.na");
  }
  if (!res.ok) {
    // A 401/403 here is about our token, not the visitor.
    const status = res.status === 404 || res.status === 429 ? res.status : 502;
    throw new ProxyError(status, `Are.na responded ${res.status}`);
  }
  return res.json();
}

// ─── Group channel list (kept in memory between requests) ─

let group = { channels: [], fetchedAt: 0 };
let groupRequest = null;

async function fetchGroupChannels(groupSlug) {
  const channels = [];
  for (let page = 1; page <= MAX_PAGE; page++) {
    const res = await arenaGet(`/groups/${encodeURIComponent(groupSlug)}/contents`, {
      type: "Channel",
      page,
      per: PER_PAGE,
    });
    channels.push(...res.data);
    if (!res.meta.has_more_pages) break;
  }
  return channels;
}

async function getGroupChannels(groupSlug, maxAgeMs = GROUP_TTL_MS) {
  if (Date.now() - group.fetchedAt < maxAgeMs) return group.channels;
  groupRequest ??= fetchGroupChannels(groupSlug)
    .then((channels) => {
      group = { channels, fetchedAt: Date.now() };
      return channels;
    })
    .finally(() => {
      groupRequest = null;
    });
  return groupRequest;
}

async function findGroupChannel(groupSlug, idOrSlug) {
  const match = (ch) => ch.slug === idOrSlug || String(ch.id) === idOrSlug;
  const known = (await getGroupChannels(groupSlug)).find(match);
  if (known) return known;
  // Might have just been created in the CMS.
  return (await getGroupChannels(groupSlug, GROUP_MISS_REFETCH_MS)).find(match);
}

// ─── Routes ──────────────────────────────────────────────

async function resolve(searchParams) {
  const groupSlug = process.env.VITE_GROUP_SLUG;
  if (!groupSlug) throw new ProxyError(500, "VITE_GROUP_SLUG is not set");

  const [, kind, id] =
    (searchParams.get("path") ?? "").match(/^\/(groups|channels)\/([^/]+)\/contents$/) ?? [];
  if (!kind) throw new ProxyError(404, "Not found");

  // Every distinct URL is a separate CDN entry, so refuse padding that would
  // skip the cache and spend our Are.na rate limit.
  const pageParam = searchParams.get("page") ?? "1";
  const paramCount = [...searchParams.keys()].length;
  if (
    paramCount !== (searchParams.has("page") ? 2 : 1) ||
    !/^[1-9]\d?$/.test(pageParam) ||
    Number(pageParam) > MAX_PAGE
  ) {
    throw new ProxyError(400, "Invalid query");
  }

  if (kind === "groups") {
    if (id !== groupSlug) throw new ProxyError(404, "Not found");
    // The site only looks up "Page / …" channels here, so leave out the rest
    // (including entries that were taken off the site).
    const data = (await getGroupChannels(groupSlug)).filter((ch) =>
      /^page \//i.test(ch.title ?? ""),
    );
    return { data, meta: { has_more_pages: false } };
  }

  const channel = await findGroupChannel(groupSlug, id);
  if (!channel) throw new ProxyError(404, "Not found");
  return arenaGet(`/channels/${channel.id}/contents`, { page: pageParam, per: PER_PAGE });
}

export async function GET(request) {
  // The content is public and no cookies are involved, so any origin may read it.
  const headers = { "Access-Control-Allow-Origin": "*" };
  try {
    const data = await resolve(new URL(request.url, "http://localhost").searchParams);
    return Response.json(data, {
      headers: {
        ...headers,
        "Cache-Control": "public, max-age=0, must-revalidate",
        "Vercel-CDN-Cache-Control": `max-age=${CDN_TTL_S}`,
      },
    });
  } catch (err) {
    const status = err instanceof ProxyError ? err.status : 500;
    if (status >= 500) console.error("[arena proxy]", err.message);
    return Response.json(
      { error: err instanceof ProxyError ? err.message : "Internal error" },
      { status, headers: { ...headers, "Cache-Control": "no-store" } },
    );
  }
}
