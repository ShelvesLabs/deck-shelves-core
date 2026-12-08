// What a shelf editor's save writes, against the cases the 3.4.2 editor's save covered.
import { describe, expect, it } from "vitest";
import { isManualDraft, primarySortKey, shelfDraft, shownHold } from "../../src/editor/shelf-draft";
import {
  baseOrderFields,
  cleanDecoration,
  discountFields,
  dropEmptyChildFilter,
  firstSource,
  patchSourceOrder,
  savedSource,
  shelfPatch,
  shelfSort,
  withSourceOrder,
} from "../../src/editor/shelf-save";
import { ctx, draftOf, shelfOf } from "./support";

const discount = {
  match: "all",
  conditions: [{ filter: "discount", options: { minDiscount: 50 } }],
} as const;

describe("the first source a save writes", () => {
  it("keeps manual in a filter's own sort, so the Home knows the order is by hand", () => {
    const out = firstSource(draftOf({ filter: { sort: "manual", sortReverse: false } }));
    expect(out).toEqual({ type: "filter", filter: { sort: "manual" } });
  });

  it("writes a manual sort heading a chain as plain manual, and keeps a chain without it", () => {
    expect(firstSource(draftOf({ filter: { sort: ["manual", "recent"] } })).filter).toEqual({
      sort: "manual",
    });
    expect(
      firstSource(
        draftOf({ filter: { sort: ["recent", "alphabetical"], sortReverse: [false, false] } }),
      ).filter,
    ).toEqual({ sort: ["recent", "alphabetical"] });
  });

  it("carries a collection's id, and a filter's condition only when it has one", () => {
    expect(firstSource(draftOf({ sourceType: "collection", collectionId: "favorites" }))).toEqual({
      type: "collection",
      collectionId: "favorites",
    });
    const condition = { match: "all", conditions: [{ filter: "installed" }] } as const;
    expect(firstSource(draftOf({ condition })).filter).toEqual({ sort: "alphabetical", condition });
    expect(firstSource(draftOf({ condition: { match: "all", conditions: [] } })).filter).toEqual({
      sort: "alphabetical",
    });
  });

  it("carries the owned games rows of the wishlist only while the first is on", () => {
    const on = draftOf({ sourceType: "wishlist", excludeOwned: true, excludeOwnedNonSteam: true });
    expect(firstSource(on)).toEqual({
      type: "wishlist",
      excludeOwned: true,
      excludeOwnedNonSteam: true,
    });
    const off = draftOf({
      sourceType: "wishlist",
      excludeOwned: false,
      excludeOwnedNonSteam: true,
    });
    expect(firstSource(off)).toEqual({ type: "wishlist" });
  });
});

