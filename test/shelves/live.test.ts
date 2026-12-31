// Live shelves resolve again only when their request or the data they read changes.
import type { DataChange, DataProviderDescriptor } from "@deck-shelves/api";
import type { Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type {
  AppEvent,
  DeviceReadings,
  FriendsActivity,
  LibraryApp,
  LibraryList,
  StoragePort,
} from "../../src/ports";
import { showsMore } from "../../src/presentation/shelf/look";
import type { DocumentSource } from "../../src/public-api/reads";
import { defaultSettings, migrate } from "../../src/settings/model";
import { ANSWERS_KEY, recipeAnswers } from "../../src/shelves/answers";
import { type CanonicalShelf, shelfOf } from "../../src/shelves/canonical";
import { JOIN_MS } from "../../src/shelves/live";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", playtimeMinutes: 30, lastPlayed: 1_000 },
  { appId: 2, name: "Birch Hollow", playtimeMinutes: 300, lastPlayed: 3_000 },
  { appId: 3, name: "Copper Tide", playtimeMinutes: 0 },
  { appId: 4, name: "Dawn Relay", playtimeMinutes: 90, lastPlayed: 2_000 },
];

function documentOf(extra: Doc): DocumentSource & { set(next: Doc): void } {
  let doc = { ...migrate(defaultSettings()), ...extra } as Doc;
  const listeners = new Set<() => void>();
  return {
    current: () => doc as never,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      doc = { ...doc, ...next };
      for (const l of [...listeners]) l();
    },
  };
}

const shelf = (id: string, source: Doc, more: Doc = {}) => ({
  id,
  name: id,
  enabled: true,
  limit: 10,
  source,
  ...more,
});

// With friends' activity, the online features are on.
function start(extra: Doc = {}, storage = memoryStorage(), friends?: FriendsActivity) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  let readings: DeviceReadings = { batteryLevel: 80 };
  const deviceListeners = new Set<() => void>();
  const environment = {
    ...env,
    device: {
      read: () => readings,
      subscribe(l: () => void) {
        deviceListeners.add(l);
        return () => deviceListeners.delete(l);
      },
    },
  };
  const collections: LibraryList[] = [{ id: "c1", name: "Weekend", appIds: [1, 2] }];
  const library = fakeLibrary(APPS, { collections, friends });
  const lists: Record<string, number[]> = { pinned_games: [4], history_source: [2] };
  const listListeners = new Set<(ids: readonly string[]) => void>();
  const eventListeners = new Set<(e: AppEvent) => void>();
  let account = "a";
  const accountListeners = new Set<() => void>();
  const document = documentOf(extra);
  const core = activate({
    host: fakeHost(),
    environment,
    library,
    document,
    storage,
    journal: { records: [], next: 1 },
    lists: (id) => lists[id],
    online: () => friends !== undefined,
    appEvents: {
      subscribe(l) {
        eventListeners.add(l);
        return () => eventListeners.delete(l);
      },
    },
    listChanges(l) {
      listListeners.add(l);
      return () => listListeners.delete(l);
    },
    account: {
      current: () => account,
      subscribe(l) {
        accountListeners.add(l);
        return () => accountListeners.delete(l);
      },
    },
  });
  const calls: string[] = [];
  const { resolve } = core.shelves;
  // The live shelves call the activation's resolver, so counting its calls counts resolutions.
  Object.assign(core.shelves, {
    resolve: (shelf: CanonicalShelf, o: object) => {
      calls.push(shelf.id);
      return resolve(shelf, o);
    },
  });
  const live = core.live;
  const heard: Record<string, Result[]> = {};
  const show = (id: string) =>
    live.subscribe(id, (r) => {
      heard[id] = [...(heard[id] ?? []), r];
    });
  return {
    env,
    core,
    live,
    library,
    collections,
    lists,
    document,
    calls,
    heard,
    show,
    count: (id: string) => calls.filter((c) => c === id).length,
    battery(level: number) {
      readings = { batteryLevel: level };
      for (const l of [...deviceListeners]) l();
    },
    listsChanged(ids: string[]) {
      for (const l of [...listListeners]) l(ids);
    },
    launch() {
      for (const l of [...eventListeners]) l({ kind: "start", at: 0 });
    },
    appEvent(kind: AppEvent["kind"]) {
      for (const l of [...eventListeners]) l({ kind, at: 0 });
    },
    switchAccount(next: string) {
      account = next;
      for (const l of [...accountListeners]) l();
    },
    settle: () => env.advance(JOIN_MS),
  };
}

const byPlaytime = { type: "filter", filter: { sort: "playtime" } };

