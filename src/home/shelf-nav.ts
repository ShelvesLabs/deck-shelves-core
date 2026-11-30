// The shelf nav's rows when the area draws none, and the shelf it opens on without a focused card:
// both from the document, each kind shown by its rules as stored.
type Doc = Record<string, unknown>;

export interface NavRow {
  readonly id: string;
  readonly title: string;
}

/** The id the shelf nav and its providers know the client's recents row by. */
export const RECENTS_ROW = "__ds_native_recents__";

type Shows = (shelf: Doc, smart: boolean) => boolean;

const smartShown = (doc: Doc, shows: Shows) =>
  doc.smartShelvesEnabled === true
    ? ((doc.smartShelves ?? []) as Doc[]).filter(
        (s) => s?.enabled !== false && s.hidden !== true && shows(s, true),
      )
    : [];

/** Shelves on and not hidden and the smart shelves shown, the shelves first when the smart ones go
 *  at the bottom or the recents are hidden. */
export function documentRows(doc: Doc, shows: Shows): NavRow[] {
  const shelves = ((doc.shelves ?? []) as Doc[]).filter((s) => s?.enabled && s.hidden !== true);
  const smart = smartShown(doc, shows);
  const shelvesFirst = doc.smartShelvesAtBottom === true || doc.hideRecents === true;
  const rows = shelvesFirst ? [...shelves, ...smart] : [...smart, ...shelves];
  return rows.map((s) => ({ id: String(s.id), title: (s.title as string) || "—" }));
}

/** The first shelf shown, else the first smart shelf shown. */
export function firstShown(doc: Doc, shows: Shows): string | undefined {
  const shelf = ((doc.shelves ?? []) as Doc[]).find(
    (s) => s?.enabled && s.hidden !== true && shows(s, false),
  );
  if (shelf) return String(shelf.id);
  const smart = smartShown(doc, shows)[0];
  return smart ? String(smart.id) : undefined;
}
