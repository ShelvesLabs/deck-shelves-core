// The store requests: the pause, the store search, prices, the catalog and names.
import { describe, expect, it } from "vitest";
import { catalog, catalogOf } from "../../src/online/catalog";
import { nameAsker } from "../../src/online/names";
import { entryOf, hintEntry, prices } from "../../src/online/prices";
import { keptNames, perGame, whole } from "../../src/online/records";
import { decodeSearched, storeSearch } from "../../src/online/search";
import { decodeEntities, storeApi } from "../../src/online/store-api";
import { playModesOf } from "@open-gaming-tools/game-criteria";
import { memoryStorage } from "../support/fakes";
import { fakeStore, SEARCHES, type StoreWorld } from "../support/store";

const HOUR = 3_600_000;

function parts(world: StoreWorld = {}, start = 0) {
  let now = start;
  const network = fakeStore(world);
  const storage = memoryStorage();
  const clock = () => now;
  const api = storeApi(network, clock);
  const book = prices(storage, api, clock, () => "br");
  const names = keptNames(storage);
  const searched = whole(storage, "online-store-v1", decodeSearched);
  const search = storeSearch({
    api,
    record: searched,
    prices: book,
    names,
    now: clock,
    country: () => "br",
  });
  return {
    network,
    storage,
    api,
    prices: book,
    names,
    search,
    catalog: catalog(storage, api, clock),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe("the store pause", () => {
  it("pauses details requests an hour after a refusal and a while after a network failure", async () => {
    const p = parts({ apps: { 10: { final: 999 } } });
    p.network.fail("appdetails", 429);
    expect(await p.api.get("/api/appdetails?appids=10", 5000, true)).toEqual({ failure: "error" });
    expect(p.api.paused()).toBe(true);
    p.advance(HOUR - 1);
    expect(await p.api.get("/api/appdetails?appids=10", 5000, true)).toEqual({ failure: "paused" });
    p.advance(1);
    p.network.fail("appdetails", "offline");
    expect(await p.api.get("/api/appdetails?appids=10", 5000, true)).toEqual({
      failure: "offline",
    });
    p.advance(15 * 60_000 - 1);
    expect(p.api.paused()).toBe(true);
    p.advance(1);
    expect(p.api.paused()).toBe(false);
  });

  it("pauses nothing after a time-out, nor after a search", async () => {
    const p = parts();
    p.network.fail("appdetails", "timed-out");
    expect(await p.api.get("/api/appdetails?appids=10", 5000, true)).toEqual({
      failure: "offline",
    });
    p.network.fail("search", 429);
    await p.api.get("/search/results/?json=1", 6000);
    expect(p.api.paused()).toBe(false);
  });

  it("takes only a 200 with a JSON body as an answer", async () => {
    const p = parts();
    p.network.fail("x", 500);
    expect(await p.api.get("/x", 1000)).toEqual({ failure: "error" });
    expect(await p.api.get("/search/results/?json=1", 1000)).toEqual({ json: { items: [] } });
  });

  it("takes a redirect as no answer, asking nowhere else", async () => {
    const p = parts();
    p.network.fail("appreviews", 302);
    expect(await p.api.get("/appreviews/10?json=1", 6000)).toEqual({ failure: "error" });
    expect(await p.api.get("/appreviews/10?json=1", 6000, true)).toEqual({ failure: "error" });
    expect(p.api.paused()).toBe(false);
    expect(p.network.sent).toEqual([
      "https://store.steampowered.com/appreviews/10?json=1",
      "https://store.steampowered.com/appreviews/10?json=1",
    ]);
  });

  it("decodes the store's entities in one pass", () => {
    expect(decodeEntities("Tom &amp; Jerry&#39;s &#x26;amp; &bogus; &#0;")).toBe(
      "Tom & Jerry's &amp; &bogus; &#0;",
    );
  });
});

describe("the store search", () => {
  const world: StoreWorld = {
    searches: {
      [SEARCHES[0]]: [
        { id: 30, name: "Rock &amp; Roll", final: 499, original: 999 },
        { id: 31, name: "Free Sample" },
      ],
      [SEARCHES[6]]: [{ id: 30 }, { id: 32, name: "Top" }],
    },
  };

  it("asks the seven searches in the store country and keeps ids, names and hints", async () => {
    const p = parts(world);
    p.network.fail("start=100", "failed");
    expect(await p.search.ids()).toEqual({ ids: [30, 31, 32], priced: [30] });
    expect(p.network.sent).toHaveLength(7);
    expect(p.network.sent.every((a) => a.endsWith("&cc=br"))).toBe(true);
    expect(p.names.get(30, 0)).toBe("Rock & Roll");
    expect(p.prices.entry(30)).toMatchObject({ price: 499, originalPrice: 999, discount: 50 });
    expect(p.prices.entry(31)).toBeUndefined();
  });

  it("answers from its record within six hours, and asks once for two askers", async () => {
    const p = parts(world);
    const [a, b] = await Promise.all([p.search.ids(), p.search.ids()]);
    expect(a).toEqual(b);
    expect(p.network.sent).toHaveLength(7);
    p.advance(6 * HOUR - 1);
    await p.search.ids();
    expect(p.network.sent).toHaveLength(7);
    p.advance(1);
    await p.search.ids();
    expect(p.network.sent).toHaveLength(14);
  });

  it("fails without keeping anything when no search finds an id", async () => {
    const p = parts({});
    expect(await p.search.ids()).toEqual({ failure: "error" });
    p.network.fail("search", "offline");
    expect(await p.search.ids()).toEqual({ failure: "offline" });
    expect(p.storage.entries.has("online-store-v1")).toBe(false);
  });

  it("refreshes on a warm search only the hints past half the age", async () => {
    const p = parts(world);
    await p.search.ids();
    p.advance(2 * HOUR);
    expect(await p.search.ids()).toMatchObject({ priced: [] });
    p.advance(1.5 * HOUR);
    expect(await p.search.ids()).toMatchObject({ priced: [30] });
  });

  it("keeps hints without a currency, never over a price a request gave", async () => {
    const p = parts({ ...world, apps: { 30: { final: 450, initial: 999, discount: 55 } } });
    await p.search.ids();
    expect(p.prices.entry(30)).toEqual({
      price: 499,
      originalPrice: 999,
      discount: 50,
      isFree: false,
    });
    p.advance(HOUR);
    await p.prices.load([30]);
    p.advance(4 * HOUR);
    expect(await p.search.ids()).toMatchObject({ priced: [] });
    p.advance(1.5 * HOUR);
    expect(await p.search.ids()).toMatchObject({ priced: [] });
    expect(p.prices.entry(30)).toMatchObject({ price: 450, currency: "USD" });
  });
});

describe("prices", () => {
  it("asks 50 ids a request, at most 800, and stops at the first failure", async () => {
    const p = parts({ apps: Object.fromEntries(range(1, 900).map((id) => [id, { final: id }])) });
    expect(await p.prices.load(range(1, 900))).toHaveLength(800);
    expect(p.network.sent).toHaveLength(16);
    expect(p.network.sent[0]).toContain("filters=price_overview&cc=br");
    const q = parts({ apps: { 1: { final: 1 } } });
    q.network.fail("appids=51", "failed");
    expect(await q.prices.load(range(1, 120))).toHaveLength(50);
    expect(q.network.sent).toHaveLength(2);
  });

  it("reads each answer: no success, free at 0, priced", () => {
    expect(entryOf({ success: false })).toMatchObject({ unpriced: true, isFree: false });
    expect(entryOf({ success: true, data: {} })).toEqual({
      price: 0,
      originalPrice: 0,
      discount: 0,
      currency: "USD",
      isFree: true,
    });
    expect(
      entryOf({
        success: true,
        data: {
          price_overview: { final: 750, initial: 1500, discount_percent: 50, currency: "EUR" },
        },
      }),
    ).toEqual({ price: 750, originalPrice: 1500, discount: 50, currency: "EUR", isFree: false });
  });

  it("reads a hint without a currency, with the share off rounded", () => {
    expect(hintEntry({ id: 1, original: 300, final: 199 })).toEqual({
      price: 199,
      originalPrice: 300,
      discount: 34,
      isFree: false,
    });
    expect(hintEntry({ id: 1, original: 0, final: 0 })).toBeUndefined();
  });

  it("asks again the ids kept as a hint, and keeps whatever the request gives", async () => {
    const p = parts({ apps: { 7: { final: 1200, formatted: "R$ 12,00", currency: "BRL" } } });
    const hints = [
      { id: 7, original: 2000, final: 1000 },
      { id: 9, original: 500, final: 250 },
    ];
    await p.prices.hints(hints, false);
    expect(await p.prices.load([7, 9])).toEqual([7, 9]);
    expect(p.prices.entry(7)).toMatchObject({
      price: 1200,
      currency: "BRL",
      formatted: "R$ 12,00",
    });
    expect(p.prices.entry(9)).toMatchObject({ unpriced: true });
    expect(await p.prices.load([7, 9])).toEqual([]);
  });

  it("keeps entries six hours, dropping those past twice that on a write", async () => {
    const p = parts({ apps: { 1: { final: 1 }, 2: { final: 2 } } });
    await p.prices.load([1]);
    p.advance(6 * HOUR);
    expect(p.prices.entry(1)).toBeUndefined();
    p.advance(6 * HOUR);
    await p.prices.load([2]);
    expect(p.prices.record.get(1, 0, true)).toBeUndefined();
  });
});

describe("the catalog", () => {
  const categories = [
    { id: 2, description: "Single-player" },
    { id: 39, description: "Shared/Split Screen Co-op" },
    { id: 31, description: "VR Support" },
  ];

  it("asks at most 60 ids, one a request, the ones never asked before the old ones", async () => {
    const apps = Object.fromEntries(
      range(1, 70).map((id) => [id, { genres: ["Action"], categories }]),
    );
    const p = parts({ apps });
    await p.catalog.record.put([[70, { genres: [], categories: [], vrSupported: false }]], 0);
    p.network.fail("appids=5&", 500);
    const done = await p.catalog.load(range(1, 70));
    expect(p.network.sent).toHaveLength(60);
    expect(done).not.toContain(5);
    expect(p.network.sent[0]).toContain("filters=genres,categories&l=english");
    expect(p.catalog.entry(1)).toMatchObject({ genres: ["Action"], vrSupported: true });
  });

  it("asks nothing more once the store pause starts", async () => {
    const p = parts({ apps: { 1: { genres: ["Action"] } } });
    p.network.fail("appids=1&", "failed");
    // The four running at once still count; nothing is asked after.
    expect(await p.catalog.load(range(1, 20))).toEqual([2, 3, 4]);
    expect(p.network.sent).toHaveLength(4);
  });

  it("finds VR by the category or its name, and play modes by ids and names", () => {
    const named = catalogOf({ data: { categories: [{ id: 99, description: "VR Only" }] } });
    expect(named.vrSupported).toBe(true);
    const entry = catalogOf({ data: { categories } });
    expect(playModesOf(entry).sort()).toEqual(["any", "coop", "local", "local_coop", "single"]);
  });
});

describe("names", () => {
  it("asks the unnamed ones, one a request, at most 60, an id once at a time", async () => {
    const apps = Object.fromEntries(range(1, 70).map((id) => [id, { name: `Game ${id}` }]));
    const p = parts({ apps });
    const ask = nameAsker(p.api, p.names, () => 0);
    const [first] = await Promise.all([ask(range(1, 70)), ask([1])]);
    expect(first).toHaveLength(60);
    expect(p.network.sent).toHaveLength(60);
    expect(p.network.sent[0]).toContain("filters=basic&l=english");
    expect(p.names.get(60, 0)).toBe("Game 60");
  });
});

describe("the records", () => {
  it("reads entries kept by an earlier start, and ignores what is not one", async () => {
    const storage = memoryStorage({
      "online-x": { 1: { at: 5, data: "a" }, 2: "bad", 3: { at: 1 } },
    });
    const record = perGame(storage, "online-x", HOUR, (raw) =>
      typeof raw === "string" ? raw : undefined,
    );
    await record.ready();
    expect(record.get(1, 10)).toBe("a");
    expect(record.holdsAny()).toBe(true);
    expect(record.get(2, 10) ?? record.get(3, 10)).toBeUndefined();
  });
});