describe("live shelves", () => {
  it("resolves a shown shelf and reuses an equal request", async () => {
    const t = start({ shelves: [shelf("s1", byPlaytime)] });
    t.show("s1");
    await t.settle();
    expect(t.heard.s1?.map((r) => r.ids)).toEqual([[2, 4, 1, 3]]);
    t.document.set({ shelves: [shelf("s1", byPlaytime, { name: "Renamed" })] });
    await t.settle();
    expect(t.count("s1")).toBe(1);
  });

  it("counts the total after the hidden games, so the more card never opens on nothing new", async () => {
    const t = start({ shelves: [shelf("s1", byPlaytime, { limit: 3, hiddenAppIds: [2] })] });
    t.show("s1");
    await t.settle();
    const hidden = t.heard.s1?.at(-1);
    expect(hidden?.total).toBe(3);
    expect(showsMore(shelf("s1", byPlaytime, { limit: 3 }), {}, hidden?.total)).toBe(false);
    t.document.set({ shelves: [shelf("s1", byPlaytime, { limit: 3 })] });
    await t.settle();
    const open = t.heard.s1?.at(-1);
    expect(open?.total).toBe(4);
    expect(showsMore(shelf("s1", byPlaytime, { limit: 3 }), {}, open?.total)).toBe(true);
  });

  it("resolves again when any input of the request changes", async () => {
    const base = shelf("s1", byPlaytime);
    const t = start({ shelves: [base] });
    t.show("s1");
    await t.settle();
    const changes: Doc[] = [
      { shelves: [{ ...base, limit: 2 }] },
      { shelves: [{ ...base, limit: 2, sortReverse: true }] },
      { shelves: [{ ...base, limit: 2, sortReverse: true, hiddenAppIds: [2] }] },
      { shelves: [{ ...base, limit: 2, sortReverse: true, hiddenAppIds: [2], manualOrder: [3] }] },
      { shelves: [{ ...base, limit: 2, dedupeByExactName: true }] },
      { globalDedupeByName: true },
    ];
    for (const change of changes) {
      t.document.set(change);
      await t.settle();
    }
    t.switchAccount("b");
    await t.settle();
    expect(t.count("s1")).toBe(changes.length + 2);
  });

  it("resolves a smart shelf again for its recipes and its interval, never for its hours", async () => {
    const base = { id: "m1", enabled: true, mode: "acme.short" };
    const t = start({ smartShelves: [base] });
    const { api } = t.core.runtime.global;
    api.registerSmartShelfSource({ id: "acme.short", resolve: () => [3] });
    api.registerSmartShelfSource({ id: "acme.long", resolve: () => [2] });
    t.show("m1");
    await t.settle();
    const changes: Doc[] = [
      { ...base, smartParams: { days: 3 } },
      { ...base, compositeModes: ["acme.long"] },
      { ...base, compositeModes: ["acme.long"], compositeCombine: "intersection" },
      { ...base, condition: { filter: "installed" } },
      { ...base, refreshIntervalMinutes: 5 },
      { ...base, mode: "acme.long" },
    ];
    const kept: Doc[] = [
      { ...base, mode: "acme.long", title: "Renamed" },
      { ...base, mode: "acme.long", visibleHours: [{ start: 9, end: 12 }] },
      { ...base, mode: "acme.long", visibleDaysOfWeek: [1] },
    ];
    for (const smart of [...changes, ...kept]) {
      t.document.set({ smartShelves: [smart] });
      await t.settle();
    }
    expect(t.count("m1")).toBe(changes.length + 1);
  });

  it("resolves only the shelves that read what changed", async () => {
    const t = start({
      shelves: [
        shelf("collection", { type: "collection", collectionId: "c1" }),
        shelf("pinned", { type: "builtin", sourceId: "pinned_games" }),
        shelf("history", { type: "builtin", sourceId: "history_source" }),
        shelf("battery", {
          type: "filter",
          filter: { condition: { field: "device.batteryLevel", operator: "lessThan", value: 20 } },
        }),
      ],
    });
    for (const id of ["collection", "pinned", "history", "battery"]) t.show(id);
    await t.settle();
    t.calls.length = 0;

    t.collections[0] = { id: "c1", name: "Weekend", appIds: [1, 2, 3] };
    t.library.change([3]);
    await t.settle();
    expect(t.count("collection")).toBe(1);
    expect(t.count("pinned") + t.count("history")).toBe(0);

    t.calls.length = 0;
    t.lists.pinned_games = [4, 1];
    t.listsChanged(["pinned_games"]);
    await t.settle();
    expect(t.calls).toEqual(["pinned"]);

    t.calls.length = 0;
    t.launch();
    await t.settle();
    expect(t.calls).toEqual(["history"]);

    t.calls.length = 0;
    t.battery(10);
    await t.settle();
    expect(new Set(t.calls)).toEqual(new Set(["battery"]));
    expect(t.heard.battery?.at(-1)?.ids).toEqual([1, 2, 3, 4]);
  });

  it("resolves a shelf on an official recipe only for what the recipe reads", async () => {
    const t = start({
      smartShelves: [
        { id: "quick", enabled: true, mode: "quick_play" },
        { id: "battery", enabled: true, mode: "low_battery_mode" },
      ],
    });
    t.show("quick");
    t.show("battery");
    await t.settle();
    t.calls.length = 0;
    t.listsChanged(["pinned_games"]);
    t.core.runtime.global.api.registerShelfSource({ id: "acme.other", resolve: () => [] });
    await t.settle();
    expect(t.calls).toEqual([]);
    t.battery(10);
    await t.settle();
    expect(t.calls).toEqual(["battery"]);
    t.calls.length = 0;
    t.launch();
    await t.settle();
    expect(new Set(t.calls)).toEqual(new Set(["quick", "battery"]));
  });

  it("reuses a shelf's result when it is shown again and nothing it reads changed", async () => {
    const t = start({ shelves: [shelf("s1", byPlaytime)] });
    const stop = t.show("s1");
    await t.settle();
    const first = t.live.current("s1");
    stop();
    expect(t.live.current("s1")).toBeUndefined();
    t.launch();
    t.listsChanged(["pinned_games"]);
    await t.settle();
    t.show("s1");
    await t.settle();
    expect(t.count("s1")).toBe(1);
    expect(t.live.current("s1")).toBe(first);
  });

  it("resolves a shelf shown again after a change it read, as from nothing", async () => {
    const shelves = [
      shelf("playtime", byPlaytime),
      shelf("collection", { type: "collection", collectionId: "c1" }),
      shelf("pinned", { type: "builtin", sourceId: "pinned_games" }),
      shelf("history", { type: "builtin", sourceId: "history_source" }),
      shelf("week", {
        type: "filter",
        filter: { condition: { filter: "playedWithinDays", options: { days: 7 } } },
      }),
    ];
    const t = start({ shelves });
    const fresh = async (id: string) => {
      const found = shelfOf(t.document.current() as Doc, id) as CanonicalShelf;
      const signal = new AbortController().signal;
      return (await settled(t.env, t.core.shelves.resolve(found, { signal, globalDedupe: false })))
        .ids;
    };
    const played = APPS.map((a) => (a.appId === 3 ? { ...a, playtimeMinutes: 5_000 } : a));
    const moved = () => {
      t.collections[0] = { id: "c1", name: "Weekend", appIds: [1, 2, 4] };
      t.library.change([4]);
    };
    const pinned = () => {
      t.lists.pinned_games = [1, 4];
      t.listsChanged(["pinned_games"]);
    };
    const limited = { shelves: [{ ...shelves[0], limit: 2 }, ...shelves.slice(1)] };
    const changes: [string, () => unknown][] = [
      ["playtime", () => t.library.replace(played)],
      ["collection", moved],
      ["pinned", pinned],
      ["history", () => t.launch()],
      ["week", () => t.env.advance(9 * 60 * 60_000)],
      ["playtime", () => t.document.set(limited)],
    ];
    for (const [id, change] of changes) {
      const stop = t.show(id);
      await t.settle();
      stop();
      const before = t.count(id);
      await change();
      await t.settle();
      t.show(id);
      await t.settle();
      expect(t.count(id), id).toBe(before + 1);
      expect(t.live.current(id)?.ids, id).toEqual(await fresh(id));
    }
  });

  it("reuses a smart shelf or a held random order only while its answers hold", async () => {
    const t = start({
      shelves: [
        shelf("random", { type: "filter", filter: { sort: "random" } }, { randomHoldHours: 1 }),
      ],
      smartShelves: [{ id: "m1", enabled: true, mode: "acme.short", refreshIntervalMinutes: 5 }],
    });
    let asked = 0;
    t.core.runtime.global.api.registerSmartShelfSource({
      id: "acme.short",
      resolve: () => [1 + (asked++ % 4)],
    });
    const fresh = async (id: string) => {
      const found = shelfOf(t.document.current() as Doc, id) as CanonicalShelf;
      const signal = new AbortController().signal;
      return (await settled(t.env, t.core.shelves.resolve(found, { signal, globalDedupe: false })))
        .ids;
    };
    const again = async (id: string, between: () => unknown) => {
      const stop = t.show(id);
      await t.settle();
      stop();
      const before = t.count(id);
      await between();
      const shown = t.show(id);
      await t.settle();
      const resolved = t.count(id) - before;
      expect(t.live.current(id)?.ids, id).toEqual(await fresh(id));
      shown();
      return resolved;
    };
    for (const [id, hold] of [
      ["random", 60],
      ["m1", 5],
    ] as const) {
      expect(await again(id, () => t.env.advance(60_000)), id).toBe(0);
      expect(await again(id, () => t.env.advance(hold * 60_000)), id).toBe(1);
    }
    expect(await again("m1", () => t.core.answers.clear()), "cleared").toBe(1);
    expect(await again("random", () => t.core.draws.drop("random")), "dropped").toBe(1);
  });

  it("reuses the friends shelf until their activity or the online switches change", async () => {
    const friends = { playingNow: { 2: 1 } as Record<string, number>, playedRecently: [] };
    const doc = { smartShelves: [{ id: "f", enabled: true, mode: "friends_playing" }] };
    const t = start(doc, memoryStorage(), friends);
    const again = async (between: () => unknown) => {
      const stop = t.show("f");
      await t.settle();
      stop();
      const before = t.count("f");
      await between();
      await t.settle();
      const shown = t.show("f");
      await t.settle();
      shown();
      return t.count("f") - before;
    };
    const playing = () => {
      friends.playingNow[4] = 2;
      t.library.change();
    };
    expect(await again(() => t.env.advance(20 * 60_000))).toBe(0);
    expect(await again(playing)).toBe(1);
    t.show("f");
    await t.settle();
    expect(t.live.current("f")?.ids).toEqual([2, 4]);
    expect(await again(() => t.document.set({ hideHomeTabs: true }))).toBe(0);
    expect(await again(() => t.document.set({ onlineFeaturesEnabled: true }))).toBe(1);
  });

  it("resolves the friends shelf on show only for a change of the online switches", async () => {
    const doc = { smartShelves: [{ id: "f", enabled: true, mode: "friends_playing" }] };
    const t = start(doc, memoryStorage(), { playingNow: { 2: 1 }, playedRecently: [] });
    t.show("f");
    await t.settle();
    t.document.set({ shelves: [shelf("other", byPlaytime)] });
    await t.settle();
    t.document.set({ globalHideGameNames: true });
    await t.settle();
    expect(t.count("f")).toBe(1);
    t.document.set({ onlineFeaturesEnabled: true });
    await t.settle();
    t.document.set({ offlineModeEnabled: true });
    await t.settle();
    expect(t.count("f")).toBe(3);
  });

  it("lets go of a parked shelf the document no longer has", async () => {
    const t = start({ shelves: [shelf("s1", byPlaytime)] });
    const stop = t.show("s1");
    await t.settle();
    stop();
    t.document.set({ shelves: [] });
    t.document.set({ shelves: [shelf("s1", byPlaytime)] });
    t.show("s1");
    await t.settle();
    expect(t.count("s1")).toBe(2);
  });

  it("keeps at most 60 shelves parked, none of them for over 30 min", async () => {
    const ids = Array.from({ length: 80 }, (_, i) => `s${i}`);
    const lowBattery = {
      type: "filter",
      filter: { condition: { field: "device.batteryLevel", operator: "lessThan", value: 20 } },
    };
    const t = start({ shelves: ids.map((id) => shelf(id, lowBattery)) });
    let open = 0;
    const { subscribe } = t.core.broker;
    Object.assign(t.core.broker, {
      subscribe: (...given: Parameters<typeof subscribe>) => {
        open += 1;
        const stop = subscribe(...given);
        return () => {
          open -= 1;
          stop();
        };
      },
    });
    const most: number[] = [];
    for (const id of ids) {
      const stop = t.show(id);
      await t.settle();
      stop();
      most.push(open);
    }
    // One notice is the activation's own; each parked shelf holds one more.
    expect(most.slice(0, 3)).toEqual([2, 3, 4]);
    expect(Math.max(...most)).toBe(61);
    expect(most.at(-1)).toBe(61);
    t.show("s79");
    await t.settle();
    expect(t.count("s79")).toBe(1);
    t.show("s0");
    await t.settle();
    expect(t.count("s0")).toBe(2);

    await t.env.advance(31 * 60_000);
    const stop = t.show("s1");
    await t.settle();
    stop();
    // The two shown and the one just parked.
    expect(open).toBe(4);
  });

  it("resolves from nothing a shelf shown again after 30 min parked", async () => {
    const t = start({ shelves: [shelf("s1", byPlaytime)] });
    const stop = t.show("s1");
    await t.settle();
    stop();
    await t.env.advance(29 * 60_000);
    const again = t.show("s1");
    await t.settle();
    expect(t.count("s1")).toBe(1);
    again();
    await t.env.advance(31 * 60_000);
    t.show("s1");
    await t.settle();
    expect(t.count("s1")).toBe(2);
  });

  it("resolves again at the local day's start only the shelves that read the clock", async () => {
    const t = start({
      shelves: [
        shelf("installed", { type: "filter", filter: { condition: { filter: "installed" } } }),
        shelf("week", {
          type: "filter",
          filter: { condition: { filter: "playedWithinDays", options: { days: 7 } } },
        }),
      ],
    });
    t.show("installed");
    t.show("week");
    await t.settle();
    t.calls.length = 0;
    await t.env.advance(9 * 60 * 60_000);
    expect(t.calls).toEqual(["week"]);
  });

  it("stops a shelf that resolves more than 20 times in 10 s, until its refresh", async () => {
    const base = shelf("s1", byPlaytime);
    const t = start({ shelves: [base] });
    t.show("s1");
    await t.settle();
    for (let limit = 1; limit <= 25; limit++) {
      t.document.set({ shelves: [{ ...base, limit }] });
      await t.settle();
    }
    expect(t.count("s1")).toBe(20);
    expect(t.core.stopped.list()).toEqual(["s1"]);
    expect(t.live.current("s1")?.ids).toEqual([2, 4, 1, 3]);
    t.live.refresh("s1");
    await t.settle();
    expect(t.count("s1")).toBe(21);
    expect(t.core.stopped.list()).toEqual([]);
  });

  it("counts a shelf's runs over the last 10 s only", async () => {
    const base = shelf("s1", byPlaytime);
    const t = start({ shelves: [base] });
    t.show("s1");
    for (let limit = 1; limit <= 30; limit++) {
      t.document.set({ shelves: [{ ...base, limit }] });
      await t.env.advance(1_000);
    }
    expect(t.count("s1")).toBe(30);
    expect(t.core.stopped.list()).toEqual([]);
  });

  it("never stops a shelf shown again from nothing, as at its first showing", async () => {
    const t = start({ shelves: [shelf("pinned", { type: "builtin", sourceId: "pinned_games" })] });
    for (let shown = 0; shown < 25; shown++) {
      const stop = t.show("pinned");
      await t.settle();
      stop();
      t.listsChanged(["pinned_games"]);
    }
    t.show("pinned");
    await t.settle();
    expect(t.count("pinned")).toBe(26);
    expect(t.core.stopped.list()).toEqual([]);
    expect(t.live.current("pinned")?.ids).toEqual([4]);
  });

  it("joins the triggers of one turn into one resolution", async () => {
    const t = start({ shelves: [shelf("pinned", { type: "builtin", sourceId: "pinned_games" })] });
    t.show("pinned");
    await t.settle();
    t.listsChanged(["pinned_games"]);
    t.listsChanged(["pinned_games"]);
    t.core.runtime.global.api.refreshShelf("pinned");
    await t.settle();
    expect(t.count("pinned")).toBe(2);
  });

  it("resolves again, at a source's refresh, only the shelves on show that name it", async () => {
    const picks = { type: "external", sourceId: "acme.picks" };
    const t = start({
      shelves: [
        shelf("plain", picks),
        shelf("nested", { type: "composite", sources: [{ type: "composite", sources: [picks] }] }),
        shelf("recipe", { type: "smart", mode: "acme.short" }),
        shelf("other", { type: "external", sourceId: "other.picks" }),
      ],
      smartShelves: [
        { id: "several", enabled: true, mode: "daily_pick", compositeModes: ["acme.short"] },
      ],
    });
    const api = t.core.runtime.global.api;
    for (const id of ["acme.picks", "other.picks"])
      api.registerShelfSource({ id, resolve: () => [1] });
    api.registerSmartShelfSource({ id: "acme.short", resolve: () => [2] });
    const rows = ["plain", "nested", "recipe", "other", "several"].map(t.show);
    await t.settle();

    t.calls.length = 0;
    t.live.refreshSource("source", "acme.picks");
    t.live.refreshSource("source", "acme.picks");
    await t.settle();
    expect([...t.calls].sort()).toEqual(["nested", "plain"]);

    t.calls.length = 0;
    t.live.refreshSource("smartSource", "acme.short");
    await t.settle();
    expect([...t.calls].sort()).toEqual(["recipe", "several"]);

    t.calls.length = 0;
    rows[0]?.();
    t.live.refreshSource("source", "acme.picks");
    await t.settle();
    expect(t.calls).toEqual(["nested"]);
  });

  it("takes an id two kinds share as the shelf's, at its refresh and at a source's", async () => {
    const t = start({
      shelves: [shelf("twice", { type: "collection", collectionId: "c1" })],
      smartShelves: [{ id: "twice", enabled: true, mode: "acme.short" }],
    });
    t.core.runtime.global.api.registerSmartShelfSource({ id: "acme.short", resolve: () => [3] });
    t.show("twice");
    await t.settle();
    t.live.refreshSource("smartSource", "acme.short");
    await t.settle();
    expect(t.count("twice")).toBe(1);
    t.live.refresh("twice");
    await t.settle();
    expect(t.count("twice")).toBe(2);
    expect(t.live.current("twice")?.ids).toEqual([1, 2]);
  });

  it("tells listeners only when the result moves", async () => {
    const t = start({ shelves: [shelf("pinned", { type: "builtin", sourceId: "pinned_games" })] });
    t.show("pinned");
    await t.settle();
    t.listsChanged(["pinned_games"]);
    await t.settle();
    t.lists.pinned_games = [1, 4];
    t.listsChanged(["pinned_games"]);
    await t.settle();
    expect(t.count("pinned")).toBe(3);
    expect(t.heard.pinned?.map((r) => r.ids)).toEqual([[4], [1, 4]]);
  });

  it("joins changes that come close together into one more resolve", async () => {
    const t = start({ shelves: [shelf("playtime", byPlaytime)] });
    t.show("playtime");
    await t.settle();
    const before = t.count("playtime");
    for (const minutes of [400, 500, 600, 700, 800]) {
      t.library.replace(APPS.map((a) => (a.appId === 3 ? { ...a, playtimeMinutes: minutes } : a)));
      await t.env.advance(JOIN_MS / 5);
    }
    await t.settle();
    expect(t.count("playtime")).toBe(before + 2);
    expect(t.live.current("playtime")?.ids).toEqual([3, 2, 4, 1]);
    t.library.change([1]);
    await t.env.advance(0);
    expect(t.count("playtime")).toBe(before + 3);
  });

  // Counts the turns and notes the turn each shelf starts in.
  function turnsOf(t: ReturnType<typeof start>) {
    let turn = 0;
    const { set } = t.env.timers;
    Object.assign(t.env.timers, {
      set: (ms: number, due: () => void) =>
        set(ms, () => {
          turn += 1;
          due();
        }),
    });
    const started: [string, number][] = [];
    const { resolve } = t.core.shelves;
    Object.assign(t.core.shelves, {
      resolve: (found: CanonicalShelf, o: never) => {
        started.push([found.id, turn]);
        return resolve(found, o);
      },
    });
    return started;
  }

  async function startedAfterAChange(t: ReturnType<typeof start>, started: [string, number][]) {
    started.length = 0;
    const apps = t.library.apps();
    t.library.replace(apps.map((a) => ({ ...a, playtimeMinutes: (a.playtimeMinutes ?? 0) + 1 })));
    await t.settle();
    return started.map(([id]) => id);
  }

  it("starts one shelf each turn, from the top of the Home down", async () => {
    const t = start({ shelves: ["x", "y", "z"].map((id) => shelf(id, byPlaytime)) });
    for (const id of ["z", "x", "y"]) t.show(id);
    await t.settle();
    const started = turnsOf(t);
    expect(await startedAfterAChange(t, started)).toEqual(["x", "y", "z"]);
    const turns = started.map(([, at]) => at);
    expect(turns).toEqual([...new Set(turns)].sort((a, b) => a - b));
    t.live.placeBy(() => ["y", "z", "x"]);
    expect(await startedAfterAChange(t, started)).toEqual(["y", "z", "x"]);
  });

  it("keeps a shelf let go and shown again in its place on the Home", async () => {
    const shelves = ["x", "y", "z"].map((id) => shelf(id, byPlaytime));
    const t = start({ shelves });
    const stops = ["x", "y", "z"].map((id) => t.show(id));
    await t.settle();
    stops[0]?.();
    t.document.set({ shelves: shelves.slice(1) });
    t.document.set({ shelves });
    t.show("x");
    await t.settle();
    const started = turnsOf(t);
    expect(await startedAfterAChange(t, started)).toEqual(["x", "y", "z"]);
  });

  it("puts first a game just played on a shelf sorted by recency", async () => {
    const t = start({ shelves: [shelf("recent", { type: "filter", filter: { sort: "recent" } })] });
    t.show("recent");
    await t.settle();
    t.library.replace(APPS.map((a) => (a.appId === 3 ? { ...a, lastPlayed: 9_000 } : a)));
    await t.settle();
    expect(t.heard.recent?.map((r) => r.ids)).toEqual([
      [2, 4, 1, 3],
      [3, 2, 4, 1],
    ]);
    expect(t.count("recent")).toBe(2);
  });

  it("puts first a game played while the shelf was off screen", async () => {
    const t = start({ shelves: [shelf("recent", { type: "filter", filter: { sort: "recent" } })] });
    const hide = t.show("recent");
    await t.settle();
    expect(t.heard.recent?.at(-1)?.ids).toEqual([2, 4, 1, 3]);
    hide();
    t.library.replace(APPS.map((a) => (a.appId === 3 ? { ...a, lastPlayed: 9_000 } : a)));
    await t.settle();
    t.show("recent");
    await t.settle();
    expect(t.heard.recent?.at(-1)?.ids).toEqual([3, 2, 4, 1]);
  });

  it("keeps only the games of a plugin's source or recipe that pass its child filter", async () => {
    const childFilter = {
      match: "all",
      conditions: [{ filter: "playtimeRange", options: { minHours: 1 } }],
    };
    const t = start({
      shelves: [
        shelf("plugin", { type: "external", sourceId: "acme.list", childFilter }),
        shelf("recipe", { type: "smart", mode: "acme.pick", childFilter }),
      ],
    });
    const api = t.core.runtime.global.api;
    api.registerShelfSource({ id: "acme.list", resolve: () => [1, 3, 4] });
    api.registerSmartShelfSource({ id: "acme.pick", resolve: () => [1, 3, 4] });
    t.show("plugin");
    t.show("recipe");
    await t.settle();
    expect(t.heard.plugin?.at(-1)?.ids).toEqual([4]);
    expect(t.heard.recipe?.at(-1)?.ids).toEqual([4]);
  });

  it("resolves again on resume a shelf that resolved while its data was suspended", async () => {
    const t = start({ shelves: [shelf("all", byPlaytime)] });
    t.appEvent("suspend");
    t.show("all");
    await t.settle();
    expect(t.heard.all?.map((r) => r.state)).toEqual(["loading"]);
    t.appEvent("resume");
    await t.settle();
    await t.settle();
    expect(t.live.current("all")?.state).toBe("ready");
  });

  it("drops a held result once the request, account or activation changed", async () => {
    let release = () => {};
    const t = start({
      shelves: [shelf("held", { type: "external", sourceId: "acme.slow" })],
    });
    t.core.runtime.global.api.registerShelfSource({
      id: "acme.slow",
      resolve: () =>
        new Promise<number[]>((resolve) => {
          release = () => resolve([1, 2]);
        }),
    });
    t.show("held");
    await t.settle();
    const first = release;
    t.document.set({
      shelves: [shelf("held", { type: "external", sourceId: "acme.slow" }, { sort: "playtime" })],
    });
    await t.settle();
    first();
    await t.settle();
    expect(t.heard.held).toBeUndefined();

    const second = release;
    t.switchAccount("b");
    await t.settle();
    second();
    await t.settle();
    expect(t.heard.held).toBeUndefined();
    release();
    await t.settle();
    expect(t.heard.held?.map((r) => r.ids)).toEqual([[2, 1]]);

    t.launch();
    await t.settle();
    const last = release;
    t.live.teardown();
    last();
    await t.settle();
    expect(t.heard.held).toHaveLength(1);
  });

  it("resolves only the shelves on a field whose cells changed", async () => {
    let tell: (change: DataChange) => void = () => {};
    const t = start({
      shelves: [
        shelf("on-a", {
          type: "filter",
          filter: { condition: { field: "acme.a", operator: "equals", value: true } },
        }),
        shelf("on-b", {
          type: "filter",
          filter: { condition: { field: "acme.b", operator: "equals", value: true } },
        }),
        shelf("plugin", { type: "external", sourceId: "acme.source" }),
      ],
    });
    const flag = (id: string) => ({
      id,
      scope: "game" as const,
      type: "boolean" as const,
      displayName: id,
      uses: ["filter" as const],
      dependsOnAccount: false,
    });
    const provider: DataProviderDescriptor = {
      id: "acme",
      displayName: "Acme",
      fields: [flag("acme.a"), flag("acme.b")],
      async resolve(query) {
        const row = Object.fromEntries(
          query.fields.map((f) => [f, { known: true as const, value: true }]),
        );
        return { cells: Object.fromEntries(query.entities.map((e) => [e, row])), complete: true };
      },
      subscribe(onChange) {
        tell = onChange;
        return () => {};
      },
    };
    const api = t.core.runtime.global.api;
    api.registerDataProvider(provider);
    api.registerShelfSource({ id: "acme.source", resolve: () => [3] });
    for (const id of ["on-a", "on-b", "plugin"]) t.show(id);
    await t.settle();
    t.calls.length = 0;
    tell({ fields: ["acme.a"] });
    await t.settle();
    expect(t.calls).toEqual(["on-a"]);
  });

  it("resolves again for a cell that changes just after the shelf read it", async () => {
    let tell: (change: DataChange) => void = () => {};
    let value = true;
    let armed = false;
    const t = start({
      shelves: [
        shelf("on-a", {
          type: "filter",
          filter: { condition: { field: "acme.a", operator: "equals", value: true } },
        }),
      ],
    });
    const provider: DataProviderDescriptor = {
      id: "acme",
      displayName: "Acme",
      fields: [
        {
          id: "acme.a",
          scope: "game",
          type: "boolean",
          displayName: "A",
          uses: ["filter"],
          dependsOnAccount: false,
        },
      ],
      async resolve(query) {
        const row = { "acme.a": { known: true as const, value } };
        // The cell changes at the next turn, once this answer is read.
        if (armed) {
          armed = false;
          t.env.timers.set(0, () => {
            value = false;
            tell({ fields: ["acme.a"] });
          });
        }
        return { cells: Object.fromEntries(query.entities.map((e) => [e, row])), complete: true };
      },
      subscribe(onChange) {
        tell = onChange;
        return () => {};
      },
    };
    t.core.runtime.global.api.registerDataProvider(provider);
    t.show("on-a");
    await t.settle();
    expect(t.live.current("on-a")?.ids.length).toBeGreaterThan(0);
    const before = t.count("on-a");
    armed = true;
    tell({ fields: ["acme.a"] });
    await t.settle();
    expect(t.count("on-a")).toBe(before + 2);
    expect(t.live.current("on-a")?.ids).toEqual([]);
  });
});

