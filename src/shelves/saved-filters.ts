// The filters the editors and the filter dialogs save, normal and smart: saved under a new id,
// changed, duplicated, renamed and deleted as the panel lists them, and the query each stands for.
import { kindOfList, withoutAlertsOn } from "../alerts/targets";
import type { SettingsDocument } from "../settings/model";

export type SavedFilterList = "savedFilters" | "savedSmartFilters";

interface Store {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

type Doc = Record<string, unknown>;

const PREFIX: Readonly<Record<SavedFilterList, string>> = {
  savedFilters: "sf_",
  savedSmartFilters: "ssf_",
};

type Entry = { readonly id: string; readonly name?: string } & Doc;

/** A new id for an entry of the list. */
export const newFilterId = (list: SavedFilterList, random: () => number): string =>
  `${PREFIX[list]}${random().toString(36).slice(2, 10)}`;

const NAME_LENGTH = 64;

/** A name as a saved filter keeps it: trimmed and cut at 64 characters. */
export const filterName = (name: string): string =>
  Array.from(name.trim()).slice(0, NAME_LENGTH).join("").trim();

// The fields a save writes; an unset one leaves the entry.
function withFields(entry: Doc, fields: Doc): Doc {
  const next: Doc = { ...entry };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

const entriesOf = (doc: SettingsDocument, list: SavedFilterList): Entry[] =>
  Array.isArray(doc[list]) ? (doc[list] as Entry[]) : [];

/** The source a saved filter previews and its condition as one shelf source, sorted by name: the
 *  library through a filter source without a preview source, else that source with the condition
 *  as its child filter. */
export function filterQuery(filter: Doc): Doc {
  const condition = filter.condition as Doc | undefined;
  const source = filter.source as Doc | undefined;
  if (!source)
    return {
      type: "filter",
      filter: { sort: "alphabetical", ...(condition ? { condition } : {}) },
    };
  return condition ? { ...source, childFilter: condition } : { ...source };
}

/** A shelf asking a saved filter's query, as the previews resolve it. */
export function filterShelf(filter: Doc, limit: number): Doc {
  const source = filterQuery(filter);
  return source.type === "filter"
    ? { id: `${String(filter.id ?? "")}-filter`, source, limit }
    : { id: `${String(filter.id ?? "")}-filter`, source, limit, sort: "alphabetical" };
}

// The list with a copy of the filter right after it, the copy without the original's clock.
function withCopy(
  doc: SettingsDocument | undefined,
  list: SavedFilterList,
  of: string,
  id: string,
  suffix: string,
) {
  const entries = doc ? entriesOf(doc, list) : [];
  const at = entries.findIndex((f) => f.id === of);
  const original = entries[at];
  if (!doc || !original) return undefined;
  const { updatedAt: _, ...rest } = structuredClone(original);
  const copy: Entry = {
    ...rest,
    id,
    name: filterName(`${String(original.name ?? "")} (${suffix})`),
  };
  return { doc, copy, entries: [...entries.slice(0, at + 1), copy, ...entries.slice(at + 1)] };
}

export function savedFilters(store: Store, random: () => number = Math.random) {
  const newId = (list: SavedFilterList) => newFilterId(list, random);
  const write = (doc: SettingsDocument, list: SavedFilterList, entries: Doc[]) =>
    store.save({ ...doc, [list]: entries });

  return {
    /** A normal filter holds its `condition`, and its description and preview source; a smart one
     *  the smart shelf fields it keeps. The name as `filterName` keeps it; nothing for an empty
     *  one. */
    async save(list: SavedFilterList, name: string, fields: Doc): Promise<Entry | undefined> {
      const doc = store.current();
      const trimmed = filterName(name);
      if (!doc || !trimmed) return undefined;
      const entry = withFields({ id: newId(list), name: trimmed }, fields) as Entry;
      return (await write(doc, list, [...entriesOf(doc, list), entry])) ? entry : undefined;
    },

    /** Writes the name and the fields over a stored filter, in one save; an unset field goes. */
    update(list: SavedFilterList, id: string, name: string, fields: Doc): Promise<boolean> {
      const doc = store.current();
      const trimmed = filterName(name);
      if (!doc || !trimmed || !entriesOf(doc, list).some((f) => f.id === id))
        return Promise.resolve(false);
      const next = entriesOf(doc, list).map((f) =>
        f.id === id ? withFields({ ...f, name: trimmed }, fields) : f,
      );
      return write(doc, list, next);
    },

    /** A copy under a new id, named with the suffix in parentheses, right after the original. */
    async duplicate(list: SavedFilterList, id: string, suffix: string): Promise<Entry | undefined> {
      const placed = withCopy(store.current(), list, id, newId(list), suffix);
      if (!placed) return undefined;
      return (await write(placed.doc, list, placed.entries)) ? placed.copy : undefined;
    },

    /** The name as `filterName` keeps it; nothing for an empty one. */
    rename(list: SavedFilterList, id: string, name: string): Promise<boolean> {
      const doc = store.current();
      const trimmed = filterName(name);
      if (!doc || !trimmed) return Promise.resolve(false);
      const next = entriesOf(doc, list).map((f) => (f.id === id ? { ...f, name: trimmed } : f));
      return write(doc, list, next);
    },

    remove(list: SavedFilterList, id: string): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      // The alerts that follow the filter go in the same save.
      return write(
        withoutAlertsOn(doc, kindOfList(list), id),
        list,
        entriesOf(doc, list).filter((f) => f.id !== id),
      );
    },
  };
}

export type SavedFilters = ReturnType<typeof savedFilters>;
