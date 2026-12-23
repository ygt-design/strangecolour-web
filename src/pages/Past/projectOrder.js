/** Text block on Page / Past holding { first, second, last } project ids (set in the CMS). */
export const ORDER_BLOCK_TITLE = "Past Order";

/** Random place per project, kept for the visit so refreshes don't reshuffle. */
const ranks = new Map();

function rankOf(id) {
  if (!ranks.has(id)) ranks.set(id, Math.random());
  return ranks.get(id);
}

export function parseOrder(block) {
  try {
    return JSON.parse(block?.content?.plain ?? "") ?? {};
  } catch {
    return {};
  }
}

/**
 * First, second and last stay put; the rest are shuffled. A place that isn't set,
 * or whose project is no longer on Past, goes to the next project in Are.na order.
 */
export function orderProjects(projects, chosen) {
  const rest = [...projects];
  const take = (id) => {
    const i = rest.findIndex((project) => String(project.id) === String(id));
    return i === -1 ? undefined : rest.splice(i, 1)[0];
  };

  let first = take(chosen.first);
  let second = take(chosen.second);
  let last = take(chosen.last);
  first ??= rest.shift();
  second ??= rest.shift();
  last ??= rest.pop();

  const middle = rest.sort((a, b) => rankOf(a.id) - rankOf(b.id));
  return [first, second, ...middle, last].filter(Boolean);
}
