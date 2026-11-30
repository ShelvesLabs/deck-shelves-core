// The migration to version 3: every filter tree of the earlier line becomes a condition, keeping
// what it chose. It runs once, after the migrations of version 2, and changes no clock.
import type { Condition } from "../conditions";
import { readEarlierFlatFilter, readEarlierGroup } from "./earlier-trees";
import { type Doc, isFiniteNumber, isRecord } from "./values";

const MAX_DEPTH = 32;
const ENTITY_TREES: ReadonlyArray<[string, string]> = [
  ["smartShelves", "filterGroup"],
  ["savedFilters", "group"],
  ["savedSmartFilters", "filterGroup"],
];

// A group as a condition; one without items, or whose items are not a list, as none.
function groupCondition(group: unknown, depth = 0): Condition | undefined {
  const read = readEarlierGroup(group, "", []);
  if (!read || !Array.isArray(read.items) || depth >= MAX_DEPTH) return undefined;
  const conditions = read.items.flatMap((item: Doc) => itemCondition(item, depth) ?? []);
  if (conditions.length === 0) return undefined;
  return { match: read.mode === "or" ? "any" : "all", conditions };
}

const COMPOSITES = new Set(["weightedFilter", "priorityFilter", "exclusionGroup"]);

// A composite's children as its own conditions, each weight beside its condition when weighted.
// A child group without items passes every app, as the earlier line read it.
function compositeOptions(type: string, params: Doc, depth: number): Doc {
  const { children, ...rest } = params;
  const conditions: Condition[] = [];
  const weights: number[] = [];
  for (const child of Array.isArray(children) ? children : []) {
    if (!isRecord(child) || depth >= MAX_DEPTH) continue;
    const condition = itemCondition(child, depth + 1) ?? { match: "all", conditions: [] };
    conditions.push(condition);
    weights.push(isFiniteNumber(child.weight) ? child.weight : 1);
  }
  return type === "weightedFilter" ? { ...rest, conditions, weights } : { ...rest, conditions };
}

// An item holding a nested group is that group; an inverted item is negated.
function itemCondition(item: Doc, depth: number): Condition | undefined {
  const negate = item.inverted === true ? ({ negate: true } as const) : {};
  if (item.type === "merge") {
    const nested = groupCondition(item.params, depth + 1);
    return nested && { ...nested, ...negate };
  }
  const type = String(item.type);
  if (COMPOSITES.has(type)) {
    const params = isRecord(item.params) ? item.params : {};
    return { filter: type, options: compositeOptions(type, params, depth), ...negate };
  }
  const options = isRecord(item.params) ? { options: item.params } : {};
  return { filter: type, ...options, ...negate };
}

function playtime(filter: Doc): Condition[] {
  const { minPlaytimeMinutes: min, maxPlaytimeMinutes: max } = filter;
  const options: Doc = {};
  if (isFiniteNumber(min)) options.minHours = min / 60;
  if (isFiniteNumber(max)) options.maxHours = max / 60;
  return Object.keys(options).length > 0 ? [{ filter: "playtimeRange", options }] : [];
}

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value !== "";

function hidden({ hidden: value }: Doc): Condition[] {
  if (value === "only" || value === true) return [{ filter: "hidden", options: { mode: "only" } }];
  return value === false ? [{ filter: "hidden", options: { mode: "exclude" } }] : [];
}

function updatePending({ updatePending: value }: Doc): Condition[] {
  if (value === true) return [{ filter: "updatePending" }];
  return value === false ? [{ filter: "updatePending", negate: true }] : [];
}

const set = (on: unknown, condition: Condition): Condition[] => (on ? [condition] : []);

// The flat form of early releases: each field that is set, in this order, as the earlier line
// passed apps on it.
const FLAT: ReadonlyArray<(filter: Doc) => Condition[]> = [
  (f) => set(f.favorites, { filter: "favorites" }),
  hidden,
  (f) => set(f.nonSteam, { filter: "nonSteam" }),
  (f) => set(f.installed, { filter: "installed" }),
  (f) =>
    set(nonEmpty(f.nameIncludes), { filter: "nameIncludes", options: { text: f.nameIncludes } }),
  (f) => set(nonEmpty(f.nameRegex), { filter: "nameRegex", options: { pattern: f.nameRegex } }),
  (f) =>
    set(isFiniteNumber(f.playedWithinDays), {
      filter: "playedWithinDays",
      options: { days: f.playedWithinDays },
    }),
  playtime,
  (f) =>
    set(Array.isArray(f.deckCompatibility) && f.deckCompatibility.length > 0, {
      filter: "deckCompatibility",
      options: { levels: f.deckCompatibility },
    }),
  updatePending,
];

