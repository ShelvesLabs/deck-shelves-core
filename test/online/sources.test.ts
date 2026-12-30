// The wishlist and store sources and the online fields, through an activation.
import type { DataProviderDescriptor, DataQuery, FilterAlias } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { createOnline, OUTSIDE_FIELDS } from "../../src/online/online";
import { hideOf, withoutOwned } from "../../src/online/sources";
import type { LibraryApp } from "../../src/ports";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { speaksOfOutside } from "../../src/shelves/outside";
import { manualEnvironment, memoryStorage, recordingLog } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import { fakeStore, SEARCHES, type StoreWorld } from "../support/store";

const HOUR = 3_600_000;
const ON = { onlineFeaturesEnabled: true };
const APPS: LibraryApp[] = [
  { appId: 1, name: "Owned One", kind: "game", installed: true },
  { appId: 2, name: "Owned Two", kind: "game" },
  { appId: 900, name: "A Shortcut", kind: "shortcut" },
  { appId: 901, name: "Streamed", kind: "shortcut", streamed: true },
];
const WORLD: StoreWorld = {
  wishlist: [40, 1, 41, 900, 901],
  searches: {
    [SEARCHES[0]]: [
      { id: 50, name: "Sale A", final: 500, original: 1000 },
      { id: 1, name: "Owned One", final: 100, original: 200 },
    ],
    [SEARCHES[3]]: [{ id: 51, name: "Free B" }, { id: 50 }],
  },
  apps: {
    40: { name: "Wished", final: 1500, initial: 3000, discount: 50, formatted: "R$ 15,00" },
    41: { name: "Wished Too", final: 4000 },
    1: { final: 100, initial: 200, discount: 50 },
  },
};

function start(doc: Doc = ON, world: StoreWorld = WORLD, withNetwork = true) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const network = fakeStore(world);
  const storage = memoryStorage();
  const log = recordingLog();
  let current = { ...migrate(defaultSettings()), ...doc } as Doc;
  const document = { current: () => current as never, subscribe: () => () => {} };
  const online = createOnline({
    network: withNetwork ? network : undefined,
    storage,
    environment: env,
    document: () => current,
    log,
  });
  const library = fakeLibrary(APPS);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    document,
    storage,
    onlineData: online,
  });
  const resolve = (source: Doc, more: Doc = {}) =>
    settled(env, core.shelves.resolveShelf({ id: "s", title: "S", limit: 20, source, ...more }));
  const set = (next: Doc) => {
    current = { ...current, ...next };
  };
  return { env, network, storage, log, online, core, resolve, set };
}

describe("a draft that asks the store nothing", () => {
  const WISHES = { type: "wishlist" };
  const STORE = { type: "store" };
  const write = (p: ReturnType<typeof start>, key: string, hours: number, data: unknown) =>
    p.storage.entries.set(key, { at: p.env.clock.now() - hours * HOUR, data });
  const keptIn = (p: ReturnType<typeof start>, source: Doc) =>
    settled(
      p.env,
      p.core.shelves.resolveShelf({ id: "d", title: "D", limit: 20, source }, { kept: true }),
    );

  it("reads each record whatever its age, and tells the outdated one", async () => {
    const p = start();
    write(p, "online-wishlist-v1", 72, [41, 1]);
    write(p, "online-store-v1", 7, { ids: [52], hints: [] });
    expect(await keptIn(p, WISHES)).toMatchObject({ ids: [41, 1], partial: true });
    expect(await keptIn(p, STORE)).toMatchObject({ ids: [52], partial: true });
    write(p, "online-store-v1", 1, { ids: [52], hints: [] });
    expect((await keptIn(p, STORE)).partial).toBeUndefined();
    const own = { ...WISHES, excludeOwned: true };
    expect((await keptIn(p, own)).ids).toEqual([41]);
    expect([p.network.sent.length, p.network.wishlistCalls]).toEqual([0, 0]);
    expect((await p.resolve(WISHES)).ids).toEqual([40, 1, 41, 900, 901]);
    expect(p.network.wishlistCalls).toBe(1);
  });

  it("gives no game without a record, and none to tell while the source is off", async () => {
    const p = start();
    expect(await keptIn(p, WISHES)).toMatchObject({ ids: [], state: "empty", partial: true });
    p.set({ onlineWishlistEnabled: false });
    expect((await keptIn(p, WISHES)).partial).toBeUndefined();
    expect(p.network.wishlistCalls).toBe(0);
  });
});