describe("kept recipe answers", () => {
  function counting() {
    let asked = 0;
    return {
      asked: () => asked,
      descriptor: {
        id: "acme.picks",
        resolve: () => {
          asked += 1;
          return [3, 1];
        },
      },
    };
  }
  const smart = (more: Doc = {}) => ({
    id: "picks",
    name: "Picks",
    enabled: true,
    mode: "acme.picks",
    limit: 10,
    ...more,
  });

  it("reuses a recipe's answer for the shelf's interval", async () => {
    const recipe = counting();
    const t = start({ smartShelves: [smart({ refreshIntervalMinutes: 5 })] });
    t.core.runtime.global.api.registerSmartShelfSource(recipe.descriptor);
    t.show("picks");
    await t.settle();
    t.library.change();
    await t.settle();
    expect(t.count("picks")).toBe(2);
    expect(recipe.asked()).toBe(1);
    await t.env.advance(5 * 60_000);
    t.library.change();
    await t.settle();
    expect(recipe.asked()).toBe(2);
  });

  it("asks again after a refresh", async () => {
    const recipe = counting();
    const t = start({ smartShelves: [smart()] });
    t.core.runtime.global.api.registerSmartShelfSource(recipe.descriptor);
    t.show("picks");
    await t.settle();
    t.core.runtime.global.api.refreshShelf("picks");
    await t.settle();
    expect(recipe.asked()).toBe(2);
  });

  it("reuses kept answers after a restart, never another account's", async () => {
    const storage = memoryStorage();
    const first = counting();
    const a = start({ smartShelves: [smart()] }, storage);
    a.core.runtime.global.api.registerSmartShelfSource(first.descriptor);
    a.show("picks");
    await a.settle();
    await a.core.teardown();
    expect(storage.entries.get(ANSWERS_KEY)).toHaveLength(1);

    const again = counting();
    const b = start({ smartShelves: [smart()] }, storage);
    b.core.runtime.global.api.registerSmartShelfSource(again.descriptor);
    b.show("picks");
    await b.settle();
    expect(again.asked()).toBe(0);
    expect(b.heard.picks?.[0]?.ids).toEqual([3, 1]);
    b.switchAccount("b");
    await b.settle();
    expect(again.asked()).toBe(1);
  });

  it("asks a recipe again for another limit or other parameters", async () => {
    const recipe = counting();
    const t = start({ smartShelves: [smart()] });
    t.core.runtime.global.api.registerSmartShelfSource(recipe.descriptor);
    t.show("picks");
    await t.settle();
    t.document.set({ smartShelves: [smart({ limit: 20 })] });
    await t.settle();
    t.document.set({ smartShelves: [smart({ limit: 20, smartParams: { days: 7 } })] });
    await t.settle();
    expect(recipe.asked()).toBe(3);
  });

  it("shows a failing recipe as an error and asks it again, never keeping it", async () => {
    let asked = 0;
    const t = start({ smartShelves: [smart()] });
    t.core.runtime.global.api.registerSmartShelfSource({
      id: "acme.picks",
      resolve: () => {
        asked += 1;
        if (asked === 1) throw new Error("offline");
        return [3, 1];
      },
    });
    t.show("picks");
    await t.settle();
    t.library.change();
    await t.settle();
    t.library.change();
    await t.settle();
    expect(asked).toBe(2);
    expect(t.heard.picks?.map((r) => [r.state, r.ids])).toEqual([
      ["error", []],
      ["ready", [3, 1]],
    ]);
  });

  it("shows a source that throws as an error, not as an empty shelf", async () => {
    const t = start({ shelves: [shelf("plugin", { type: "external", sourceId: "acme.broken" })] });
    t.core.runtime.global.api.registerShelfSource({
      id: "acme.broken",
      resolve: () => {
        throw new Error("broken");
      },
    });
    t.show("plugin");
    await t.settle();
    expect(t.heard.plugin?.map((r) => r.state)).toEqual(["error"]);
  });

  it("never keeps the answer of the friends recipe", async () => {
    const storage = memoryStorage();
    const t = start({ smartShelves: [smart({ mode: "friends_playing" })] }, storage);
    t.show("picks");
    await t.settle();
    await t.core.teardown();
    expect(storage.entries.get(ANSWERS_KEY)).toBeUndefined();
  });

  const keyOf = (shelfId: string) => ({ account: "", shelfId, mode: "m", limit: 1, params: {} });

  /** A storage whose read answers only when told to. */
  function slowRead(stored: unknown): StoragePort & { answer(): void } {
    let answer = () => {};
    return {
      read: () => new Promise((resolve) => (answer = () => resolve(stored))),
      write: async () => {},
      remove: async () => {},
      answer: () => answer(),
    };
  }

  it("lets a drop or a forget made before the stored answers come back win", async () => {
    const env = manualEnvironment(0);
    const filled = memoryStorage();
    const first = recipeAnswers({ storage: filled, environment: env });
    first.keep(keyOf("s1"), [1]);
    first.keep(keyOf("s2"), [2]);
    await env.advance(0);
    const stored = filled.entries.get(ANSWERS_KEY);

    const dropping = slowRead(stored);
    const dropped = recipeAnswers({ storage: dropping, environment: env });
    dropped.drop("s1");
    dropping.answer();
    await dropped.ready;
    expect(dropped.reuse(keyOf("s1"), 60_000)).toBeUndefined();
    expect(dropped.reuse(keyOf("s2"), 60_000)).toEqual([2]);

    const forgetting = slowRead(stored);
    const forgot = recipeAnswers({ storage: forgetting, environment: env });
    forgot.clear();
    forgetting.answer();
    await forgot.ready;
    expect(forgot.size()).toBe(0);
  });

  it("drops every shelf's answers of a recipe, before the stored ones come back too", async () => {
    const env = manualEnvironment(0);
    const filled = memoryStorage();
    const key = (shelfId: string, mode: string) => ({ ...keyOf(shelfId), mode });
    const first = recipeAnswers({ storage: filled, environment: env });
    first.keep(key("s1", "acme.short"), [1]);
    first.keep(key("s2:acme.short", "acme.short"), [2]);
    first.keep(key("s2:other", "other"), [3]);
    await env.advance(0);
    const stored = filled.entries.get(ANSWERS_KEY);

    first.dropRecipe("acme.short");
    await env.advance(0);
    expect(first.reuse(key("s1", "acme.short"), 60_000)).toBeUndefined();
    expect(first.reuse(key("s2:other", "other"), 60_000)).toEqual([3]);
    expect(filled.entries.get(ANSWERS_KEY)).toHaveLength(1);

    const dropping = slowRead(stored);
    const dropped = recipeAnswers({ storage: dropping, environment: env });
    dropped.dropRecipe("acme.short");
    dropping.answer();
    await dropped.ready;
    expect(dropped.reuse(key("s2:acme.short", "acme.short"), 60_000)).toBeUndefined();
    expect(dropped.reuse(key("s2:other", "other"), 60_000)).toEqual([3]);
  });

  it("lands the writes and removals of the stored answers in the order they were made", async () => {
    const env = manualEnvironment(0);
    const pending: (() => void)[] = [];
    let stored: unknown;
    const later = (change: () => void) =>
      new Promise<void>((resolve) =>
        pending.push(() => {
          change();
          resolve();
        }),
      );
    const storage: StoragePort = {
      read: async () => undefined,
      write: (_key, value) =>
        later(() => {
          stored = value;
        }),
      remove: () =>
        later(() => {
          stored = undefined;
        }),
    };
    const answers = recipeAnswers({ storage, environment: env });
    await answers.ready;
    answers.keep(keyOf("old"), [1]);
    await env.advance(0);
    answers.clear();
    answers.keep(keyOf("new"), [2]);
    await env.advance(0);
    // The newest change finishes first whenever several are on their way.
    while (pending.length > 0) {
      pending.pop()?.();
      await env.advance(0);
    }
    expect((stored as [string, number, number[]][]).map((entry) => entry[2])).toEqual([[2]]);
  });

  it("drops the answers of the earlier record without reusing them", async () => {
    const env = manualEnvironment(0);
    const key = { account: "", shelfId: "s", mode: "m", limit: 1, params: {} };
    const text = JSON.stringify(["", "s", "m", 1, []]);
    const storage = memoryStorage({ "smart-answers-v1": [[text, 0, [7]]] });
    const answers = recipeAnswers({ storage, environment: env });
    await answers.ready;
    await env.advance(0);
    expect(answers.reuse(key, 60_000)).toBeUndefined();
    expect(storage.entries.has("smart-answers-v1")).toBe(false);
  });

  it("stores at most 200 answers, the most recent kept", async () => {
    const env = manualEnvironment(0);
    const storage = memoryStorage();
    const answers = recipeAnswers({ storage, environment: env });
    await answers.ready;
    for (let i = 0; i < 205; i++) {
      answers.keep({ account: "", shelfId: `s${i}`, mode: "m", limit: 1, params: {} }, [i]);
      await env.advance(1);
    }
    const stored = storage.entries.get(ANSWERS_KEY) as [string, number, number[]][];
    expect(stored).toHaveLength(200);
    expect(stored[0]?.[2]).toEqual([204]);
    expect(stored.at(-1)?.[2]).toEqual([5]);
  });
});

