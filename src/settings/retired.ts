// Ids the earlier line retired, read as what replaced them. It runs once, on documents below
// version 3, before their trees become conditions. A retired id without a replacement stays as
// stored and is never brought back to life: the resolver reads it as a provider no one holds.
import { type Doc, isRecord } from "./values";

const SORTS: Readonly<Record<string, { key: string; flip?: boolean }>> = {
  newest_purchased: { key: "added" },
  largest_install: { key: "size_on_disk" },
  smallest_install: { key: "size_on_disk", flip: true },
  rediscovered_recently: { key: "recent" },
  most_ignored: { key: "recent", flip: true },
};

export const RETIRED_MODES: Readonly<
  Record<string, { mode: string; params?: Record<string, number> }>
> = {
  long_session_night: { mode: "long_session" },
  never_touched_classics: { mode: "forgotten" },
  monthly_spotlight: { mode: "weekly_rotation", params: { rotateEveryDays: 30 } },
  seasonal_rotation: { mode: "weekly_rotation", params: { rotateEveryDays: 90 } },
};

const item = (type: string, params: Doc = {}): Doc => ({ type, inverted: false, params });
const all = (inverted: unknown, items: Doc[]): Doc => ({
  type: "merge",
  inverted: inverted === true,
  params: { mode: "and", items },
});

// Built-in lists whose games a filter gives.
const LISTS_AS_FILTERS: Readonly<Record<string, Doc>> = {
  dlc_source: item("shortcutType", { kinds: ["dlc"] }),
  soundtrack_source: item("shortcutType", { kinds: ["soundtrack"] }),
  controller_specific_source: item("controllerSupport", { min: 2 }),
};

// The built-in lists, which a source could also name with the external kind.
export const BUILT_IN_LISTS: ReadonlySet<string> = new Set([
  "dynamic_collections",
  "pinned_games",
  "history_source",
  "session_queue_source",
  "temporary_queue_source",
]);

const ITEMS: Readonly<Record<string, (raw: Doc, params: Doc) => Doc>> = {
  demo: (raw) => ({ ...raw, type: "shortcutType", params: { kinds: ["demo"] } }),
  installedNeverPlayed: (raw) =>
    all(raw.inverted, [item("installed"), item("playtimeRange", { maxHours: 0 })]),
  recentlyAbandoned: (raw, p) =>
    all(raw.inverted, [
      item("neglected", { days: Number(p.minDaysAgo ?? 7) }),
      item("playedWithinDays", { days: Number(p.maxDaysAgo ?? 60) }),
    ]),
  compatDataQuality: (raw) => ({
    ...raw,
    type: "deckCompatibility",
    params: { levels: ["verified", "playable", "unsupported"] },
  }),
  hiddenLauncherShortcuts: (raw) =>
    all(raw.inverted, [item("nonSteam"), item("hidden", { mode: "only" })]),
};

function items(list: unknown): unknown {
  return Array.isArray(list) ? list.map(groupItem) : list;
}

function groupItem(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const params = isRecord(raw.params) ? raw.params : {};
  const rewrite = typeof raw.type === "string" ? ITEMS[raw.type] : undefined;
  if (rewrite) return rewrite(raw, params);
  for (const key of ["items", "children"]) {
    if (Array.isArray(params[key]))
      return { ...raw, params: { ...params, [key]: items(params[key]) } };
  }
  return raw;
}

function group(value: unknown): unknown {
  return isRecord(value) && Array.isArray(value.items)
    ? { ...value, items: items(value.items) }
    : value;
}

// A sort and its reverse flags with each retired key replaced; a reversed alias flips its flag.
function sortFields(entity: Doc, sortKey: string, reverseKey: string): Doc {
  const sort = entity[sortKey];
  const keys: unknown[] = Array.isArray(sort) ? sort : [sort];
  if (!keys.some((k) => typeof k === "string" && k in SORTS)) return entity;
  const reverse = entity[reverseKey];
  const flagAt = (i: number) => (Array.isArray(reverse) ? reverse[i] === true : reverse === true);
  const alias = (k: unknown) => (typeof k === "string" ? SORTS[k] : undefined);
  const nextKeys = keys.map((k) => alias(k)?.key ?? k);
  const nextReverse = keys.map((k, i) => (alias(k)?.flip ? !flagAt(i) : flagAt(i)));
  return Array.isArray(sort)
    ? { ...entity, [sortKey]: nextKeys, [reverseKey]: nextReverse }
    : { ...entity, [sortKey]: nextKeys[0], [reverseKey]: nextReverse[0] };
}

