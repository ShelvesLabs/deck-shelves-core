// The editor's draft of a shelf: how it reads a stored one, changes type and sources, and comes
// back the same through a save and a settings read, against the 3.4.2 editor's cases.
import { describe, expect, it } from "vitest";
import {
  childOf,
  childTypes,
  childValue,
  childValues,
  childType,
  filterTabPlan,
  nextChild,
  orderingChild,
  placedPrefix,
  removalAsks,
  type ShelfDraft,
  shelfDraft,
  sourceTypes,
  withChildValue,
  withSourceType,
  withoutSource,
} from "../../src/editor/shelf-draft";
import { firstSource, savedSource, shelfSort } from "../../src/editor/shelf-save";
import { SMART_RECIPES } from "../../src/editor/choices";
import { blankShelfDraft } from "../../src/editor/templates";
import { parseSettings, SCHEMA_VERSION } from "../../src/settings/model";
import { ctx, draftOf, shelfOf } from "./support";
import type { Doc } from "../../src/settings/values";

const options = { collections: [], tabs: [], externals: [], recipes: SMART_RECIPES, online: false };
const typeChoices = {
  collections: [{ id: "c1", title: "Faves" }],
  tabs: [],
  externals: [],
  recipes: SMART_RECIPES,
  newShelf: "New shelf",
};
const load = (source: unknown) => shelfDraft(shelfOf(source, { sort: "alphabetical" }), ctx);
const save = (draft: ShelfDraft) => savedSource(draft);
// Through the settings model, as the document stores and reads it back.
const read = (source: unknown): Doc => {
  const { document } = parseSettings({
    schemaVersion: SCHEMA_VERSION,
    shelves: [shelfOf(source, { sort: "alphabetical" })],
  });
  return (document.shelves?.[0] as Doc | undefined)?.source as Doc;
};
const reopen = (draft: ShelfDraft) => load(read(save(draft)));
const all = (...conditions: Doc[]) => ({ match: "all", conditions });
const indie = all({ filter: "genres", options: { genres: ["Indie"] } });
const discount = all({ filter: "discount", options: { minDiscount: 30 } });
const couch = {
  match: "any",
  conditions: [{ filter: "categories", options: { categories: ["Shared/Split Screen"] } }],
};
const threeLevels = {
  type: "composite",
  combine: "union",
  sources: [
    { type: "wishlist", childFilter: indie },
    { type: "store", childFilter: discount },
  ],
  postFilter: couch,
};

