// What a stored shelf reads, so a change resolves only the shelves it can move, and the inputs
// whose change makes it a different request.
import { OFFICIAL_LISTS } from "../registry/official";

// biome-ignore lint/suspicious/noExplicitAny: the document's shapes are validated by its reader
type Doc = Record<string, any>;

export interface ShelfReads {
  /** Data no declaration names, so any change may move it. */
  everything: boolean;
  /** The library's apps and their data. */
  library: boolean;
  /** Collections and tabs, by id or name, compared by their apps. */
  readonly libraryLists: Set<string>;
  readonly gameLists: Set<string>;
  /** Sources, recipes and order providers named, by id. */
  readonly named: Set<string>;
  readonly fields: Set<string>;
  device: boolean;
  /** The play history or a recency order, which a launch moves. */
  launches: boolean;
  time: boolean;
}

const LISTS = new Set<string>(OFFICIAL_LISTS);
const RECENCY = new Set(["recent", "game.lastPlayed"]);
const MAX_DEPTH = 8;

function keysOf(keys: unknown): string[] {
  if (typeof keys === "string") return [keys];
  return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string") : [];
}

function readCondition(c: unknown, r: ShelfReads, depth = 0) {
  if (!c || typeof c !== "object" || depth > MAX_DEPTH) return;
  const node = c as Doc;
  if (Array.isArray(node.conditions)) {
    for (const child of node.conditions) readCondition(child, r, depth + 1);
  }
  if (typeof node.field === "string") {
    r.fields.add(node.field);
    if (node.field.startsWith("device.")) r.device = true;
    r.time = true;
  }
  if (typeof node.filter === "string") {
    r.library = true;
    r.time = true;
    r.named.add(node.filter);
    for (const child of node.options?.conditions ?? []) readCondition(child, r, depth + 1);
  }
}

// A key that is not a field is an alias's or an order provider's: it may read the library, and is
// read again when a provider of that id comes or goes.
function readSort(keys: unknown, r: ShelfReads) {
  for (const key of keysOf(keys)) {
    if (RECENCY.has(key)) r.launches = true;
    if (key.includes(".")) r.fields.add(key);
    else {
      r.named.add(key);
      r.library = true;
    }
  }
}

function readSource(s: unknown, r: ShelfReads, depth = 0) {
  if (!s || typeof s !== "object" || depth > MAX_DEPTH) return;
  const source = s as Doc;
  readCondition(source.childFilter, r);
  readCondition(source.postFilter, r);
  readSort(source.sort, r);
  switch (source.type) {
    case "collection":
      r.libraryLists.add(String(source.collectionId ?? ""));
      break;
    case "tab":
      r.libraryLists.add(String(source.tab ?? ""));
      r.library = true;
      break;
    case "filter":
      r.library = true;
      readCondition(source.filter?.condition, r);
      readSort(source.filter?.sort, r);
      break;
    case "builtin":
    case "external": {
      const id = String(source.sourceId ?? "");
      r.named.add(id);
      if (LISTS.has(id)) {
        r.gameLists.add(id);
        if (id === "history_source") r.launches = true;
        if (id === "dynamic_collections") r.library = true;
      } else r.everything = true;
      break;
    }
    case "smart":
      for (const mode of [source.mode, ...(source.compositeModes ?? [])])
        if (typeof mode === "string") r.named.add(mode);
      readCondition(source.condition, r);
      // A recipe declares no data, so it may read any of it.
      r.everything = true;
      break;
    case "composite":
      for (const child of source.sources ?? []) readSource(child, r, depth + 1);
      break;
  }
}

/** What a stored shelf, or a smart shelf as its source, reads. */
export function readsOf(shelf: Doc, source: Doc | undefined): ShelfReads {
  const r: ShelfReads = {
    everything: false,
    library: false,
    libraryLists: new Set(),
    gameLists: new Set(),
    named: new Set(),
    fields: new Set(),
    device: false,
    launches: false,
    time: false,
  };
  readSource(source, r);
  readSort(shelf.sort, r);
  readSort(shelf.manualBaseSort, r);
  return r;
}

const REQUEST_KEYS = [
  "source",
  "limit",
  "sort",
  "sortReverse",
  "manualOrder",
  "manualBaseSort",
  "manualBaseSortReverse",
  "hiddenAppIds",
  "dedupeByExactName",
  "mode",
  "smartParams",
  "condition",
  "compositeModes",
  "compositeCombine",
  "refreshIntervalMinutes",
] as const;

// Key order does not make two requests differ.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, canonical((value as Doc)[k])]),
  );
}

/** Equal for two requests only when every input of the result is equal. */
export function requestKey(shelf: Doc, globalDedupe: boolean, account: string): string {
  const inputs = Object.fromEntries(REQUEST_KEYS.map((k) => [k, shelf[k]]));
  return JSON.stringify(canonical({ ...inputs, id: shelf.id, globalDedupe, account }));
}
