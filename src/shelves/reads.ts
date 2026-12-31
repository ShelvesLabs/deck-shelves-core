// What a stored shelf reads, so a change resolves only the shelves it can move, and the inputs
// whose change makes it a different request.
import type { Dependencies } from "@santojon/resolver";
import { recipeDeviceReads, recipeReads, recipeReadsOnline } from "../providers/recipes";
import { OFFICIAL_LISTS } from "../registry/official";
import { isUnlimited } from "../settings/shelves";
import type { Stored } from "../settings/values";
import type { CanonicalShelf } from "./canonical";
import { CURRENT_LANGUAGE } from "./client-language";
import { LANGUAGE_TYPE } from "./language-asks";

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
  /** Set for a condition on the languages of games, whose lists the store gives after the
   *  shelf resolved. */
  languages?: true;
  /** Set for a recipe that reads the online switches, which any change of the settings may move. */
  settings?: true;
  /** Data that differs between two accounts on one library: game lists, recipes, a field that
   *  depends on the account, a source the core does not read itself. */
  account: boolean;
}

const LISTS = new Set<string>(OFFICIAL_LISTS);
const RECENCY = new Set(["recent", "game.lastPlayed"]);
const MAX_DEPTH = 8;

function keysOf(keys: unknown): string[] {
  if (typeof keys === "string") return [keys];
  return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string") : [];
}

function innerConditions(node: Stored): unknown[] {
  const inner = Array.isArray(node.conditions) ? node.conditions : [];
  if (typeof node.filter !== "string") return inner;
  return [...inner, ...(node.options?.conditions ?? [])];
}

// The fields a condition names itself, whose cells the broker tells changes of.
function readCondition(c: unknown, r: ShelfReads, depth = 0) {
  if (!c || typeof c !== "object" || depth > MAX_DEPTH) return;
  const node = c as Stored;
  for (const child of innerConditions(node)) readCondition(child, r, depth + 1);
  if (typeof node.field !== "string") return;
  r.fields.add(node.field);
  r.device ||= node.field.startsWith("device.");
}

// A sort by recency moves with each launch; a field key is followed like a condition's field.
function readSort(keys: unknown, r: ShelfReads) {
  for (const key of keysOf(keys)) {
    if (RECENCY.has(key)) r.launches = true;
    if (key.includes(".")) r.fields.add(key);
  }
}

// A filter type, a sort definition or an order provider may read the library, and is read again
// when a provider of that id comes or goes; only a request that reads the clock moves with time.
function readRequest(read: Dependencies, r: ShelfReads) {
  const named = [...read.filters, ...read.sorts, ...read.orders];
  for (const name of named) r.named.add(name);
  if (named.length > 0) r.library = true;
  if (read.clock.length > 0) r.time = true;
  if (read.filters.includes(LANGUAGE_TYPE)) r.languages = true;
}

/** The recipes a smart source names. */
export const recipeModes = (source: Stored): string[] =>
  [source.mode, ...(source.compositeModes ?? [])].filter(
    (mode): mode is string => typeof mode === "string",
  );

// An official recipe reads the library, the fields it declares, whose changes the broker tells, and
// the clock; a plugin's declares no data, so it may read any of it.
function readRecipe(mode: string, r: ShelfReads) {
  const fields = [...recipeReads(mode), ...recipeDeviceReads(mode)];
  if (fields.length === 0) r.everything = true;
  for (const field of fields) r.fields.add(field);
  r.library = true;
  r.time = true;
  r.launches = true;
  r.account = true;
  r.device ||= recipeDeviceReads(mode).length > 0;
  if (recipeReadsOnline(mode)) r.settings = true;
}

// A recipe is named for the registry.
function readRecipes(source: Stored, r: ShelfReads) {
  for (const mode of recipeModes(source)) {
    r.named.add(mode);
    readRecipe(mode, r);
  }
}

function readSource(s: unknown, r: ShelfReads, depth = 0) {
  if (!s || typeof s !== "object" || depth > MAX_DEPTH) return;
  const source = s as Stored;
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
      r.account = true;
      if (LISTS.has(id)) {
        r.gameLists.add(id);
        if (id === "history_source") r.launches = true;
        if (id === "dynamic_collections") r.library = true;
      } else r.everything = true;
      break;
    }
    case "smart":
      readRecipes(source, r);
      readCondition(source.condition, r);
      break;
    case "composite":
      for (const child of source.sources ?? []) readSource(child, r, depth + 1);
      break;
    default:
      r.account = true;
  }
}

/** What a stored shelf, or a smart shelf as its source, reads, with what its request reads;
 *  `byAccount` tells the fields that depend on the account. */
export function readsOf(
  shelf: Stored,
  source: Stored | undefined,
  read: Dependencies,
  byAccount: (field: string) => boolean = () => true,
): ShelfReads {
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
    account: false,
  };
  readSource(source, r);
  readRequest(read, r);
  readSort(shelf.sort, r);
  readSort(shelf.manualBaseSort, r);
  r.account ||= [...read.fields, ...r.fields].some(byAccount);
  return r;
}

// The fields of its own a shelf's request reads, beside its source.
const REQUEST_FIELDS = [
  "limit",
  "sort",
  "sortReverse",
  "manualOrder",
  "manualBaseSort",
  "manualBaseSortReverse",
  "hiddenAppIds",
  "dedupeByExactName",
  "randomHoldHours",
] as const;

// Key order does not make two requests differ.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, canonical((value as Stored)[k])]),
  );
}

// A condition on the client's language, as the key writes it.
const ON_CLIENT_LANGUAGE = `"language":"${CURRENT_LANGUAGE}"`;

/** Equal for two requests only when every input of the result is equal: the client's language is
 *  one for a shelf with a condition on it. */
export function requestKey(
  shelf: CanonicalShelf,
  globalDedupe: boolean,
  account: string,
  language = "",
): string {
  const { id, stored, source, refreshIntervalMinutes } = shelf;
  const own = Object.fromEntries(REQUEST_FIELDS.map((k) => [k, shelf.fields[k]]));
  // Off is the same request as unset.
  const fields = { ...own, unlimited: isUnlimited(shelf.fields) || undefined };
  const inputs = { id, stored, source, refreshIntervalMinutes, fields, globalDedupe, account };
  const key = JSON.stringify(canonical(inputs));
  return key.includes(ON_CLIENT_LANGUAGE) ? `${key} ${language}` : key;
}
