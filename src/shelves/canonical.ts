// The document's shelves and smart shelves read as one list. Each canonical shelf says which list
// stores it, holds one source and keeps every other field as stored; the way back builds each
// entry from those alone, so the document's two lists never change by being read.
import { type Doc, isRecord, type Stored } from "../settings/values";

/** The list that stores a shelf: `shelves` or `smartShelves`. */
export type StoredKind = "shelf" | "smart";

export interface CanonicalShelf {
  readonly id: string;
  readonly stored: StoredKind;
  /** A stored shelf's own source; a stored smart shelf's recipe as a smart source, with its
   *  parameters, its condition, its composite modes and how they combine. */
  readonly source?: Stored;
  /** How long a recipe's answer holds; hours and days the Home shows the shelf in. Set from a
   *  stored smart shelf alone. */
  readonly refreshIntervalMinutes?: unknown;
  readonly visibleHours?: unknown;
  readonly visibleDaysOfWeek?: unknown;
  /** Every other field of the entry, as stored. */
  readonly fields: Stored;
}

// What a smart shelf's entry holds of its recipe, which the smart source carries.
const RECIPE = ["mode", "smartParams", "condition", "compositeModes", "compositeCombine"];
const SMART_ONLY = ["refreshIntervalMinutes", "visibleHours", "visibleDaysOfWeek"];

// What an entry gives a canonical shelf beside its `fields`.
type Own = Omit<CanonicalShelf, "stored" | "fields">;

// The entry's fields of those names, and its others; a field it lacks is in neither.
function split<Named = Stored>(entry: Stored, names: readonly string[]): [Named, Stored] {
  const named: Doc = {};
  const others: Stored = {};
  for (const [key, value] of Object.entries(entry))
    (names.includes(key) ? named : others)[key] = value;
  return [named as Named, others];
}

function ofShelf(entry: Stored): CanonicalShelf {
  const [own, fields] = split<Own>(entry, ["id", "source"]);
  return { ...own, stored: "shelf", fields };
}

function ofSmart(entry: Stored): CanonicalShelf {
  const [own, rest] = split<Own>(entry, ["id", ...SMART_ONLY]);
  const [recipe, fields] = split(rest, RECIPE);
  return { ...own, stored: "smart", source: { type: "smart", ...recipe }, fields };
}

/** An entry of one of the two lists as a canonical shelf. */
export const canonicalShelf = (entry: Stored, stored: StoredKind): CanonicalShelf =>
  stored === "smart" ? ofSmart(entry) : ofShelf(entry);

// A smart shelf's entry holds its source's members beside its own fields, without the type.
function sourceFields(shelf: CanonicalShelf): Stored {
  if (shelf.source === undefined) return {};
  if (shelf.stored === "shelf") return { source: shelf.source };
  const { type: _type, ...recipe } = shelf.source;
  return recipe;
}

/** A canonical shelf as the entry its list stores. */
export function storedEntry(shelf: CanonicalShelf): Stored {
  const { stored: _stored, source: _source, fields, ...own } = shelf;
  return { ...fields, ...sourceFields(shelf), ...own };
}

const entriesOf = (list: unknown): Stored[] => (Array.isArray(list) ? list.filter(isRecord) : []);

// The document's lists in the order the shelves are read, with the kind each stores.
const LISTS = [
  ["shelves", "shelf"],
  ["smartShelves", "smart"],
] as const;

// The lists to read: both, or the one that stores a kind.
const listsOf = (stored?: StoredKind) => LISTS.filter(([, kind]) => !stored || kind === stored);

/** The document's two lists as one: its shelves in their order, then its smart shelves in theirs.
 *  With a stored kind, those of its list alone. */
export function canonicalShelves(doc: Stored, stored?: StoredKind): CanonicalShelf[] {
  return listsOf(stored).flatMap(([list, kind]) =>
    entriesOf(doc[list]).map((entry) => canonicalShelf(entry, kind)),
  );
}

/** The first of them with that id: a shelf before a smart shelf of the same id. With a stored
 *  kind, the one of that id its list holds. */
export function shelfOf(doc: Stored, id: string, stored?: StoredKind): CanonicalShelf | undefined {
  for (const [list, kind] of listsOf(stored)) {
    const entry = entriesOf(doc[list]).find((s) => s.id === id);
    if (entry) return canonicalShelf(entry, kind);
  }
  return undefined;
}

/** The way back: the two lists, entry for entry in the same order. */
export function storedLists(shelves: readonly CanonicalShelf[]): {
  shelves: Stored[];
  smartShelves: Stored[];
} {
  const listOf = (stored: StoredKind) =>
    shelves.filter((s) => s.stored === stored).map(storedEntry);
  return { shelves: listOf("shelf"), smartShelves: listOf("smart") };
}

/** What a request is made from: the shelf's fields under its id, and its source. A stored smart
 *  shelf's recipes are asked by its sort and keep an answer for its interval, which a smart source
 *  a shelf stores carries itself. */
export function requestParts(shelf: CanonicalShelf): { shelf: Stored; source?: Stored } {
  const fields = { ...shelf.fields, id: shelf.id };
  if (shelf.stored === "shelf") return { shelf: fields, source: shelf.source };
  const { refreshIntervalMinutes } = shelf;
  const source = { ...shelf.source, sort: shelf.fields.sort, refreshIntervalMinutes };
  return { shelf: fields, source };
}