describe("the composite a save writes", () => {
  it("writes the first source alone when there is no other", () => {
    const draft = draftOf({ sourceType: "tab", tab: "installed" });
    expect(savedSource(draft)).toEqual({ type: "tab", tab: "installed" });
  });

  it("joins every source with the chosen way, a filter first like any other", () => {
    const out = savedSource(
      draftOf({
        sourceType: "collection",
        collectionId: "fav",
        compositeCombine: "intersection",
        additionalSources: [{ type: "wishlist" }, { type: "store" }],
      }),
    );
    expect(out).toEqual({
      type: "composite",
      combine: "intersection",
      sources: [
        { type: "collection", collectionId: "fav" },
        { type: "wishlist" },
        { type: "store" },
      ],
    });
    const filter = savedSource(draftOf({ additionalSources: [{ type: "wishlist" }] })) as {
      sources: unknown[];
    };
    expect(filter.sources).toEqual([
      { type: "filter", filter: { sort: "alphabetical" } },
      { type: "wishlist" },
    ]);
  });

  it("saves the first source with its own sort and limit, without empty fields", () => {
    const draft = draftOf({
      sourceType: "builtin",
      builtinSourceId: "pinned_games",
      additionalSources: [
        withSourceOrder({ type: "tab", tab: "installed", limit: 8 }, { limit: undefined }),
      ],
      primaryOrder: { sort: "recent", sortReverse: false, limit: 5 },
    });
    expect((savedSource(draft) as { sources: unknown[] }).sources).toEqual([
      { type: "builtin", sourceId: "pinned_games", sort: "recent", limit: 5 },
      { type: "tab", tab: "installed" },
    ]);
  });

  it("keeps a sort chosen with its direction right after it, and the limit, on a source", () => {
    let source = patchSourceOrder(
      { type: "tab", tab: "installed", sort: "recent", sortReverse: true, limit: 4 },
      { sort: undefined },
    );
    source = patchSourceOrder(source, { sortReverse: false });
    expect(source).toEqual({ type: "tab", tab: "installed", limit: 4 });
    source = patchSourceOrder(patchSourceOrder(source, { sort: "random" }), { sortReverse: false });
    expect(source).toEqual({ type: "tab", tab: "installed", sort: "random", limit: 4 });
  });

  it("keeps the games placed on a source across other changes, and saves them only under manual", () => {
    let source = patchSourceOrder(
      { type: "collection", collectionId: "c", sort: "manual" },
      { manualOrder: [7, 3] },
    );
    source = patchSourceOrder(source, { limit: 2 });
    expect(source).toEqual({
      type: "collection",
      collectionId: "c",
      sort: "manual",
      limit: 2,
      manualOrder: [7, 3],
    });
    const builtin = { sourceType: "builtin" as const, builtinSourceId: "pinned_games" };
    const manual = savedSource(draftOf({ ...builtin, additionalSources: [source] })) as {
      sources: { manualOrder?: number[] }[];
    };
    expect(manual.sources[1]?.manualOrder).toEqual([7, 3]);
    source = patchSourceOrder(source, { sort: "recent" });
    expect(source.manualOrder).toEqual([7, 3]);
    const sorted = savedSource(draftOf({ ...builtin, additionalSources: [source] })) as {
      sources: unknown[];
    };
    expect(sorted.sources[1]).toEqual({
      type: "collection",
      collectionId: "c",
      sort: "recent",
      limit: 2,
    });
  });

  it("saves the games placed on the first source, and none once they are all back in place", () => {
    const base = {
      sourceType: "builtin" as const,
      builtinSourceId: "pinned_games",
      additionalSources: [{ type: "tab", tab: "installed" }],
    };
    const placed = savedSource(
      draftOf({ ...base, primaryOrder: { sort: "manual", manualOrder: [4, 1] } }),
    ) as { sources: unknown[] };
    expect(placed.sources[0]).toEqual({
      type: "builtin",
      sourceId: "pinned_games",
      sort: "manual",
      manualOrder: [4, 1],
    });
    const back = savedSource(
      draftOf({ ...base, primaryOrder: { sort: "manual", manualOrder: [] } }),
    ) as { sources: unknown[] };
    expect(back.sources[0]).toEqual({ type: "builtin", sourceId: "pinned_games", sort: "manual" });
  });

  it("leaves out a child filter without conditions and keeps one with", () => {
    expect(
      dropEmptyChildFilter({ type: "wishlist", childFilter: { match: "all", conditions: [] } }),
    ).toEqual({
      type: "wishlist",
    });
    const kept = { type: "wishlist", childFilter: discount };
    expect(dropEmptyChildFilter(kept)).toBe(kept);
  });
});

describe("the sort a save writes", () => {
  it("writes none for a lone filter source, whose sort is its own", () => {
    expect(shelfSort(draftOf())).toBeUndefined();
  });

  it("writes none at the alphabetical default, and the key chosen otherwise", () => {
    expect(shelfSort(draftOf({ sourceType: "collection", sort: "alphabetical" }))).toBeUndefined();
    expect(shelfSort(draftOf({ sourceType: "collection", sort: "recent" }))).toBe("recent");
    expect(
      shelfSort(draftOf({ sourceType: "collection", sort: ["recent", "alphabetical"] })),
    ).toEqual(["recent", "alphabetical"]);
  });

  it("keeps alphabetical where the source has an order of its own", () => {
    expect(shelfSort(draftOf({ sourceType: "builtin", sort: "alphabetical" }))).toBe(
      "alphabetical",
    );
    expect(
      shelfSort(
        draftOf({
          sourceType: "collection",
          sort: "alphabetical",
          additionalSources: [{ type: "wishlist" }],
        }),
      ),
    ).toBe("alphabetical");
    expect(shelfSort(draftOf({ sourceType: "builtin", sort: "source_order" }))).toBe(
      "source_order",
    );
  });

  it("writes a manual key heading a chain as plain manual", () => {
    expect(shelfSort(draftOf({ sourceType: "tab", sort: ["manual", "recent"] }))).toBe("manual");
  });

  it("knows a manual sort by the first key of either sort", () => {
    expect(primarySortKey(["manual", "recent"])).toBe("manual");
    expect(primarySortKey([])).toBeUndefined();
    expect(primarySortKey(42)).toBeUndefined();
    expect(isManualDraft(draftOf({ filter: { sort: ["manual", "recent"] } }))).toBe(true);
    expect(isManualDraft(draftOf({ sourceType: "tab", sort: ["manual", "playtime"] }))).toBe(true);
    expect(isManualDraft(draftOf({ filter: { sort: ["recent", "manual"] } }))).toBe(false);
  });

  it("writes the base order of a manual sort only when it is not the default", () => {
    expect(baseOrderFields(draftOf({ manualBaseSort: "recent" }), false)).toEqual({
      baseSort: undefined,
      baseReverse: undefined,
    });
    expect(
      baseOrderFields(draftOf({ manualBaseSort: "alphabetical" }), true).baseSort,
    ).toBeUndefined();
    expect(
      baseOrderFields(
        draftOf({
          manualBaseSort: ["recent", "alphabetical"],
          manualBaseSortReverse: [true, false],
        }),
        true,
      ),
    ).toEqual({ baseSort: ["recent", "alphabetical"], baseReverse: [true, false] });
    expect(
      baseOrderFields(draftOf({ manualBaseSort: ["recent"], manualBaseSortReverse: [false] }), true)
        .baseReverse,
    ).toBeUndefined();
  });
});