describe("the online sources", () => {
  it("give nothing and send nothing while the switches are off", async () => {
    for (const doc of [{}, { ...ON, offlineModeEnabled: true }]) {
      const p = start(doc);
      expect(await p.resolve({ type: "store" })).toMatchObject({ ids: [], state: "empty" });
      expect(p.network.sent).toEqual([]);
    }
    const p = start({ ...ON, onlineWishlistEnabled: false });
    expect((await p.resolve({ type: "wishlist" })).ids).toEqual([]);
    expect(p.network.wishlistCalls).toBe(0);
    expect((await p.resolve({ type: "store" })).ids).toEqual([50, 1, 51]);
  });

  it("report offline without a network, writing no record", async () => {
    const p = start(ON, WORLD, false);
    expect(await p.resolve({ type: "wishlist" })).toMatchObject({ ids: [], state: "offline" });
    expect(await p.resolve({ type: "store" })).toMatchObject({ ids: [], state: "offline" });
    expect(p.storage.entries.size).toBe(0);
  });

  it("are the core's, registered as sources", () => {
    const p = start();
    expect(p.core.registry.find("source", "wishlist")?.owner).toBe("core");
    expect(p.core.registry.find("source", "store")?.owner).toBe("core");
  });

  it("give the wishlist in its order and the store's ids where they first appear", async () => {
    const p = start();
    expect((await p.resolve({ type: "wishlist" })).ids).toEqual([40, 1, 41, 900, 901]);
    expect((await p.resolve({ type: "store" })).ids).toEqual([50, 1, 51]);
  });

  it("leave the owned games out as the shelf's and the settings' options say", async () => {
    const p = start({ ...ON, onlineHideOwnedGames: true });
    expect((await p.resolve({ type: "wishlist" })).ids).toEqual([40, 41, 900, 901]);
    const own = { type: "wishlist", excludeOwned: true, excludeOwnedNonSteam: true };
    const q = start();
    expect((await q.resolve(own)).ids).toEqual([40, 41, 901]);
    expect((await q.resolve({ ...own, hideOwnedNonSteamCloud: true })).ids).toEqual([40, 41]);
  });

  it("read the cloud option from the shelf, else from the settings", () => {
    const global = {
      onlineHideOwnedGames: true,
      onlineHideOwnedNonSteam: true,
      onlineHideOwnedNonSteamCloud: true,
    };
    expect(hideOf(global)).toEqual({ owned: true, nonSteam: true, streamed: true });
    expect(hideOf(global, { hideOwnedNonSteamCloud: false }).streamed).toBe(false);
    expect(hideOf({}, { excludeOwned: true })).toEqual({
      owned: true,
      nonSteam: false,
      streamed: false,
    });
    expect(
      withoutOwned([1, 2, 3], APPS, { owned: false, nonSteam: false, streamed: false }),
    ).toEqual([1, 2, 3]);
  });

  it("judge an outside game only by the conditions on what the store gives", async () => {
    const p = start();
    const discount = { filter: "discount", options: { minDiscount: 40 } };
    const installed = { filter: "installed" };
    const all = { match: "all", conditions: [installed, discount] };
    expect((await p.resolve({ type: "wishlist", childFilter: all })).ids).toEqual([40, 1]);
    const any = { match: "any", conditions: [installed, discount] };
    expect((await p.resolve({ type: "wishlist", childFilter: any })).ids).toEqual([40, 1]);
    const alone = { match: "any", conditions: [installed] };
    expect((await p.resolve({ type: "wishlist", childFilter: alone })).ids).toEqual([40, 1, 41]);
  });

  it("leave an outside game neutral to a count group, which is no all or any", async () => {
    const p = start();
    const installed = { filter: "installed" };
    const nonSteam = { filter: "nonSteam" };
    const count = { match: "count", atMost: 1, conditions: [installed, nonSteam] };
    expect((await p.resolve({ type: "wishlist", childFilter: count })).ids).toEqual([
      40, 1, 41, 900, 901,
    ]);
    const both = { match: "count", atLeast: 2, conditions: [installed, nonSteam] };
    expect((await p.resolve({ type: "wishlist", childFilter: both })).ids).toEqual([40, 41]);
  });

  it("answer from their record within its age", async () => {
    const p = start();
    await p.resolve({ type: "wishlist" });
    await p.env.advance(23 * HOUR);
    await p.resolve({ type: "wishlist" });
    expect(p.network.wishlistCalls).toBe(1);
    await p.env.advance(2 * HOUR);
    await p.resolve({ type: "wishlist" });
    expect(p.network.wishlistCalls).toBe(2);
  });
});

