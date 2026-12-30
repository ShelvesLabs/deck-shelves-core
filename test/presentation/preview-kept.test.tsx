// @vitest-environment jsdom
// The editor's preview of an online draft: the games its records hold, and the store asked only at
// the preview's Refresh.
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { type Edited, editShelf, text } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { SEARCHES } from "../support/store";

const WORLD = {
  wishlist: [40, 101, 41],
  searches: { [SEARCHES[0]]: [{ id: 50, name: "Sale A", final: 1500, original: 3000 }] },
  apps: { 40: { name: "Wished", final: 1500, initial: 3000, discount: 50 } },
};

const edit = (
  source: Doc,
  records: Edited["records"],
  fields: Doc = {},
  doc: Doc = {},
  world: Edited["world"] = WORLD,
) =>
  editShelf(
    { id: "o", title: "O", enabled: false, limit: 20, source, ...fields },
    {
      library: fakeLibrary(games(3)),
      world,
      records,
      fields: { advancedModeEnabled: true, ...doc },
    },
  );

const searches = (sent: readonly string[]) => sent.filter((a) => a.includes("/search/")).length;

describe("the preview of an online draft", () => {
  it("draws the outdated record's games and asks only at its Refresh, once", async () => {
    const p = await edit({ type: "wishlist" }, { "online-wishlist-v1": [72, [41, 101]] });
    expect(p.cards()).toEqual([41, 101]);
    await p.type("Renamed");
    await p.resolve();
    expect(p.cards()).toEqual([41, 101]);
    expect(p.asked()).toBe(0);
    await p.refresh();
    expect(p.cards()).toEqual([40, 101, 41]);
    expect(p.network.wishlistCalls).toBe(1);
    expect(p.network.sent.length).toBeGreaterThan(0);
    const asked = p.asked();
    await p.type("Again");
    await p.resolve();
    expect(p.asked()).toBe(asked);
    await p.close();
  });

  it("asks nothing for what a filter or a sort reads, and dates no old price anew", async () => {
    const conditions = [
      { filter: "discount", options: { minDiscount: 10 } },
      { filter: "genre", options: { genres: ["RPG"] } },
    ];
    const p = await edit(
      { type: "store", childFilter: { match: "all", conditions } },
      { "online-store-v1": [7, { ids: [50], hints: [{ id: 50, original: 2, final: 1 }] }] },
      { sort: "metacritic" },
      { advancedModeEnabled: true, onlineMetadataEnabled: true },
    );
    expect(p.asked()).toBe(0);
    expect(p.start.features?.online.prices.entry(50)).toBeUndefined();
    await p.close();
  });

  it("keeps the Refresh card and the note without a record, then draws the games", async () => {
    const p = await edit({ type: "store" }, {});
    expect(p.cards()).toEqual([]);
    expect(p.asked()).toBe(0);
    expect(p.dialog().textContent).toContain(text("preview_missing_data"));
    await p.refresh();
    expect(p.cards()).toEqual([50]);
    expect(searches(p.network.sent)).toBe(7);
    expect(p.dialog().textContent).not.toContain(text("preview_missing_data"));
    await p.close();
  });

  it.each([
    ["wishlist", "offline"],
    ["wishlist", "failed"],
    ["store", "offline"],
    ["store", 500],
  ] as const)(
    "says the data is missing, not that nothing matches, when a Refresh of the %s gets no answer (%s)",
    async (type, outcome) => {
      const world = { ...WORLD, wishlist: typeof outcome === "string" ? outcome : [] };
      const p = await edit({ type }, {}, {}, {}, world);
      p.network.fail("/search/", outcome);
      await p.refresh();
      expect(p.count()).toBe(text("preview_count_loaded", { count: 0 }));
      expect(p.places()).toEqual(["o__refresh"]);
      expect(p.dialog().textContent).toContain(text("preview_missing_data"));
      await p.close();
    },
  );

  it.each([
    ["wishlist", [41]],
    ["store", [50]],
  ] as const)(
    "keeps the games of the %s when a Refresh gets no answer, told as loaded",
    async (type, kept) => {
      const records = {
        "online-wishlist-v1": [2, [41]],
        "online-store-v1": [2, { ids: [50], hints: [] }],
      } as const;
      const p = await edit({ type }, records, {}, {}, { ...WORLD, wishlist: "offline" });
      expect(p.count()).toBe(text("preview_count", { count: 1 }));
      p.network.fail("/search/", "offline");
      await p.refresh();
      expect(p.asked()).toBeGreaterThan(0);
      expect(p.cards()).toEqual(kept);
      expect(p.count()).toBe(text("preview_count_loaded", { count: 1 }));
      await p.close();
    },
  );

  it("still says nothing matches when the store answered", async () => {
    const childFilter = {
      match: "all",
      conditions: [{ filter: "discount", options: { minDiscount: 90 } }],
    };
    const p = await edit({ type: "store", childFilter }, {});
    await p.refresh();
    expect(p.count()).toContain(text("preview_empty"));
    await p.close();
  });

  it("orders one source of a composite by hand without asking", async () => {
    const source = {
      type: "composite",
      combine: "union",
      sources: [
        { type: "tab", tab: "all" },
        { type: "wishlist", sort: "manual" },
      ],
    };
    const p = await edit(source, { "online-wishlist-v1": [72, [41]] });
    await p.click(p.button(text("composite_source_order_games"), p.dialog()));
    await p.resolve();
    expect(p.cards()).toEqual([41]);
    expect(p.asked()).toBe(0);
    await p.close();
  });
});