const flatConditions = (filter: Doc): Condition[] => FLAT.flatMap((build) => build(filter));

const FLAT_FIELDS = [
  "favorites",
  "hidden",
  "nonSteam",
  "installed",
  "nameIncludes",
  "nameRegex",
  "playedWithinDays",
  "minPlaytimeMinutes",
  "maxPlaytimeMinutes",
  "deckCompatibility",
  "updatePending",
  "filterGroup",
];

// A group with items wins over the flat fields, as the earlier line read it; the sort stays.
function filterWithCondition(value: unknown): Doc {
  const filter = readEarlierFlatFilter(value ?? {}, "", []);
  const group = filter.filterGroup;
  const hasItems = isRecord(group) && Array.isArray(group.items) && group.items.length > 0;
  const flat = flatConditions(filter);
  const condition = hasItems
    ? groupCondition(group)
    : flat.length > 0
      ? ({ match: "all", conditions: flat } as Condition)
      : undefined;
  const kept = Object.fromEntries(
    Object.entries(filter).filter(([key]) => !FLAT_FIELDS.includes(key)),
  );
  // The earlier line ordered a flat filter on recent play by recency, whatever single key it held.
  if (!hasItems && isFiniteNumber(filter.playedWithinDays) && !Array.isArray(kept.sort)) {
    kept.sort = "recent";
  }
  return condition ? { ...kept, condition } : kept;
}

function sourceWithConditions(source: unknown, depth = 0): unknown {
  if (!isRecord(source)) return source;
  const next: Doc = { ...source };
  for (const key of ["childFilter", "postFilter"]) {
    if (!(key in next)) continue;
    const condition = groupCondition(next[key]);
    if (condition) next[key] = condition;
    else delete next[key];
  }
  if (next.type === "filter") next.filter = filterWithCondition(next.filter);
  if (next.type === "composite" && Array.isArray(next.sources) && depth < MAX_DEPTH) {
    next.sources = next.sources.map((child) => sourceWithConditions(child, depth + 1));
  }
  return next;
}

function entityWithCondition(entity: unknown, key: string): unknown {
  if (!isRecord(entity) || !(key in entity)) return entity;
  const { [key]: tree, ...rest } = entity;
  const condition = groupCondition(tree);
  return condition ? { ...rest, condition } : rest;
}

function mapList(doc: Doc, name: string, convert: (entity: unknown) => unknown): void {
  const entities = doc[name];
  if (Array.isArray(entities)) doc[name] = entities.map(convert);
}

// The lists that hold trees, in a document or in a part of one kept whole: a profile's snapshot
// and another account's bucket.
function listsWithConditions(doc: Doc): Doc {
  const next: Doc = { ...doc };
  mapList(next, "shelves", (shelf) =>
    isRecord(shelf) && "source" in shelf
      ? { ...shelf, source: sourceWithConditions(shelf.source) }
      : shelf,
  );
  for (const [name, key] of ENTITY_TREES) mapList(next, name, (e) => entityWithCondition(e, key));
  mapList(next, "profiles", (profile) =>
    isRecord(profile) && isRecord(profile.snapshot)
      ? { ...profile, snapshot: listsWithConditions(profile.snapshot) }
      : profile,
  );
  return next;
}

// Converts every earlier tree of a document, its snapshots and buckets included.
export function convertTrees(doc: Doc): Doc {
  const next = listsWithConditions(doc);
  const record = next.accountSettings;
  if (isRecord(record) && isRecord(record.buckets)) {
    const buckets = Object.entries(record.buckets).map(([key, bucket]) => [
      key,
      isRecord(bucket) ? listsWithConditions(bucket) : bucket,
    ]);
    next.accountSettings = { ...record, buckets: Object.fromEntries(buckets) };
  }
  return next;
}