describe("the other fields a save writes", () => {
  it("leaves the default percentage and an unset selected-card mode out", () => {
    expect(discountFields({ discountBadgeMode: "percent", discountBadgeFocusMode: null })).toEqual({
      discountBadgeMode: undefined,
      discountBadgeFocusMode: undefined,
    });
    expect(
      discountFields({ discountBadgeMode: "percent_price", discountBadgeFocusMode: "both" }),
    ).toEqual({
      discountBadgeMode: "percent_price",
      discountBadgeFocusMode: "both",
    });
  });

  it("cleans the decoration cards", () => {
    expect(cleanDecoration({ position: 0, size: "normal", text: "", image: "" })).toMatchObject({
      text: undefined,
      image: undefined,
    });
    expect(
      cleanDecoration({ position: 0, size: "normal", image: "a.png", shadowMode: "always" })
        .shadowMode,
    ).toBeUndefined();
    const link = { type: "url" as const, value: "example.com" };
    expect(
      cleanDecoration({ position: 0, size: "normal", text: "hi", link, shadowMode: "never" })
        .shadowMode,
    ).toBeUndefined();
    expect(cleanDecoration({ position: 0, size: "normal", text: "go", link }).link).toEqual(link);
    expect(
      cleanDecoration({
        position: 0,
        size: "normal",
        text: "go",
        link: { type: "url", value: "not a url at all <>" },
      }).link,
    ).toBeUndefined();
  });

  it("keeps the picked games only while their picker is open, and the placed ones under manual", () => {
    const draft = draftOf({
      highlightedAppIds: [1],
      hiddenAppIds: [2],
      manualOrder: [3],
      sourceType: "tab",
      sort: "manual",
    });
    const closed = shelfPatch(draft, {
      highlightPickerOpen: false,
      hiddenPickerOpen: false,
      newShelf: "New shelf",
    });
    expect([closed.highlightedAppIds, closed.hiddenAppIds, closed.manualOrder]).toEqual([
      undefined,
      undefined,
      [3],
    ]);
    const open = shelfPatch(
      { ...draft, sort: "recent" },
      { highlightPickerOpen: true, hiddenPickerOpen: true, newShelf: "New shelf" },
    );
    expect([open.highlightedAppIds, open.hiddenAppIds, open.manualOrder]).toEqual([
      [1],
      [2],
      undefined,
    ]);
  });

  it("names an untitled shelf New shelf, and drops the defaults it can", () => {
    const patch = shelfPatch(draftOf({ title: "  " }), {
      highlightPickerOpen: false,
      hiddenPickerOpen: false,
      newShelf: "New shelf",
    });
    expect(patch.title).toBe("New shelf");
    expect([
      patch.descriptionScale,
      patch.fullPageShelf,
      patch.gameInfoAbove,
      patch.autoPin,
    ]).toEqual([undefined, undefined, undefined, undefined]);
    expect(patch.source).toEqual({ type: "filter", filter: { sort: "alphabetical" } });
  });
});

describe("the random hold", () => {
  const saveCtx = { highlightPickerOpen: false, hiddenPickerOpen: false, newShelf: "New shelf" };
  const tab = { type: "tab", tab: "all" };

  it("reads unset as 24 hours, and a time between two as the next one up", () => {
    expect(shownHold(undefined)).toBe(24);
    expect(shownHold(0)).toBe(0);
    expect(shownHold(3)).toBe(6);
    expect(shownHold(48)).toBe(72);
    expect(shownHold(500)).toBe(168);
    expect(
      shelfDraft(shelfOf(tab, { sort: "random", randomHoldHours: 6 }), ctx).randomHoldHours,
    ).toBe(6);
  });

  it("is saved under a random order unless it is 24 hours, and never under another", () => {
    const random = draftOf({ sourceType: "tab", sort: "random", randomHoldHours: 6 });
    expect(shelfPatch(random, saveCtx).randomHoldHours).toBe(6);
    expect(shelfPatch({ ...random, randomHoldHours: 24 }, saveCtx).randomHoldHours).toBeUndefined();
    expect(shelfPatch({ ...random, sort: "recent" }, saveCtx).randomHoldHours).toBeUndefined();
    const filter = draftOf({ filter: { sort: "random" }, randomHoldHours: 0 });
    expect(shelfPatch(filter, saveCtx).randomHoldHours).toBe(0);
  });
});
