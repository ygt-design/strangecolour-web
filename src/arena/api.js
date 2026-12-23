import { fetchArena, getGroupSlug } from "./client.js";

// The proxy (api/arena.js) serves only these two lists, 100 items a page.
// The group list holds just the "Page / …" channels.

// ─── Group ───────────────────────────────────────────────

export async function getGroupContents(
  slug = getGroupSlug(),
  { page = 1, skipCache } = {},
) {
  return fetchArena(`/groups/${encodeURIComponent(slug)}/contents`, {
    page,
    skipCache,
  });
}

export async function fetchAllGroupContents(
  slug = getGroupSlug(),
  { skipCache } = {},
) {
  let page = 1;
  let all = [];

  while (true) {
    const res = await getGroupContents(slug, { page, skipCache });
    all = all.concat(res.data);
    if (!res.meta.has_more_pages) break;
    page++;
  }

  return all;
}

export async function getGroupChannels(slug = getGroupSlug(), { skipCache } = {}) {
  return fetchAllGroupContents(slug, { skipCache });
}

// ─── Channel (scoped to group) ───────────────────────────

export async function getChannelContents(
  idOrSlug,
  { page = 1, skipCache } = {},
) {
  return fetchArena(`/channels/${encodeURIComponent(idOrSlug)}/contents`, {
    page,
    skipCache,
  });
}

export async function fetchAllChannelContents(idOrSlug, { skipCache } = {}) {
  let page = 1;
  let all = [];

  while (true) {
    const res = await getChannelContents(idOrSlug, { page, skipCache });
    all = all.concat(res.data);
    if (!res.meta.has_more_pages) break;
    page++;
  }

  return all;
}

// ─── Finders (group-scoped) ──────────────────────────────
// All finders start from the group so we never accidentally
// reach outside the project's Are.na group.

export async function findChannelByTitle(title, groupSlug = getGroupSlug(), { skipCache } = {}) {
  const channels = await getGroupChannels(groupSlug, { skipCache });
  return channels.find((ch) => ch.title?.toLowerCase() === title.toLowerCase());
}

export async function findChannelsByTitle(title, groupSlug = getGroupSlug(), { skipCache } = {}) {
  const channels = await getGroupChannels(groupSlug, { skipCache });
  return channels.filter(
    (ch) => ch.title?.toLowerCase() === title.toLowerCase(),
  );
}

export async function findBlockByTitle(
  title,
  channelTitle,
  groupSlug = getGroupSlug(),
  { skipCache } = {},
) {
  const channel = await findChannelByTitle(channelTitle, groupSlug, { skipCache });
  if (!channel) return null;
  const items = await fetchAllChannelContents(channel.slug, { skipCache });
  return items.find(
    (item) =>
      item.base_type === "Block" &&
      item.title?.toLowerCase() === title.toLowerCase(),
  );
}

/** Find a block by title within a channel (by slug or id). Use when you already have the channel. */
export async function findBlockByTitleInChannel(channelSlugOrId, blockTitle, { skipCache } = {}) {
  const items = await fetchAllChannelContents(channelSlugOrId, { skipCache });
  return items.find(
    (item) =>
      item.type !== "Channel" &&
      item.title?.toLowerCase() === blockTitle.toLowerCase(),
  );
}

export async function findBlocksByType(
  type,
  channelTitle,
  groupSlug = getGroupSlug(),
  { skipCache } = {},
) {
  const channel = await findChannelByTitle(channelTitle, groupSlug, { skipCache });
  if (!channel) return [];
  const items = await fetchAllChannelContents(channel.slug, { skipCache });
  return items.filter((item) => item.type === type);
}

export async function getChannelContentsByTitle(
  channelTitle,
  groupSlug = getGroupSlug(),
  { skipCache } = {},
) {
  const channel = await findChannelByTitle(channelTitle, groupSlug, { skipCache });
  if (!channel) return [];
  return fetchAllChannelContents(channel.slug, { skipCache });
}

// ─── Prefetch ────────────────────────────────────────────
// Kick off all page-level channel fetches in parallel so
// navigating between pages is instant.

const PAGE_CHANNELS = [
  "Page / Current",
  "Page / Past",
  "Page / Project List",
  "Page / Our Practice",
];

export function prefetchAll() {
  const channelsReady = fetchAllGroupContents(getGroupSlug());

  channelsReady
    .then((channels) => {
      const lower = (s) => s.toLowerCase();
      PAGE_CHANNELS.forEach((title) => {
        const ch = channels.find((c) => lower(c.title ?? "") === lower(title));
        if (ch) fetchAllChannelContents(ch.slug);
      });
    })
    .catch(() => {
      /* pages will retry on mount */
    });
}

// Start immediately at module load time
prefetchAll();