describe("the sources of a shelf with several", () => {
  it("offer the built-in lists and the recipes as extra sources, each value once", () => {
    const draft = draftOf({ sourceType: "builtin", builtinSourceId: "pinned_games" });
    expect(childTypes(draft, options, -1)).toEqual(expect.arrayContaining(["builtin", "smart"]));
    const used = { ...draft, additionalSources: [{ type: "smart", mode: "recently_played" }] };
    expect(childValues(used, options, "builtin", -1)).not.toContain("pinned_games");
    expect(childValues(used, options, "smart", -1)).not.toContain("recently_played");
    expect(childValues(used, options, "smart", 0)).toContain("recently_played");
  });

  it("offer one wishlist and one Store while online is on, and filters without end", () => {
    const online = { ...options, online: true };
    const draft = draftOf({ sourceType: "wishlist", additionalSources: [{ type: "store" }] });
    const types = childTypes(draft, online, -1);
    expect(types).not.toContain("wishlist");
    expect(types).not.toContain("store");
    expect(types.at(-1)).toBe("filter");
    expect(childTypes(draft, options, -1)).not.toContain("store");
  });

  it("keep the source's own sort when its value changes", () => {
    const row = { type: "builtin", sourceId: "pinned_games", sort: "recent", sortReverse: true };
    expect(withChildValue(row, "builtin", "history_source")).toEqual({
      ...row,
      sourceId: "history_source",
    });
    expect(childValue({ type: "smart", mode: "hidden_gems" }, childType("smart"))).toBe(
      "hidden_gems",
    );
  });

  it("start a new row on the first type and value left", () => {
    const draft = draftOf({ sourceType: "builtin", builtinSourceId: "pinned_games" });
    expect(nextChild(draft, options)).toEqual({ type: "collection", collectionId: "" });
    expect(childOf(draft, options, "builtin")).toEqual({
      type: "builtin",
      sourceId: "dynamic_collections",
    });
    expect(childOf(draft, options, "smart")).toEqual({ type: "smart", mode: "daily_pick" });
  });

  it("load a built-in shelf without a sort as source order, and a composite's first source with its own", () => {
    const builtin = shelfDraft(shelfOf({ type: "builtin", sourceId: "pinned_games" }), ctx);
    expect(builtin.sort).toBe("source_order");
    const composite = shelfDraft(
      shelfOf(
        {
          type: "composite",
          combine: "union",
          sources: [
            { type: "builtin", sourceId: "pinned_games", sort: "recent" },
            { type: "smart", mode: "recently_played" },
          ],
        },
        { sort: "source_order" },
      ),
      ctx,
    );
    expect(composite.primaryOrder).toEqual({ sort: "recent", sortReverse: undefined });
    expect(composite.additionalSources).toEqual([{ type: "smart", mode: "recently_played" }]);
  });

  it("load and keep each source's own game limit", () => {
    const draft = load({
      type: "composite",
      combine: "union",
      sources: [
        { type: "builtin", sourceId: "pinned_games", limit: 5 },
        { type: "smart", mode: "recently_played", sort: "recent", limit: 3 },
      ],
    });
    expect(draft.primaryOrder).toEqual({ limit: 5 });
    expect(draft.additionalSources).toEqual([
      { type: "smart", mode: "recently_played", sort: "recent", limit: 3 },
    ]);
  });

  it("keep the plugins' source type on offer for a shelf saved on one while the plugin is away", () => {
    expect(sourceTypes(false, false, "external")).toContain("external");
    expect(sourceTypes(false, false, "builtin")).not.toContain("external");
    expect(sourceTypes(true, false, "builtin")).toContain("external");
    expect(sourceTypes(false, true)).toEqual([
      "collection",
      "tab",
      "filter",
      "builtin",
      "smart",
      "wishlist",
      "store",
    ]);
  });

  it("show a row's source alone only while it is sorted by hand, -1 the first", () => {
    const composite = {
      type: "composite",
      combine: "union",
      sources: [
        { type: "tab", tab: "installed", sort: "manual" },
        { type: "collection", collectionId: "c", sort: "recent" },
      ],
    };
    expect(orderingChild(composite, -1)).toBe(composite.sources[0]);
    expect(orderingChild(composite, 0)).toBeUndefined();
    expect(orderingChild(composite, null)).toBeUndefined();
    expect(orderingChild({ type: "tab", tab: "installed", sort: "manual" }, -1)).toBeUndefined();
  });

  it("keep only the run up to the last moved game", () => {
    const base = [10, 20, 30, 40, 50];
    expect(placedPrefix(base, base)).toEqual([]);
    expect(placedPrefix([40, 10, 20, 30, 50], base)).toEqual([40, 10, 20, 30]);
    expect(placedPrefix([10, 20, 30, 50, 40], base)).toEqual([10, 20, 30, 50, 40]);
  });
});

describe("a recipe as a shelf's own source", () => {
  it("loads in its own order when no sort was saved", () => {
    const draft = shelfDraft(shelfOf({ type: "smart", mode: "hidden_gems" }), ctx);
    expect([draft.sourceType, draft.smartMode, draft.sort]).toEqual([
      "smart",
      "hidden_gems",
      "source_order",
    ]);
    const sorted = shelfDraft(
      shelfOf({ type: "smart", mode: "acme.picks" }, { sort: "recent" }),
      ctx,
    );
    expect([sorted.smartMode, sorted.sort]).toEqual(["acme.picks", "recent"]);
  });

  it("loads as the first of several sources with its own limit, and saves it back", () => {
    const source = {
      type: "composite",
      combine: "union",
      sources: [
        { type: "smart", mode: "acme.picks", limit: 2 },
        { type: "collection", collectionId: "c1" },
      ],
    };
    const draft = shelfDraft(shelfOf(source), ctx);
    expect([draft.sourceType, draft.smartMode, draft.primaryOrder]).toEqual([
      "smart",
      "acme.picks",
      { limit: 2 },
    ]);
    expect(save(draft)).toEqual(source);
  });

  it("starts on the first recipe in its own order on a new shelf, and keeps a sort placed by hand", () => {
    const created = shelfDraft(
      blankShelfDraft("New shelf", () => 0.5),
      { ...ctx, mode: "create" },
    );
    expect(created.tab).toBe("");
    expect(
      shelfDraft({ source: { type: "tab", tab: "favorites" } }, { ...ctx, mode: "create" }).tab,
    ).toBe("favorites");
    const smart = withSourceType(created, "smart", typeChoices);
    expect([smart.sourceType, smart.smartMode, smart.sort]).toEqual([
      "smart",
      SMART_RECIPES[0],
      "source_order",
    ]);
    expect(save(smart)).toEqual({ type: "smart", mode: SMART_RECIPES[0] });
    expect(shelfSort(smart)).toBe("source_order");
    expect(shelfSort({ ...smart, sort: "alphabetical" })).toBe("alphabetical");
    expect(withSourceType({ ...created, sort: "manual" }, "smart", typeChoices).sort).toBe(
      "manual",
    );
    const back = withSourceType(smart, "collection", typeChoices);
    expect([back.title, save(back)]).toEqual(["Faves", { type: "collection", collectionId: "c1" }]);
  });

  it("is not offered again as an extra source of the same shelf", () => {
    const draft = draftOf({ sourceType: "smart", smartMode: "daily_pick" });
    expect(childValues(draft, options, "smart", -1)).not.toContain("daily_pick");
  });
});