// A wishlist and a store search with games outside the library: a discount known on some, a genre
// on others, and no price for 51, 900 and 901.
const MIXED: StoreWorld = {
  ...WORLD,
  apps: {
    ...WORLD.apps,
    40: { ...WORLD.apps?.[40], genres: ["Puzzle"] },
    41: { ...WORLD.apps?.[41], genres: ["Action"] },
    50: { final: 500, initial: 1000, discount: 50 },
  },
};

describe("a composite with games outside the library", () => {
  const wishlist = { type: "wishlist" };
  const store = { type: "store" };
  const library = { type: "filter" };
  const composite = (combine: string, sources: Doc[], more: Doc = {}) => ({
    type: "composite",
    combine,
    sources,
    ...more,
  });
  const idsOf = async (source: Doc, more: Doc = {}) =>
    (await start(ON, MIXED).resolve(source, more)).ids;

  it("takes one new game from each source in turn, or each source whole in its order", async () => {
    const both = composite("union", [wishlist, store]);
    expect(await idsOf(both)).toEqual([40, 50, 1, 51, 41, 900, 901]);
    expect(await idsOf(both, { sort: "source_order" })).toEqual([40, 1, 41, 900, 901, 50, 51]);
  });

  it("keeps in an intersection only the games every source gives", async () => {
    expect(await idsOf(composite("intersection", [wishlist, store]))).toEqual([1]);
    expect(await idsOf(composite("intersection", [wishlist, library]))).toEqual([1, 900, 901]);
  });

  const discount = { filter: "discount", options: { minDiscount: 40 } };
  const joined = (condition: Doc, negate = false) =>
    idsOf(composite("union", [wishlist, store], { postFilter: { ...condition, negate } }));

  it("judges the joined games by a discount, leaving out the unpriced ones either way", async () => {
    expect(await joined(discount)).toEqual([40, 50, 1]);
    expect(await joined(discount, true)).toEqual([41]);
  });

  it("weighs the joined games' known data against the threshold", async () => {
    const puzzle = { filter: "genres", options: { genres: ["puzzle"] } };
    const weighted = (threshold: number) => ({
      filter: "weightedFilter",
      options: {
        threshold,
        weights: [2, 1],
        conditions: [discount, puzzle],
      },
    });
    expect(await joined(weighted(2))).toEqual([40, 50, 1]);
    expect(await joined(weighted(2), true)).toEqual([41]);
    expect(await joined(weighted(3))).toEqual([40]);
    expect(await joined(weighted(3), true)).toEqual([50, 1, 51, 41, 900, 901]);
  });

  it("drops every outside game at the composite's own filter on installed", async () => {
    const childFilter = { match: "all", conditions: [{ filter: "installed" }] };
    const source = composite("union", [wishlist, library], { childFilter });
    expect(await idsOf(source)).toEqual([1]);
  });
});

