// The filters the editors save, normal and smart: saved under a new id, renamed and deleted as the
// panel lists them.
import type { SettingsDocument } from "../settings/model";

export type SavedFilterList = "savedFilters" | "savedSmartFilters";

interface Store {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

const PREFIX: Readonly<Record<SavedFilterList, string>> = {
  savedFilters: "sf_",
  savedSmartFilters: "ssf_",
};

type Entry = { readonly id: string; readonly name?: string } & Record<string, unknown>;

const NAME_LENGTH = 64;

export function savedFilters(store: Store, random: () => number = Math.random) {
  const entries = (doc: SettingsDocument, list: SavedFilterList): Entry[] =>
    Array.isArray(doc[list]) ? (doc[list] as Entry[]) : [];

  return {
    /** A normal filter holds its `condition`; a smart one the smart shelf fields it keeps. Trimmed
     *  and cut at 64 characters; nothing for an empty name. */
    async save(
      list: SavedFilterList,
      name: string,
      fields: Record<string, unknown>,
    ): Promise<Entry | undefined> {
      const doc = store.current();
      const trimmed = name.trim().slice(0, NAME_LENGTH);
      if (!doc || !trimmed) return undefined;
      const entry: Entry = {
        id: `${PREFIX[list]}${random().toString(36).slice(2, 10)}`,
        name: trimmed,
        ...fields,
      };
      return (await store.save({ ...doc, [list]: [...entries(doc, list), entry] }))
        ? entry
        : undefined;
    },

    /** Trimmed and cut at 64 characters; nothing for an empty name. */
    rename(list: SavedFilterList, id: string, name: string): Promise<boolean> {
      const doc = store.current();
      const trimmed = name.trim().slice(0, NAME_LENGTH);
      if (!doc || !trimmed) return Promise.resolve(false);
      const next = entries(doc, list).map((f) => (f.id === id ? { ...f, name: trimmed } : f));
      return store.save({ ...doc, [list]: next });
    },

    remove(list: SavedFilterList, id: string): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      return store.save({ ...doc, [list]: entries(doc, list).filter((f) => f.id !== id) });
    },
  };
}

export type SavedFilters = ReturnType<typeof savedFilters>;