describe("the filter on a composite's joined result", () => {
  it("loads into its own tree, apart from the first source's filter", () => {
    const draft = load(threeLevels);
    expect(draft.postFilter).toEqual(couch);
    expect(draft.childFilter).toEqual(indie);
    expect(draft.additionalSources[0]?.childFilter).toEqual(discount);
    expect(load({ type: "store", childFilter: discount }).postFilter).toBeUndefined();
  });

  it("never takes the earlier shared filter, nor copies it onto the sources", () => {
    const draft = load({
      type: "composite",
      combine: "union",
      sources: [{ type: "wishlist" }, { type: "store" }],
      childFilter: discount,
    });
    expect([draft.postFilter, draft.childFilter]).toEqual([undefined, undefined]);
    expect(draft.additionalSources).toEqual([{ type: "store" }]);
  });

  it("is written only on several sources with conditions, and the three levels survive a reopen", () => {
    const draft = load(threeLevels);
    expect(save(draft).postFilter).toEqual(couch);
    expect("postFilter" in save({ ...draft, postFilter: undefined })).toBe(false);
    const single = { ...draft, additionalSources: [] };
    expect(save(single)).toEqual({ type: "wishlist", childFilter: indie });
    for (const edit of [
      { title: "Couch" },
      { sort: "discount_high" },
      { limit: 3 },
      { compositeCombine: "intersection" as const },
    ]) {
      const again = reopen({ ...draft, ...edit });
      expect([
        again.childFilter,
        again.additionalSources[0]?.childFilter,
        again.postFilter,
      ]).toEqual([indie, discount, couch]);
    }
  });

  it("leaves the other two levels when one is cleared", () => {
    const draft = load(threeLevels);
    const noFirst = reopen({ ...draft, childFilter: undefined });
    expect([noFirst.childFilter, noFirst.postFilter]).toEqual([undefined, couch]);
    const noSecond = reopen({ ...draft, additionalSources: [{ type: "store" }] });
    expect([noSecond.childFilter, noSecond.additionalSources[0]?.childFilter]).toEqual([
      indie,
      undefined,
    ]);
    const noJoined = reopen({ ...draft, postFilter: undefined });
    expect([noJoined.childFilter, noJoined.postFilter]).toEqual([indie, undefined]);
  });

  it("saves an earlier shared filter back unchanged", () => {
    const shared = (sources: unknown[], childFilter: unknown) => ({
      type: "composite",
      combine: "union",
      sources,
      childFilter,
    });
    const cases = [
      shared([{ type: "wishlist" }, { type: "store" }], discount),
      shared([{ type: "wishlist", childFilter: indie }, { type: "store" }], discount),
      shared([{ type: "wishlist" }, { type: "store" }], {
        match: "any",
        conditions: [...discount.conditions, ...indie.conditions],
      }),
    ];
    for (const source of cases) {
      expect(save(load(source))).toEqual(source);
      expect(save(load(read(source)))).toEqual(read(source));
    }
    expect(save({ ...load(cases[1]), title: "Other", limit: 4 })).toEqual(cases[1]);
    const plain = {
      type: "composite",
      combine: "intersection",
      sources: [{ type: "wishlist" }, { type: "store" }],
    };
    expect(save(load(plain))).toEqual(plain);
  });

  it("asks before the last extra source goes with the joined filter, then joins the shared one to a wishlist's", () => {
    const draft = load({ ...threeLevels, childFilter: discount });
    expect(removalAsks(draft)).toBe(true);
    expect(removalAsks({ ...draft, postFilter: undefined })).toBe(false);
    const one = withoutSource(draft, 0);
    expect([one.additionalSources, one.postFilter, one.sharedChildFilter]).toEqual([
      [],
      undefined,
      undefined,
    ]);
    expect(one.childFilter).toEqual(all(...indie.conditions, ...discount.conditions));
    const two = withoutSource(
      { ...draft, additionalSources: [{ type: "store" }, { type: "tab", tab: "all" }] },
      0,
    );
    expect(two.postFilter).toEqual(couch);
  });

  it("joins a shared count group to a wishlist's as one condition", () => {
    const count = {
      match: "count",
      atMost: 1,
      conditions: [...indie.conditions, ...couch.conditions],
    };
    const draft = load({ ...threeLevels, childFilter: count });
    expect(withoutSource(draft, 0).childFilter).toEqual(all(...indie.conditions, count));
  });
});