describe("a grouped filter over the wishlist", () => {
  const discount = { filter: "discount", options: { minDiscount: 40 } };
  const puzzle = { filter: "genres", options: { genres: ["puzzle"] } };
  const installed = { filter: "installed" };
  const idsBy = async (filter: string, options: Doc, negate = false) => {
    const childFilter = { match: "all", conditions: [{ filter, options, negate }] };
    return (await start(ON, MIXED).resolve({ type: "wishlist", childFilter })).ids;
  };

  it("judges an outside game when every condition in it reads what the store gives", async () => {
    const conditions = [discount, puzzle];
    const weighted = (threshold: number) => ({ threshold, weights: [2, 1], conditions });
    expect(await idsBy("weightedFilter", weighted(2))).toEqual([40, 1]);
    expect(await idsBy("weightedFilter", weighted(3))).toEqual([40]);
    expect(await idsBy("priorityFilter", { conditions })).toEqual([40, 1]);
    expect(await idsBy("exclusionGroup", { conditions })).toEqual([41, 900, 901]);
  });

  it("judges by the groups within it, as deep as they go", async () => {
    const inner = { filter: "priorityFilter", options: { conditions: [puzzle] } };
    expect(await idsBy("priorityFilter", { conditions: [inner] })).toEqual([40]);
  });

  it("says nothing with a condition on the library's data, or with none", async () => {
    expect(await idsBy("priorityFilter", { conditions: [discount, installed] })).toEqual([
      40, 1, 41,
    ]);
    expect(await idsBy("exclusionGroup", { conditions: [] })).toEqual([40, 1, 41, 900, 901]);
    expect(await idsBy("exclusionGroup", {})).toEqual([40, 1, 41, 900, 901]);
  });

  const club = (alias: FilterAlias): DataProviderDescriptor => ({
    id: "club",
    displayName: "Club",
    fields: [
      {
        id: "club.place",
        scope: "game",
        type: "number",
        displayName: "Place",
        uses: ["filter"],
        dependsOnAccount: false,
      },
    ],
    aliases: [alias],
    resolve: async ({ entities }) => ({
      cells: Object.fromEntries(
        entities.map((id) => [id, { "club.place": { known: true, value: Number(id) } }]),
      ),
      complete: true,
    }),
  });
  const idsWith = async (alias: FilterAlias, options: Doc) => {
    const p = start(ON, MIXED);
    p.core.runtime.global.api.registerDataProvider(club(alias));
    const childFilter = { match: "all", conditions: [{ filter: alias.filterType, options }] };
    return (await p.resolve({ type: "wishlist", childFilter })).ids;
  };

  it("reads a plugin's filter over a list of values by the field it tests", async () => {
    const listed = (field: string): FilterAlias => ({
      filterType: "club.listed",
      condition: {
        match: "any",
        conditions: { option: "values", each: { field, operator: "equals" } },
      },
    });
    expect(await idsWith(listed("club.place"), { values: [1, 2] })).toEqual([40, 1, 41]);
    expect(await idsWith(listed("club.place"), { values: ["2"] })).toEqual([40, 41]);

    const speaks = (field: string) =>
      speaksOfOutside(
        { filter: "club.listed", options: { values: [50] } },
        { filters: { "club.listed": listed(field) }, sorts: {} },
        OUTSIDE_FIELDS,
      );
    expect(speaks("game.discount")).toBe(true);
    expect(speaks("club.place")).toBe(false);
  });

  it("says nothing with a member that is no condition in a plugin's group", async () => {
    const some: FilterAlias = {
      filterType: "club.some",
      condition: { match: "any", conditions: { option: "conditions" } },
    };
    expect(await idsWith(some, { conditions: [discount] })).toEqual([40, 1]);
    for (const stray of ["gold", 7, null])
      expect(await idsWith(some, { conditions: [discount, stray] })).toEqual([40, 1, 41]);
  });
});

describe("the wishlist's failures", () => {
  it("tell the network from any other failure, and an empty answer keeps nothing", async () => {
    for (const [wishlist, state] of [
      ["offline", "offline"],
      ["timed-out", "offline"],
      ["failed", "error"],
    ] as const) {
      const p = start(ON, { ...WORLD, wishlist });
      expect(await p.resolve({ type: "wishlist" })).toMatchObject({ ids: [], state });
    }
    const p = start(ON, { ...WORLD, wishlist: [] });
    expect(await p.resolve({ type: "wishlist" })).toMatchObject({ ids: [], state: "error" });
    expect(p.storage.entries.has("online-wishlist-v1")).toBe(false);
  });

  it("answer with the record of any age, pause and log once a pause", async () => {
    const world: { wishlist: readonly number[] | "failed" } = { wishlist: [7, 8] };
    const p = start(ON, world as StoreWorld);
    await p.resolve({ type: "wishlist" });
    await p.env.advance(25 * HOUR);
    world.wishlist = "failed";
    expect((await p.resolve({ type: "wishlist" })).ids).toEqual([7, 8]);
    await p.env.advance(60_000);
    expect((await p.resolve({ type: "wishlist" })).ids).toEqual([7, 8]);
    expect(p.network.wishlistCalls).toBe(2);
    expect(p.log.entries.filter((e) => e.message.includes("wishlist"))).toHaveLength(1);
    await p.env.advance(10 * 60_000);
    await p.resolve({ type: "wishlist" });
    expect(p.network.wishlistCalls).toBe(3);
  });
});