describe("a provider that tells its changes in a burst at the start", () => {
  // A provider whose answers change with each notice, as the friends' states do while they arrive.
  function bursting() {
    let tell: (change: DataChange) => void = () => {};
    let told = 0;
    const descriptor: DataProviderDescriptor = {
      id: "acme",
      displayName: "Acme",
      fields: [
        {
          id: "acme.playing",
          scope: "game",
          type: "boolean",
          displayName: "Playing",
          uses: ["filter"],
          dependsOnAccount: false,
        },
      ],
      async resolve(query) {
        const cells = query.entities.map((e) => {
          const value = (Number(e) + told) % 2 === 0;
          return [e, { "acme.playing": { known: true as const, value } }];
        });
        return { cells: Object.fromEntries(cells), complete: true };
      },
      subscribe(onChange) {
        tell = onChange;
        return () => {};
      },
    };
    return {
      descriptor,
      tell: () => {
        told += 1;
        tell({ fields: ["acme.playing"] });
      },
    };
  }

  const playing = shelf("playing", {
    type: "filter",
    filter: { condition: { field: "acme.playing", operator: "equals", value: true } },
  });

  async function burst(notices: number, every: number) {
    const provider = bursting();
    const t = start({ shelves: [playing] });
    t.core.runtime.global.api.registerDataProvider(provider.descriptor);
    const stop = t.show("playing");
    await t.env.advance(10);
    for (let n = 0; n < notices; n++) {
      provider.tell();
      await t.env.advance(every);
    }
    return { t, provider, stop };
  }

  it("resolves once for each notice, and follows a burst of 20 in 10 s", async () => {
    const { t } = await burst(19, 400);
    expect(t.count("playing")).toBe(20);
    expect(t.core.stopped.list()).toEqual([]);
  });

  it("stops the shelf at its twentieth notice in 10 s and keeps its last result", async () => {
    const { t } = await burst(20, 400);
    expect(t.core.stopped.list()).toEqual(["playing"]);
    expect(t.count("playing")).toBe(20);
    expect(t.heard.playing?.at(-1)?.ids).toEqual(t.live.current("playing")?.ids);
  });

  it("comes back once the window passes, and a second stop holds until its refresh", async () => {
    const { t, provider } = await burst(20, 400);
    expect(t.count("playing")).toBe(20);
    await t.env.advance(10_000);
    expect(t.core.stopped.list()).toEqual([]);
    const back = t.count("playing");
    expect(back).toBeGreaterThan(20);
    provider.tell();
    await t.env.advance(JOIN_MS + 10);
    expect(t.count("playing")).toBe(back + 1);
    for (let n = 0; n < 20; n++) {
      provider.tell();
      await t.env.advance(400);
    }
    await t.env.advance(60_000);
    expect(t.core.stopped.list()).toEqual(["playing"]);
    const held = t.count("playing");
    provider.tell();
    await t.env.advance(10);
    expect(t.count("playing")).toBe(held);
    t.live.refresh("playing");
    await t.env.advance(JOIN_MS + 10);
    expect(t.count("playing")).toBe(held + 1);
  });

  it("drops the pending return at a refresh, so a later stop keeps its own time", async () => {
    const { t, provider } = await burst(20, 400);
    expect(t.core.stopped.list()).toEqual(["playing"]);
    await t.env.advance(6_000);
    t.live.refresh("playing");
    await t.env.advance(10);
    for (let n = 0; n < 20; n++) {
      provider.tell();
      await t.env.advance(JOIN_MS + 10);
    }
    expect(t.core.stopped.list()).toEqual(["playing"]);
    await t.env.advance(5_000);
    expect(t.core.stopped.list()).toEqual(["playing"]);
    await t.env.advance(5_000);
    expect(t.core.stopped.list()).toEqual([]);
  });

  it("never brings back a shelf stopped for its size", async () => {
    const { t } = await burst(10, 100);
    t.live.refresh("playing");
    t.library.replace(
      Array.from({ length: 150_000 }, (_, i) => ({ appId: i + 1, name: "Birch Hollow" })),
    );
    await t.env.advance(10);
    expect(t.live.current("playing")?.state).toBe("error");
    const held = t.count("playing");
    await t.env.advance(60_000);
    expect(t.core.stopped.list()).toEqual(["playing"]);
    expect(t.count("playing")).toBe(held);
  });
});
