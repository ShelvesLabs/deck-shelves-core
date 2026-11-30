// Live shelves resolve again only when their request or the data they read changes.
import type { DataChange, DataProviderDescriptor } from "@deck-shelves/api";
import type { Result } from "@shelveslabs/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { AppEvent, DeviceReadings, LibraryApp, LibraryList } from "../../src/ports";
import type { DocumentSource } from "../../src/public-api/reads";
import { defaultSettings, migrate } from "../../src/settings/model";
import { ANSWERS_KEY, recipeAnswers } from "../../src/shelves/answers";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", playtimeMinutes: 30, lastPlayed: 1_000 },
  { appId: 2, name: "Birch Hollow", playtimeMinutes: 300, lastPlayed: 3_000 },
  { appId: 3, name: "Copper Tide", playtimeMinutes: 0 },
  { appId: 4, name: "Dawn Relay", playtimeMinutes: 90, lastPlayed: 2_000 },
];

type Doc = Record<string, any>;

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

function start(extra: Doc = {}, storage = memoryStorage()) {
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
  const library = fakeLibrary(APPS, { collections });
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
  const { resolveShelf, resolveSmartShelf } = core.shelves;
  // The live shelves call the activation's resolver, so counting its calls counts resolutions.
  Object.assign(core.shelves, {
    resolveShelf: (s: Doc, o: object) => {
      calls.push(s.id);
      return resolveShelf(s, o);
    },
    resolveSmartShelf: (s: Doc, o: object) => {
      calls.push(s.id);
      return resolveSmartShelf(s, o);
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
    switchAccount(next: string) {
      account = next;
      for (const l of [...accountListeners]) l();
    },
    settle: () => env.advance(0),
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
    await t.env.advance(10);
    t.calls.length = 0;
    tell({ fields: ["acme.a"] });
    await t.env.advance(10);
    // The refill after the notice may resolve once more, to an equal result.
    expect(new Set(t.calls)).toEqual(new Set(["on-a"]));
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

  it("never keeps the answer of the friends recipe", async () => {
    const storage = memoryStorage();
    const t = start({ smartShelves: [smart({ mode: "friends_playing" })] }, storage);
    t.show("picks");
    await t.settle();
    await t.core.teardown();
    expect(storage.entries.get(ANSWERS_KEY)).toBeUndefined();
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
