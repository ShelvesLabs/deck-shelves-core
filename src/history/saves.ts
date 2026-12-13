// A store that tells the history each change it saved, with where the change came from.
import type { SettingsDocument } from "../settings/model";
import type { SaveOptions } from "../settings/store";
import type { ShelfOrigin } from "./shelves";

type Doc = Record<string, unknown>;

export type Told = (before: Doc | undefined, after: Doc | undefined, origin: ShelfOrigin) => void;

interface Saving {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument, options?: SaveOptions): Promise<boolean>;
}

/** The same store, telling each save that went through as a change of `origin`. */
export function savingAs<S extends Saving>(store: S, origin: ShelfOrigin, told: Told): S {
  return {
    ...store,
    async save(doc: SettingsDocument, options?: SaveOptions) {
      const before = store.current();
      const saved = await store.save(doc, options);
      if (saved) told(before, doc, origin);
      return saved;
    },
  };
}

/** A show of a document the backend already wrote, told as a change of `origin`. */
export function showingAs(
  show: (doc: SettingsDocument) => void,
  current: () => SettingsDocument | undefined,
  origin: ShelfOrigin,
  told: Told,
) {
  return (doc: SettingsDocument) => {
    const before = current();
    show(doc);
    told(before, doc, origin);
  };
}