describe("where the filter areas go", () => {
  it("label the child filters tab by what it holds", () => {
    expect(filterTabPlan(draftOf({ sourceType: "collection" }))).toMatchObject({
      showTab: true,
      label: "edit_tab_additional_filters",
      showJoined: false,
    });
    expect(filterTabPlan(draftOf({ sourceType: "store" })).label).toBe("edit_tab_online_filters");
    expect(
      filterTabPlan(
        draftOf({ sourceType: "collection", additionalSources: [{ type: "tab", tab: "all" }] }),
      ),
    ).toMatchObject({ label: "edit_tab_filters", showJoined: true });
  });

  it("give every source but a filter one child filters of their own, kept on save and reopen", () => {
    const installed = { match: "all" as const, conditions: [{ filter: "installed" }] };
    for (const source of [
      { type: "external", sourceId: "acme.played" },
      { type: "builtin", sourceId: "pinned_games" },
      { type: "smart", mode: "daily_pick" },
    ]) {
      const draft = load({ ...source, childFilter: installed });
      expect(filterTabPlan(draft)).toMatchObject({ showTab: true, firstLocal: true });
      expect(draft.childFilter).toEqual(installed);
      expect(firstSource(draft)).toEqual({ ...source, childFilter: installed });
    }
    expect(filterTabPlan(draftOf({ sourceType: "smart" })).showTab).toBe(true);
    expect(filterTabPlan(draftOf({ sourceType: "filter" })).showTab).toBe(false);
  });

  it("put the joined area in the Filters tab of a filter source with only local ones", () => {
    const plan = filterTabPlan(draftOf({ additionalSources: [{ type: "tab", tab: "all" }] }));
    expect([plan.joinedInFilters, plan.showTab]).toEqual([true, false]);
    expect(filterTabPlan(draftOf()).joinedInFilters).toBe(false);
    const online = filterTabPlan(draftOf({ additionalSources: [{ type: "wishlist" }] }));
    expect([online.joinedInFilters, online.label, online.onlineRows]).toEqual([
      false,
      "edit_tab_online_filters",
      [0],
    ]);
  });
});

describe("the look a draft reads", () => {
  it("keeps a negative logo offset and clamps one below -50", () => {
    expect(
      shelfDraft(shelfOf({ type: "tab", tab: "all" }, { logoTopOffset: -30 }), ctx).logoTopOffset,
    ).toBe(-30);
    expect(
      shelfDraft(shelfOf({ type: "tab", tab: "all" }, { logoTopOffset: -80 }), ctx).logoTopOffset,
    ).toBe(-50);
  });

  it("reads its own discount mode, the percentage when unset", () => {
    expect(shelfDraft(shelfOf({ type: "tab", tab: "all" }), ctx).discountBadgeMode).toBe("percent");
    expect(
      shelfDraft(shelfOf({ type: "tab", tab: "all" }, { discountBadgeMode: "both" }), ctx)
        .discountBadgeMode,
    ).toBe("both");
  });

  it("writes a filter source back with its sort", () => {
    const draft = load({ type: "filter", filter: { sort: "recent", condition: indie } });
    expect(firstSource(draft)).toEqual({
      type: "filter",
      filter: { sort: "recent", condition: indie },
    });
  });
});
