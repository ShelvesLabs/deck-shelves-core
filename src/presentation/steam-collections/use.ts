// What the Steam collection area and its dialogs read: the library as it changes and the games the
// shelf being edited finds.
import { useEffect, useState } from "react";
import { mayMiss, previewShelf } from "../../editor/preview";
import type { LibraryApp, LibraryList, LibraryPort } from "../../ports";
import type { Found, RowPick } from "../../steam-collections/copy";
import type { Presentation } from "../facade";
import { useScreen } from "../screen";

type Doc = Record<string, unknown>;

/** The shelf as the area reads it from its editor. */
export interface EditedShelf {
  readonly id: string;
  /** The draft's title, the collection's first name. */
  readonly title: string;
  /** The shelf as a save would write it. */
  readonly saved: Doc;
  readonly smart: boolean;
  readonly row: RowPick;
}

export interface LibraryLists {
  /** The library listed its collections once. */
  readonly loaded: boolean;
  readonly collections: readonly LibraryList[];
}

const NO_LISTS: LibraryLists = { loaded: false, collections: [] };

/** The library's collections now. */
export const listsOf = (library: LibraryPort | undefined): LibraryLists =>
  library ? { loaded: library.loaded, collections: library.collections() } : NO_LISTS;

/** The library's apps by id. */
export const appsOf = (library: LibraryPort | undefined): ReadonlyMap<number, LibraryApp> =>
  new Map((library?.apps() ?? []).map((app) => [app.appId, app]));

/** What `read` gives of the library, read again at each of its changes and at each answer of
 *  Steam to a change asked here; `read` keeps its identity between draws. */
export function useLibrary<T>(library: LibraryPort | undefined, read: (l?: LibraryPort) => T): T {
  const feature = useScreen().facade.steamCollections;
  const [value, setValue] = useState(() => read(library));
  useEffect(() => {
    const again = () => setValue(read(library));
    again();
    const stops = [library?.subscribe(again), feature?.subscribe(again)];
    return () => {
      for (const stop of stops) stop?.();
    };
  }, [library, feature, read]);
  return value;
}

// A resolve that fails counts as one that may lack games: nothing is taken out on its word.
async function gamesOf(facade: Presentation, draft: Doc, smart: boolean, signal: AbortSignal) {
  try {
    const result = await facade.preview(draft, { smart, kept: true, signal });
    return { ids: result.ids, total: result.total, mayMiss: mayMiss(result, draft.source) };
  } catch {
    return { ids: [], mayMiss: true };
  }
}

function useChanges(library: LibraryPort | undefined): number {
  const [changes, setChanges] = useState(0);
  useEffect(() => library?.subscribe(() => setChanges((n) => n + 1)), [library]);
  return changes;
}

/**
 * The games the shelf finds as its editor has it, under the id of the editor's own preview so a
 * random order is the one on show. The store is asked nothing. Unset while they are read; read
 * again when the shelf or the library changes.
 */
export function useFound(shelf: EditedShelf): Found | undefined {
  const { facade } = useScreen();
  const changes = useChanges(facade.ports.library);
  const [read, setRead] = useState<{ of: string; found: Found; changes: number }>();
  const draft = previewShelf(
    { ...shelf.saved, id: `${shelf.id}-preview` },
    shelf.row.limit,
    false,
    shelf.smart,
  );
  const of = JSON.stringify({ draft, smart: shelf.smart });
  useEffect(() => {
    const asked = JSON.parse(of) as { draft: Doc; smart: boolean };
    const controller = new AbortController();
    void gamesOf(facade, asked.draft, asked.smart, controller.signal).then((found) => {
      if (!controller.signal.aborted) setRead({ of, found, changes });
    });
    return () => controller.abort();
  }, [facade, of, changes]);
  // A library change reads them again behind the ones on show.
  return read?.of === of ? read.found : undefined;
}
