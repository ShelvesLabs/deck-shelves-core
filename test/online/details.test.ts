// The store details of library games: the requests and what they keep, the sorts' values and the
// availability they fill, the short description and the screenshots.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { describer } from "../../src/online/describe";
import { detailsKey, platformOf, storeDetails } from "../../src/online/details";
import { createOnline } from "../../src/online/online";
import { storeScreenshots } from "../../src/online/screenshots";
import { storeApi } from "../../src/online/store-api";
import type { LibraryApp } from "../../src/ports";
import { type InterfaceLevel, LEVELS, levelFields } from "../../src/settings/level";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import { type FakeStore, fakeStore, type StoreApp, type StoreWorld } from "../support/store";

const DAY = 86_400_000;
const ON = { onlineFeaturesEnabled: true };
const SCORES = { ...ON, onlineMetadataEnabled: true };

function parts(world: StoreWorld = {}) {
  let now = 0;
  const network = fakeStore(world);
  const storage = memoryStorage();
  const clock = () => now;
  const details = storeDetails(storage, storeApi(network, clock), clock);
  return {
    network,
    storage,
    details,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

// The store's port, counting the most requests it had in flight at once.
function inFlight(network: FakeStore) {
  let running = 0;
  let most = 0;
  const request: FakeStore["request"] = async (asked) => {
    running += 1;
    most = Math.max(most, running);
    try {
      return await network.request(asked);
    } finally {
      running -= 1;
    }
  };
  return { port: { ...network, request }, most: () => most };
}

const game = (appId: number, more: Partial<LibraryApp> = {}): LibraryApp => ({
  appId,
  name: `Game ${appId}`,
  kind: "game",
  ...more,
});

describe("the store details of a library game", () => {
  const world: StoreWorld = {
    apps: {
      10: {
        metacritic: 81,
        released: "Mar 10, 2021",
        platforms: { windows: true, linux: true },
        short: "Rock &amp; roll",
        reviews: { total: 200, positive: 151 },
      },
      20: { metacritic: 70, reviews: { total: 0, positive: 0 } },
    },
    found: { "Retro Racer": 20 },
  };

  it("asks the app's details and its reviews at once, in English for the US", async () => {
    const p = parts(world);
    expect(await p.details.of(game(10))).toEqual({
      metacritic: 81,
      reviewPercent: 76,
      released: Math.floor(Date.parse("Mar 10, 2021") / 1000) * 1000,
      platforms: { windows: true, mac: false, linux: true },
      short: "Rock &amp; roll",
    });
    expect(p.network.sent).toEqual([
      "https://store.steampowered.com/api/appdetails?appids=10&filters=metacritic,release_date,platforms,basic&l=en&cc=us",
      "https://store.steampowered.com/appreviews/10?json=1&language=all&purchase_type=all&num_per_page=0",
    ]);
    await p.details.of(game(10));
    p.advance(14 * DAY - 1);
    await p.details.of(game(10));
    expect(p.network.sent).toHaveLength(2);
    p.advance(1);
    await p.details.of(game(10));
    expect(p.network.sent).toHaveLength(4);
  });

  it("looks a shortcut up by its name first, and keeps the search 30 days", async () => {
    const p = parts(world);
    const shortcut = game(3_000_000_001, { name: "Retro Racer", kind: "shortcut" });
    expect(await p.details.of(shortcut)).toMatchObject({ metacritic: 70 });
    expect(p.network.sent[0]).toBe(
      "https://store.steampowered.com/api/storesearch/?term=Retro%20Racer&cc=us&l=en",
    );
    expect(detailsKey(shortcut)).toBe("name:retro racer");
    expect(p.details.ids.get("retro racer", 0)).toBe(20);
    p.advance(14 * DAY);
    await p.details.of(shortcut);
    expect(p.network.sent.filter((a) => a.includes("storesearch"))).toHaveLength(1);
    p.advance(16 * DAY);
    await p.details.of(shortcut);
    expect(p.network.sent.filter((a) => a.includes("storesearch"))).toHaveLength(2);
  });

  it("keeps a miss as an empty entry, and nothing when a request gets no answer", async () => {
    const p = parts({ apps: { 30: { missing: true } } });
    expect(await p.details.of(game(30))).toEqual({ reviewPercent: undefined });
    const lost = game(4_000_000_001, { name: "Nowhere", kind: "shortcut" });
    expect(await p.details.of(lost)).toEqual({});
    expect(p.details.ids.get("nowhere", 0)).toBe(0);
    const sent = p.network.sent.length;
    p.network.fail("appreviews/31", "offline");
    expect(await p.details.of(game(31))).toBeUndefined();
    expect(p.details.entry(game(31))).toBeUndefined();
    p.network.fail("appreviews/31", undefined);
    await p.details.of(game(31));
    expect(p.network.sent.length).toBe(sent + 4);
  });

  it("gives no review share without reviews, and asks a game once for two askers", async () => {
    const p = parts(world);
    const [a, b] = await Promise.all([p.details.of(game(20)), p.details.of(game(20))]);
    expect(a).toBe(b);
    expect(a?.reviewPercent).toBeUndefined();
    expect(p.network.sent).toHaveLength(2);
  });

  it("names this device's platform by its system", () => {
    expect(platformOf("windows")).toBe("windows");
    expect(platformOf("macos")).toBe("mac");
    expect(platformOf("steamos")).toBe("linux");
    expect(platformOf(undefined)).toBe("linux");
  });
});

interface Started {
  readonly apps: LibraryApp[];
  readonly world: StoreWorld;
  readonly doc?: Doc;
  readonly kept?: Record<string, unknown>;
  readonly system?: "windows" | "macos" | "steamos";
}

function start(o: Started) {
  const env = { ...manualEnvironment(0), system: o.system };
  const network = fakeStore(o.world);
  const storage = memoryStorage();
  for (const [key, value] of Object.entries(o.kept ?? {})) void storage.write(key, value);
  let current = { ...migrate(defaultSettings()), ...(o.doc ?? SCORES) } as Doc;
  const library = fakeLibrary(o.apps);
  const online = createOnline({
    network,
    storage,
    library,
    environment: env,
    document: () => current,
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    document: { current: () => current as never, subscribe: () => () => {} },
    storage,
    onlineData: online,
  });
  const resolve = (more: Doc) =>
    settled(env, core.shelves.resolveShelf({ id: "s", title: "S", limit: 60, ...more }));
  const set = (next: Doc) => {
    current = { ...current, ...next };
  };
  return { env, network, online, core, resolve, set };
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ALL = { type: "filter", filter: {} };
const reviewed = (n: number): StoreApp => ({
  metacritic: n,
  released: "Jan 1, 2020",
  reviews: { total: 10, positive: 5 },
});

describe("the values a sort reads", () => {
  // 1 to 5 known by the place; 6 to 8 with misses kept; the store knows 6 to 50.
  const apps = range(1, 50).map((id) =>
    game(id, id <= 5 ? { metacritic: 90 + id, reviewPercent: 80, released: 1 } : {}),
  );
  const world: StoreWorld = {
    apps: Object.fromEntries(range(6, 50).map((id) => [id, reviewed(id)])),
  };
  const kept = {
    "online-details-v1": Object.fromEntries(
      [6, 7, 8].map((id) => [`app:${id}`, { at: 0, data: {} }]),
    ),
  };

  it("asks the first 40 games that pass, lack one and were never asked, then the next", async () => {
    const p = start({ apps, world, kept });
    const asked = () => p.network.sent.filter((a) => a.includes("/api/appdetails"));
    const { ids } = await p.resolve({ source: ALL, sort: "metacritic" });
    expect(asked()).toHaveLength(40);
    expect(asked()[0]).toContain("appids=9&");
    expect(asked().at(-1)).toContain("appids=48&");
    expect(ids.slice(0, 7)).toEqual([5, 4, 3, 2, 1, 48, 47]);
    expect(new Set(ids.slice(-5))).toEqual(new Set([6, 7, 8, 49, 50]));
    const again = await p.resolve({ source: ALL, sort: "metacritic" });
    expect(asked().slice(40)).toEqual([
      expect.stringContaining("appids=49&"),
      expect.stringContaining("appids=50&"),
    ]);
    expect(again.ids.slice(0, 6)).toEqual([5, 4, 3, 2, 1, 50]);
    await p.resolve({ source: ALL, sort: "metacritic" });
    expect(asked()).toHaveLength(42);
  });

  it("gives a shelf the same order at every interface level, the same games asked", async () => {
    const at = async (level: InterfaceLevel) => {
      const p = start({ apps, world, kept, doc: { ...SCORES, ...levelFields(level) } });
      const shelf = { source: ALL, sort: "metacritic" };
      const orders = [(await p.resolve(shelf)).ids, (await p.resolve(shelf)).ids];
      return { orders, sent: p.network.sent };
    };
    const light = await at("light");
    expect(light.orders[1]?.slice(0, 6)).toEqual([5, 4, 3, 2, 1, 50]);
    expect(await at("normal")).toEqual(light);
    expect(await at("advanced")).toEqual(light);
  });

  it("asks the store nothing at any level before the online features are accepted", async () => {
    for (const level of LEVELS) {
      const never = { onlineFeaturesEnabled: false, onlinePrivacyAccepted: false };
      const p = start({ apps, world, doc: { ...SCORES, ...never, ...levelFields(level) } });
      const { ids } = await p.resolve({ source: ALL, sort: "metacritic" });
      expect(ids.slice(0, 5)).toEqual([5, 4, 3, 2, 1]);
      expect(p.network.sent).toEqual([]);
    }
  });

  it("asks nothing with the metadata switch or the online features off", async () => {
    for (const off of [
      { onlineMetadataEnabled: false },
      { onlineFeaturesEnabled: false },
      { offlineModeEnabled: true },
    ]) {
      const p = start({ apps, world, doc: { ...SCORES, ...off } });
      await p.resolve({ source: ALL, sort: "metacritic" });
      expect(p.network.sent).toEqual([]);
    }
  });

  it("gives the store's values where the place gives none, only while the switches are on", async () => {
    const place = game(1, { metacritic: 55 });
    const p = start({
      apps: [place, game(2)],
      world: { apps: { 1: reviewed(99), 2: reviewed(66) } },
    });
    await p.online.details.load([game(1), game(2)]);
    const fields = ["game.metacritic", "game.reviewPercent", "game.releaseDate"];
    const read = () =>
      settled(p.env, p.core.broker.snapshot({ scope: "game", entities: ["1", "2"], fields }));
    const on = await read();
    expect(on.cells.get("game.metacritic")?.get("1")).toMatchObject({ value: 55 });
    expect(on.cells.get("game.metacritic")?.get("2")).toMatchObject({ value: 66 });
    expect(on.cells.get("game.reviewPercent")?.get("2")).toMatchObject({ value: 50 });
    p.set({ onlineMetadataEnabled: false });
    p.core.broker.invalidate("game");
    const off = await read();
    expect(off.cells.get("game.metacritic")?.get("2")).toMatchObject({ state: "unknown" });
  });
});

describe("the availability on this device", () => {
  const apps = range(1, 50).map((id) => game(id, id > 45 ? { availableHere: true } : {}));
  const world: StoreWorld = {
    apps: Object.fromEntries(
      range(1, 50).map((id) => [id, { platforms: { windows: true, linux: id % 2 === 0 } }]),
    ),
  };
  const compatible = { type: "filter", filter: { condition: { filter: "systemCompatibility" } } };

  it("asks 40 games the place gives none for a pass, and reads the store's platform", async () => {
    const p = start({ apps, world, doc: ON, system: "steamos" });
    const { ids } = await p.resolve({ source: compatible });
    const asked = () => p.network.sent.filter((a) => a.includes("/api/appdetails")).length;
    expect(asked()).toBe(40);
    expect(ids).toContain(2);
    expect(ids).not.toContain(1);
    expect(ids).toContain(41);
    await p.resolve({ source: compatible });
    expect(asked()).toBe(45);
  });

  it("reads the platform of a Windows device", async () => {
    const p = start({ apps: [game(1)], world, doc: ON, system: "windows" });
    expect((await p.resolve({ source: compatible })).ids).toEqual([1]);
  });
});

describe("the short description", () => {
  it("takes the place's, else the store's once the place gave none for 5 s", async () => {
    let now = 0;
    let ready = false;
    const store = { shortDescription: async (id: number) => (id === 9 ? "Store text" : undefined) };
    const library = {
      ...fakeLibrary([]),
      descriptions: async () => (ready ? { short: "Place text" } : {}),
    };
    const describe = describer(library, store, () => now);
    expect(await describe(9)).toEqual({});
    now = 4999;
    expect(await describe(9)).toEqual({});
    now = 5000;
    expect(await describe(9)).toEqual({ short: "Store text" });
    ready = true;
    expect(await describe(9)).toEqual({ short: "Place text" });
    const without = describer(fakeLibrary([]), store, () => 0);
    expect(await without(9)).toEqual({ short: "Store text" });
  });

  it("decodes the store's, and asks nothing while the online features are off", async () => {
    const world: StoreWorld = {
      apps: { 7: { short: "Tom &amp; Jerry", reviews: { total: 1, positive: 1 } } },
    };
    const p = start({ apps: [game(7)], world, doc: ON });
    expect(await p.online.shortDescription(7)).toBe("Tom & Jerry");
    const off = start({ apps: [game(7)], world, doc: {} });
    expect(await off.online.shortDescription(7)).toBeUndefined();
    expect(off.network.sent).toEqual([]);
  });
});

describe("the store's screenshots", () => {
  const shots = (id: number) => [
    `https://cdn.example/${id}/a.jpg`,
    `https://cdn.example/${id}/b.jpg`,
  ];
  const world: StoreWorld = {
    apps: Object.fromEntries(
      range(1, 70).map((id) => [id, { screenshots: id === 5 ? [] : shots(id) }]),
    ),
  };

  it("asks 60 games, one to a request, never more than three at a time", async () => {
    let now = 0;
    const network = fakeStore(world);
    const counted = inFlight(network);
    const api = storeApi(counted.port, () => now);
    const book = storeScreenshots(memoryStorage(), api, () => now);
    network.fail("appids=21&", 500);
    const found = await book.of(range(1, 70));
    expect(network.sent).toHaveLength(60);
    expect(network.sent[0]).toBe(
      "https://store.steampowered.com/api/appdetails?appids=1&filters=screenshots",
    );
    expect(counted.most()).toBe(3);
    expect(found.get(1)).toEqual(shots(1));
    expect(found.get(5)).toEqual([]);
    expect(found.has(21)).toBe(false);
    expect(found.has(61)).toBe(false);
    network.fail("appids=21&", 429);
    await book.of(range(21, 30));
    expect(api.paused()).toBe(true);
    await book.of(range(61, 70));
    expect(network.sent).toHaveLength(61);
    now += 7 * DAY;
    expect(book.record.get(1, now)).toBeUndefined();
  });
});