// The `game` provider's cells for some games and fields, as the broker would ask them.
async function cellsOf(p: ReturnType<typeof start>, entities: string[], fields: string[]) {
  const game = p.core.registry.find<DataProviderDescriptor>("dataProvider", "game")?.descriptor;
  const query: DataQuery = { scope: "game", entities, fields, account: null, revision: 0 };
  return (await game?.resolve(query, new AbortController().signal))?.cells;
}

describe("the online features off", () => {
  const PUZZLE = { genres: ["Puzzle"], categories: [], categoryIds: [], vrSupported: false };
  const genres = (negate: boolean) => ({
    type: "filter",
    filter: { condition: { filter: "genres", options: { genres: ["puzzle"] }, negate } },
  });

  it("send nothing to the store, and read genres from the catalog record alone", async () => {
    for (const doc of [{}, { ...ON, offlineModeEnabled: true }]) {
      const p = start(doc);
      await p.online.catalog.record.put([[2, PUZZLE]], p.env.clock.now());
      expect((await p.resolve(genres(false))).ids).toEqual([2]);
      expect(new Set((await p.resolve(genres(true))).ids)).toEqual(new Set([1, 900, 901]));
      await p.resolve({ type: "store" }, { sort: "discount_high" });
      await p.online.show([40, 41]);
      expect(p.network.sent).toEqual([]);
    }
  });
});

describe("the online fields", () => {
  it("give prices in whole units, asked only for the games an online source gave", async () => {
    const p = start();
    const sorted = await p.resolve({ type: "wishlist" }, { sort: "discount_high" });
    expect(new Set(sorted.ids.slice(0, 2))).toEqual(new Set([1, 40]));
    expect(sorted.ids.indexOf(41)).toBeGreaterThan(1);
    expect(p.network.sent.filter((a) => a.includes("price_overview"))).toHaveLength(1);
    const row = await cellsOf(p, ["40", "2"], ["game.price", "game.discount", "game.pricesKnown"]);
    expect(row?.["40"]?.["game.price"]).toEqual({ known: true, value: 15 });
    expect(row?.["2"]?.["game.price"]).toEqual({ known: false });
    expect(row?.["2"]?.["game.pricesKnown"]).toEqual({ known: true, value: true });
  });

  it("give a free game a price of 0, which a price range up to 0 passes", async () => {
    const p = start(ON, { wishlist: [60, 61], apps: { 60: { free: true }, 61: { final: 999 } } });
    const free = { match: "all", conditions: [{ filter: "priceRange", options: { maxPrice: 0 } }] };
    expect((await p.resolve({ type: "wishlist", childFilter: free })).ids).toEqual([60]);
  });

  it("replace a store game's hint with the price a request gives", async () => {
    const priced = { final: 2500, initial: 5000, discount: 50, formatted: "R$ 25,00" };
    const p = start(ON, { ...WORLD, apps: { ...WORLD.apps, 50: { ...priced, currency: "BRL" } } });
    await p.resolve({ type: "store" });
    expect(p.online.discount(50)?.discount).toBe(50);
    expect(p.online.discount(50)?.formatted).toBeUndefined();
    await p.online.show([50]);
    expect(p.online.discount(50)?.formatted).toBe("R$ 25,00");
  });

  it("give an outside game only what the store gives, its name and that it is outside", async () => {
    const p = start();
    await p.resolve({ type: "store" });
    const fields = ["game.appId", "game.name", "game.inLibrary", "game.installed", "game.price"];
    const cells = await cellsOf(p, ["50", "1"], fields);
    expect(cells?.["50"]).toEqual({
      "game.appId": { known: true, value: 50 },
      "game.name": { known: true, value: "Sale A" },
      "game.inLibrary": { known: true, value: false },
      "game.installed": { known: false },
      "game.price": { known: true, value: 5 },
    });
    expect(cells?.["1"]?.["game.inLibrary"]).toEqual({ known: true, value: true });
  });

  it("ask the catalog for genres, and tell the shelves when records arrive", async () => {
    const p = start(ON, {
      ...WORLD,
      apps: {
        ...WORLD.apps,
        40: { genres: ["Puzzle"], categories: [{ id: 31, description: "VR" }] },
      },
    });
    const told: unknown[] = [];
    p.online.subscribe((change) => told.push(change));
    const genres = {
      match: "all",
      conditions: [{ filter: "genres", options: { genres: ["puzzle"] } }],
    };
    expect((await p.resolve({ type: "wishlist", childFilter: genres })).ids).toEqual([40]);
    expect(told.length).toBeGreaterThan(0);
    const vr = { match: "all", conditions: [{ filter: "vrSupport" }] };
    expect((await p.resolve({ type: "wishlist", childFilter: vr })).ids).toEqual([40]);
  });
});