function sorts(entity: Doc): Doc {
  return sortFields(
    sortFields(entity, "sort", "sortReverse"),
    "manualBaseSort",
    "manualBaseSortReverse",
  );
}

const modeOf = (mode: unknown) => (typeof mode === "string" ? RETIRED_MODES[mode] : undefined);
const modes = (list: unknown) =>
  Array.isArray(list) ? list.map((m) => modeOf(m)?.mode ?? m) : list;

function smartFields(entity: Doc): Doc {
  const next: Doc = { ...entity };
  if ("filterGroup" in next) next.filterGroup = group(next.filterGroup);
  if ("compositeModes" in next) next.compositeModes = modes(next.compositeModes);
  const alias = modeOf(next.mode);
  if (!alias) return next;
  next.mode = alias.mode;
  const params = isRecord(entity.smartParams) ? entity.smartParams : {};
  if (alias.params) next.smartParams = { ...alias.params, ...params };
  return next;
}

// Whether the source moved a built-in list off the external kind, at any depth.
function movesList(source: unknown): boolean {
  if (!isRecord(source)) return false;
  if (source.type === "external" && BUILT_IN_LISTS.has(String(source.sourceId))) return true;
  return (
    source.type === "composite" && Array.isArray(source.sources) && source.sources.some(movesList)
  );
}

function source(value: unknown): unknown {
  if (!isRecord(value)) return value;
  let next: Doc = sorts(value);
  if ("childFilter" in next) next = { ...next, childFilter: group(next.childFilter) };
  if ("postFilter" in next) next = { ...next, postFilter: group(next.postFilter) };
  if (next.type === "filter" && isRecord(next.filter)) {
    const filter = sorts(next.filter);
    next = {
      ...next,
      filter:
        "filterGroup" in filter ? { ...filter, filterGroup: group(filter.filterGroup) } : filter,
    };
  }
  if (next.type === "smart") next = smartFields(next);
  if (next.type === "composite" && Array.isArray(next.sources)) {
    next = { ...next, sources: next.sources.map(source) };
  }
  if (next.type === "external" && BUILT_IN_LISTS.has(String(next.sourceId)))
    next = { ...next, type: "builtin" };
  const asFilter = next.type === "builtin" ? LISTS_AS_FILTERS[String(next.sourceId)] : undefined;
  return asFilter
    ? { type: "filter", filter: { filterGroup: { mode: "and", items: [asFilter] } } }
    : next;
}

function shelf(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const next = sorts(raw);
  if (!("source" in raw)) return next;
  const read = source(raw.source) as Doc;
  // A list that became a filter keeps the shelf's order.
  const carried =
    isRecord(raw.source) &&
    raw.source.type === "builtin" &&
    read.type === "filter" &&
    next.sort !== undefined
      ? {
          ...read,
          filter: { ...(read.filter as Doc), sort: next.sort, sortReverse: next.sortReverse },
        }
      : read;
  // One tick above the old clock: the moved list wins a merge against an unmoved copy and loses
  // to any real edit.
  const clock = movesList(raw.source)
    ? { updatedAt: (typeof raw.updatedAt === "number" ? raw.updatedAt : 0) + 1 }
    : {};
  return { ...next, ...clock, source: carried };
}

const smartEntity = (raw: unknown) => (isRecord(raw) ? smartFields(sorts(raw)) : raw);
const savedFilter = (raw: unknown) =>
  isRecord(raw) && "group" in raw ? { ...raw, group: group(raw.group) } : raw;

const LISTS_OF: ReadonlyArray<[string, (raw: unknown) => unknown]> = [
  ["shelves", shelf],
  ["smartShelves", smartEntity],
  ["savedFilters", savedFilter],
  ["savedSmartFilters", smartEntity],
];

// Every retired id of a document, its profile snapshots and another account's buckets included.
export function readRetired(doc: Doc): Doc {
  const next: Doc = { ...doc };
  for (const [name, read] of LISTS_OF) {
    if (Array.isArray(next[name])) next[name] = next[name].map(read);
  }
  if (Array.isArray(next.profiles)) {
    next.profiles = next.profiles.map((profile: unknown) =>
      isRecord(profile) && isRecord(profile.snapshot)
        ? { ...profile, snapshot: readRetired(profile.snapshot) }
        : profile,
    );
  }
  const record = next.accountSettings;
  if (isRecord(record) && isRecord(record.buckets)) {
    const buckets = Object.entries(record.buckets).map(([key, bucket]) => [
      key,
      isRecord(bucket) ? readRetired(bucket) : bucket,
    ]);
    next.accountSettings = { ...record, buckets: Object.fromEntries(buckets) };
  }
  return next;
}
