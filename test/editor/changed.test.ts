// A stored shelf opened in the editor and saved: untouched it stays as it was, in every shape an
// earlier version or a card's menu left it; an edit writes its own field and keeps the order.
import { describe, expect, it } from "vitest";
import { shelfChanges } from "../../src/editor/changed";
import { type ShelfDraft, shelfDraft } from "../../src/editor/shelf-draft";
import { shelfPatch } from "../../src/editor/shelf-save";
import type { Doc } from "../../src/settings/values";
import { ctx, shelfOf } from "./support";

const PLACED = [105, 102, 107];
const INSTALLED = { match: "all", conditions: [{ filter: "installed" }] } as const;
const FAVORITES = { match: "all", conditions: [{ filter: "favorites" }] } as const;
const SORTS = [undefined, "alphabetical", "recent", "manual", ["playtime", "alphabetical"]];

const filterOf = (sort: unknown, reverse: unknown, condition: unknown = INSTALLED): Doc => ({
  type: "filter",
  filter: {
    condition,
    ...(sort !== undefined && { sort }),
    ...(reverse !== undefined && { sortReverse: reverse }),
  },
});
const composite = (first: Doc): Doc => ({
  type: "composite",
  combine: "union",
  sources: [first, { type: "tab", tab: "favorites", sort: "recent", limit: 3 }],
});
const OTHERS: readonly Doc[] = [
  { type: "tab", tab: "installed" },
  { type: "tab", tab: "installed", sort: "recent", limit: 3 },
  { type: "builtin", sourceId: "pinned_games" },
  { type: "collection", collectionId: "c1", childFilter: INSTALLED },
  composite({ type: "tab", tab: "installed", manualOrder: PLACED }),
  composite({ type: "tab", tab: "installed", sort: "manual", manualOrder: PLACED, limit: 5 }),
];

// Every place an order may be stored in, with and without a list placed by hand.
const orders = SORTS.flatMap((sort) =>
  [undefined, true].flatMap((sortReverse) =>
    [undefined, PLACED].flatMap((manualOrder) =>
      [undefined, "recent"].map((manualBaseSort): Doc => {
        const given = { sort, sortReverse, manualOrder, manualBaseSort };
        return Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined));
      }),
    ),
  ),
);
const filters = SORTS.flatMap((sort) => [undefined, true].map((r) => [sort, r] as const));

const written = (draft: ShelfDraft) => ({
  draft,
  patch: shelfPatch(draft, {
    highlightPickerOpen: false,
    hiddenPickerOpen: false,
    newShelf: "New",
  }),
});
/** The shelf as stored after an edit and a save. */
function saved(shelf: Doc, edit: (draft: ShelfDraft) => ShelfDraft = (draft) => draft): Doc {
  const opened = shelfDraft(shelf, ctx);
  const changes = shelfChanges(shelf, written(edit(opened)), written(opened));
  return JSON.parse(JSON.stringify({ ...shelf, ...changes }));
}

describe("a stored shelf saved", () => {
  it("untouched stays as it was, wherever its order is stored", () => {
    const sources = [
      ...filters.map(([sort, reverse]) => filterOf(sort, reverse)),
      ...filters.map(([sort, reverse]) => composite(filterOf(sort, reverse))),
      ...OTHERS,
    ];
    const shelves = sources.flatMap((source) => orders.map((order) => shelfOf(source, order)));
    expect(shelves.length).toBeGreaterThan(1_000);
    for (const shelf of shelves) expect(saved(shelf)).toEqual(shelf);
  });

  it("untouched keeps a missing title and limit, and what the editor does not show", () => {
    const shelf = { id: "s", enabled: true, source: filterOf(undefined, undefined), later: 1 };
    expect(saved(shelf)).toEqual(shelf);
    const odd = shelfOf(filterOf("recent", undefined), { title: "", logoSize: 500, autoPin: {} });
    expect(saved(odd)).toEqual(odd);
  });

  const alone = (source: Doc) => source;
  it.each([
    ["a filter", alone],
    ["a composite", composite],
  ] as const)("with another condition on %s changes that alone", (_, on) => {
    const cases = filters.flatMap(([sort, reverse]) =>
      orders.map((order) => {
        const holding = (condition: unknown) =>
          shelfOf(on(filterOf(sort, reverse, condition)), order);
        return [holding(INSTALLED), holding(FAVORITES)] as const;
      }),
    );
    for (const [shelf, wanted] of cases)
      expect(saved(shelf, (draft) => ({ ...draft, condition: FAVORITES }))).toEqual(wanted);
  });
});

describe("a filter shelf sorted by hand on the shelf alone", () => {
  // As "Add to shelf" leaves one.
  const shelf = shelfOf(filterOf(undefined, undefined), {
    sort: "manual",
    sortReverse: false,
    manualBaseSort: "recent",
    manualOrder: PLACED,
  });

  it("opens by hand, and keeps the list over any number of saves", () => {
    const draft = shelfDraft(shelf, ctx);
    expect(draft.filter.sort).toBe("manual");
    expect(draft.manualOrder).toEqual(PLACED);
    const limit = (n: number) => (d: ShelfDraft) => ({ ...d, limit: n });
    const twice = saved(saved(shelf, limit(12)), limit(14));
    expect(twice).toEqual({ ...shelf, limit: 14 });
  });

  it("takes a new order by hand, and a new sort, in the filter", () => {
    const moved = saved(shelf, (d) => ({ ...d, manualOrder: [107, 105, 102] }));
    expect(moved).toMatchObject({ manualOrder: [107, 105, 102], manualBaseSort: "recent" });
    expect((moved.source as Doc).filter).toMatchObject({ sort: "manual" });
    expect(saved(moved)).toEqual(moved);
    const sorted = saved(shelf, (d) => ({ ...d, filter: { ...d.filter, sort: "playtime" } }));
    expect(sorted).not.toHaveProperty("sort");
    expect(sorted).not.toHaveProperty("manualOrder");
    expect((sorted.source as Doc).filter).toMatchObject({ sort: "playtime" });
  });

  it("keeps the list when another sort is tried and by hand is chosen again before the save", () => {
    const sorted = (sort: string) => (d: ShelfDraft) => ({ ...d, filter: { ...d.filter, sort } });
    expect(saved(shelf, (d) => sorted("manual")(sorted("recent")(d)))).toEqual(shelf);
  });
});

it("keeps a composite's own order beside its first filter's", () => {
  const source = composite(filterOf("recent", undefined));
  const shelf = shelfOf(source, { sort: "manual", manualOrder: PLACED });
  const moved = saved(shelf, (d) => ({ ...d, manualOrder: [102, 105, 107] }));
  expect(moved).toEqual({ ...shelf, manualOrder: [102, 105, 107] });
});
