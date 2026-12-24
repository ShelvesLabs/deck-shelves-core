// What an edit changed of a stored shelf, so one opened and saved stays as it was, whatever the
// version that wrote it.
import { primarySortKey, type ShelfDraft, shownSort } from "./shelf-draft";

type Doc = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of a save that differ from what it would write of the shelf as it was opened; those
 *  read together go together. */
export function changedFields(
  patch: Doc,
  opened: Doc,
  together: readonly (readonly string[])[] = [],
): Doc {
  const changed = new Set(Object.keys(patch).filter((key) => !same(patch[key], opened[key])));
  const group = together.filter((fields) => fields.some((field) => changed.has(field))).flat();
  for (const field of group) changed.add(field);
  return Object.fromEntries([...changed].map((key) => [key, patch[key]]));
}

// What the editor has of a shelf's order, and every field a save writes it to.
const ORDER_FIELDS = [
  "source",
  "sort",
  "sortReverse",
  "manualOrder",
  "manualBaseSort",
  "manualBaseSortReverse",
  "randomHoldHours",
] as const;

const orderOf = (draft: ShelfDraft) => [
  draft.sourceType === "filter",
  draft.additionalSources.length > 0,
  draft.filter,
  draft.sort,
  draft.sortReverse,
  draft.manualOrder,
  draft.manualBaseSort,
  draft.manualBaseSortReverse,
  draft.randomHoldHours,
];

const given = (fields: Doc): Doc =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

function withStoredOrder(source: Doc, stored: Doc | undefined): Doc {
  if (source.type !== "filter" || stored?.type !== "filter") return source;
  const { sort, sortReverse } = (stored.filter ?? {}) as Doc;
  return { ...source, filter: given({ ...(source.filter as Doc), sort, sortReverse }) };
}

// The source as edited, its first filter's sort as it is stored.
function sourceInOrder(source: Doc, stored: Doc | undefined): Doc {
  if (source.type !== "composite") return withStoredOrder(source, stored);
  const [first, ...others] = source.sources as Doc[];
  const [was] = (stored?.sources ?? []) as Doc[];
  return { ...source, sources: [withStoredOrder(first as Doc, was), ...others] };
}

const byHand = (draft: ShelfDraft) => primarySortKey(shownSort(draft)) === "manual";

// Whether the first filter keeps its own sort: always in the same order, and in a composite as
// long as it is sorted by hand, where that sort gives the games not placed their order.
function keepsOrder(now: ShelfDraft, opened: ShelfDraft): boolean {
  const several = now.additionalSources.length > 0 && opened.additionalSources.length > 0;
  return same(orderOf(now), orderOf(opened)) || (several && byHand(now) && byHand(opened));
}

/** What a save writes over a stored shelf: the fields the edit changed. The order goes as a whole
 *  once it changed, and stays where it is stored until then. */
export function shelfChanges(
  stored: Doc,
  now: { readonly draft: ShelfDraft; readonly patch: Doc },
  opened: { readonly draft: ShelfDraft; readonly patch: Doc },
): Doc {
  const ordered = same(orderOf(now.draft), orderOf(opened.draft));
  const changed = changedFields(now.patch, opened.patch, ordered ? [] : [ORDER_FIELDS]);
  if (!("source" in changed) || !keepsOrder(now.draft, opened.draft)) return changed;
  return {
    ...changed,
    source: sourceInOrder(changed.source as Doc, stored.source as Doc | undefined),
  };
}