describe("a refresh of the online records", () => {
  const WISHES = { type: "wishlist" };
  const STORE = { type: "store" };

  it("answers with the games kept while the store does not, and asks again until it does", async () => {
    const world: { -readonly [K in keyof StoreWorld]: StoreWorld[K] } = { ...WORLD };
    const p = start(ON, world);
    const [store, wishes] = [await p.resolve(STORE), await p.resolve(WISHES)];
    expect([store.ids, wishes.ids]).toEqual([
      [50, 1, 51],
      [40, 1, 41, 900, 901],
    ]);
    p.network.fail("/search/", "offline");
    world.wishlist = "offline";
    await p.online.refresh();
    const asked = p.network.sent.length;
    expect(await p.resolve(STORE)).toMatchObject({ ids: store.ids, state: "ready" });
    expect(await p.resolve(WISHES)).toMatchObject({ ids: wishes.ids, state: "ready" });
    expect(p.network.sent.length).toBe(asked + SEARCHES.length);
    expect(p.log.entries.map((e) => [e.message, e.fields])).toContainEqual([
      "the store gave no games",
      { reason: "offline" },
    ]);

    p.network.fail("/search/", undefined);
    world.wishlist = [77];
    world.searches = { [SEARCHES[0]]: [{ id: 60, name: "New", final: 1, original: 2 }] };
    await p.env.advance(HOUR / 2);
    expect((await p.resolve(STORE)).ids).toEqual([60]);
    expect((await p.resolve(WISHES)).ids).toEqual([77]);
    const settledAt = p.network.sent.length;
    await p.resolve(STORE);
    expect(p.network.sent.length).toBe(settledAt);
  });

  it("keeps each price and name until the store gives it anew", async () => {
    const p = start();
    await p.resolve(WISHES);
    await p.online.show([40, 41]);
    expect(p.online.discount(40)).toMatchObject({ formatted: "R$ 15,00" });
    p.network.fail("/api/appdetails", "offline");
    await p.online.refresh();
    await p.online.show([40, 41]);
    expect(p.online.discount(40)).toMatchObject({ formatted: "R$ 15,00" });
    expect(p.online.names.get(40, p.env.clock.now())).toBe("Wished");

    p.network.fail("/api/appdetails", undefined);
    await p.env.advance(HOUR / 2);
    const asked = p.network.sent.length;
    await p.online.show([40, 41]);
    expect(p.network.sent.slice(asked).filter((a) => a.includes("filters=basic"))).toHaveLength(2);
    const again = p.network.sent.length;
    await p.online.show([40, 41]);
    expect(p.network.sent.length).toBe(again);
  });

  it("answers with the store's last games, whatever their age, when it is not reached", async () => {
    const p = start();
    const at = p.env.clock.now() - 9 * HOUR;
    p.storage.entries.set("online-store-v1", { at, data: { ids: [52], hints: [] } });
    p.network.fail("/search/", "offline");
    expect(await p.resolve(STORE)).toMatchObject({ ids: [52], state: "ready" });
    p.network.fail("/search/", undefined);
    expect((await p.resolve(STORE)).ids).toEqual([50, 1, 51]);
  });

  it("gives no game when nothing was kept", async () => {
    const p = start();
    p.network.fail("/search/", "offline");
    await p.online.refresh();
    expect(await p.resolve(STORE)).toMatchObject({ ids: [], state: "offline" });
  });
});
