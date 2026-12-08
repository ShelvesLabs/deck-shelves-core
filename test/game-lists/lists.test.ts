import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import {
  DEVICE_ID_KEY,
  gameLists,
  HISTORY_KEY,
  HISTORY_KEYS_KEY,
  type ListId,
} from "../../src/game-lists/lists";
import type { AppEvent, LibraryApp } from "../../src/ports";
import { defaultSettings, migrate, type SettingsDocument } from "../../src/settings/model";
import { stamp } from "../../src/settings/stamp";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

// A store that stamps each save as the real one does and tells its listeners.
function fakeStore(env: { clock: { now(): number } }, deviceId: () => string, initial: Doc = {}) {
  let doc = { ...migrate(defaultSettings()), ...initial } as Doc;
  const listeners = new Set<(d: SettingsDocument) => void>();
  const saves: Doc[] = [];
  return {
    saves,
    current: () => doc as SettingsDocument,
    async save(next: SettingsDocument) {
      doc = stamp(doc, next as Doc, env.clock.now(), deviceId());
      saves.push(doc);
      for (const l of [...listeners]) l(doc as SettingsDocument);
      return true;
    },
    subscribe(l: (d: SettingsDocument) => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    replace(next: Doc) {
      doc = { ...doc, ...next };
      for (const l of [...listeners]) l(doc as SettingsDocument);
    },
  };
}

function start(initial: Doc = {}, storage = memoryStorage()) {
  const env = manualEnvironment(1_000_000);
  let id = () => "";
  const store = fakeStore(env, () => id(), initial);
  const events = new Set<(e: AppEvent) => void>();
  let account = "a";
  const accountListeners = new Set<() => void>();
  const lists = gameLists({
    store,
    storage,
    environment: { ...env, random: () => 0.5 },
    appEvents: {
      subscribe(l) {
        events.add(l);
        return () => events.delete(l);
      },
    },
    account: {
      current: () => account,
      subscribe(l) {
        accountListeners.add(l);
        return () => accountListeners.delete(l);
      },
    },
  });
  id = lists.deviceId;
  const heard: ListId[][] = [];
  lists.subscribe((l) => heard.push([...l]));
  return {
    env,
    store,
    storage,
    lists,
    heard,
    launch(appId: number) {
      for (const l of [...events]) l({ kind: "start", at: 0, appId });
    },
    switchAccount(next: string) {
      account = next;
      for (const l of [...accountListeners]) l();
    },
  };
}

interface Records {
  pinned: number[];
  history: number[];
  temporaryQueue: number[];
}

const tombstones = (doc: Doc) => doc.syncTombstones as Record<string, number>;
const appIds = (entries: Doc[] | undefined) => (entries ?? []).map((e) => e.appId);

describe("game lists", () => {
  it("keeps a device id, and replaces a malformed one", async () => {
    const fresh = start();
    await fresh.lists.ready;
    expect(fresh.lists.deviceId()).toBe("8888888888888888");
    expect(fresh.storage.entries.get(DEVICE_ID_KEY)).toBe("8888888888888888");
    const bad = start({}, memoryStorage({ [DEVICE_ID_KEY]: "XYZ" }));
    await bad.lists.ready;
    expect(bad.lists.deviceId()).toBe("8888888888888888");
    const kept = start({}, memoryStorage({ [DEVICE_ID_KEY]: "0123456789abcdef" }));
    await kept.lists.ready;
    expect(kept.lists.deviceId()).toBe("0123456789abcdef");
  });

  it("ranks new pins last and moves between, first and last", async () => {
    const t = start();
    for (const app of [10, 20, 30]) await t.lists.pin(app);
    const ranks = () => (t.store.current().pinnedGames ?? []).map((e) => [e.appId, e.rank]);
    expect(ranks()).toEqual([
      [10, 1],
      [20, 2],
      [30, 3],
    ]);
    await t.lists.move("pinned", 30, 1);
    expect(ranks()).toEqual([
      [10, 1],
      [30, 1.5],
      [20, 2],
    ]);
    await t.lists.move("pinned", 20, 0);
    expect(ranks()[0]).toEqual([20, 0]);
    await t.lists.move("pinned", 20, 9);
    expect(ranks().at(-1)).toEqual([20, 2.5]);
  });

  it("renumbers the list when no rank lies between the neighbours", async () => {
    const entry = (appId: number, rank: number) => ({
      id: `pin:${appId}`,
      appId,
      rank,
      updatedAt: 5,
      deviceId: "00000000000000aa",
    });
    const t = start({ pinnedGames: [entry(1, 1), entry(2, 1), entry(3, 2)] });
    await t.lists.move("pinned", 3, 1);
    const pinned = t.store.current().pinnedGames ?? [];
    expect(pinned.map((e) => [e.appId, e.rank])).toEqual([
      [1, 1],
      [3, 1.5],
      [2, 2],
    ]);
    // The first entry keeps its rank, and so its stamp.
    expect(pinned.map((e) => e.updatedAt)).toEqual([5, 1_000_000, 1_000_000]);
  });

  it("stamps past the entry's own stamp and its tombstone", async () => {
    const t = start({
      pinnedGames: [
        { id: "pin:1", appId: 1, rank: 1, updatedAt: 2_000_000, deviceId: "00000000000000aa" },
      ],
      syncTombstones: { "pin:2": 2_500_000 },
    });
    await t.lists.pin(2);
    await t.lists.move("pinned", 2, 0);
    const pinned = t.store.current().pinnedGames ?? [];
    expect(pinned.find((e) => e.appId === 2)?.updatedAt).toBe(2_500_002);
    expect(pinned.find((e) => e.appId === 2)?.deviceId).toBe(t.lists.deviceId());
  });

  it("pins, unpins with a tombstone and saves nothing for a no-op", async () => {
    const t = start();
    await t.lists.pin(1);
    await t.lists.pin(2);
    expect(await t.lists.pin(2)).toBe("unchanged");
    await t.lists.unpin(1);
    expect(appIds(t.store.current().pinnedGames as unknown as Doc[])).toEqual([2]);
    expect(tombstones(t.store.current())["pin:1"]).toBeGreaterThan(0);
    expect(await t.lists.unpin(1)).toBe("unchanged");
    expect(await t.lists.pin(0)).toBe("unchanged");
    expect(t.store.saves).toHaveLength(3);
  });

  it("takes a launched game off both queues and puts it first in the history", async () => {
    const t = start();
    await t.lists.queue(5);
    await t.lists.queue(6);
    t.lists.queueForSession(6);
    t.lists.queueForSession(7);
    t.launch(6);
    await t.env.advance(0);
    expect(t.lists.list("temporary_queue_source")).toEqual([5]);
    expect(t.lists.list("session_queue_source")).toEqual([7]);
    expect(t.lists.list("history_source")).toEqual([6]);
    expect(tombstones(t.store.current())["queue:6"]).toBeGreaterThan(0);
    t.switchAccount("b");
    await t.env.advance(0);
    expect(t.lists.list("session_queue_source")).toEqual([]);
  });

  it("keeps a history of 100, most recent first, per account", async () => {
    const t = start(
      {},
      memoryStorage({ [`${HISTORY_KEY}:a`]: Array.from({ length: 100 }, (_, i) => i + 1) }),
    );
    await t.lists.ready;
    await t.lists.noteLaunch(50);
    expect(t.lists.list("history_source")?.slice(0, 2)).toEqual([50, 1]);
    await t.lists.noteLaunch(500);
    const history = t.lists.list("history_source") ?? [];
    expect(history).toHaveLength(100);
    expect(history[0]).toBe(500);
    expect(history).not.toContain(100);
    t.switchAccount("b");
    await t.env.advance(0);
    expect(t.lists.list("history_source")).toEqual([]);
    t.switchAccount("a");
    await t.env.advance(0);
    expect(t.lists.list("history_source")?.[0]).toBe(500);
  });

  it("changes the pins at once and reads the history once the account is known", async () => {
    const env = manualEnvironment(1_000_000);
    const storage = memoryStorage({ [`${HISTORY_KEY}:k1`]: [7, 8] });
    let key = "";
    let known = () => {};
    const store = fakeStore(env, () => "0123456789abcdef");
    const lists = gameLists({
      store,
      storage,
      environment: env,
      account: { current: () => key || undefined, subscribe: () => () => {} },
      historyAfter: new Promise<void>((resolve) => {
        known = resolve;
      }),
    });
    const heard: ListId[][] = [];
    lists.subscribe((l) => heard.push([...l]));
    await lists.idRead;
    expect(await lists.pin(3)).toBe("changed");
    expect(lists.list("pinned_games")).toEqual([3]);
    const launched = lists.noteLaunch(9);
    await env.advance(0);
    expect(lists.list("history_source")).toEqual([]);
    key = "k1";
    known();
    await launched;
    expect(lists.list("history_source")).toEqual([9, 7, 8]);
    expect(storage.entries.get(`${HISTORY_KEY}:k1`)).toEqual([9, 7, 8]);
    expect(storage.entries.has(`${HISTORY_KEY}:`)).toBe(false);
    expect(heard).toContainEqual(["history_source"]);
  });

  it("keeps a launch made while another account is read for the account the round settles on", async () => {
    const env = manualEnvironment(1_000_000);
    const storage = memoryStorage({ [`${HISTORY_KEY}:a`]: [1, 2], [`${HISTORY_KEY}:b`]: [3] });
    let key: string | undefined = "a";
    const heard = new Set<() => void>();
    const tellAccount = (next: string | undefined) => {
      key = next;
      for (const l of [...heard]) l();
    };
    const lists = gameLists({
      store: fakeStore(env, () => "0123456789abcdef"),
      storage,
      environment: env,
      account: {
        current: () => key,
        subscribe(l) {
          heard.add(l);
          return () => heard.delete(l);
        },
      },
    });
    await lists.ready;
    tellAccount(undefined);
    const launched = lists.noteLaunch(9);
    await env.advance(0);
    expect(storage.entries.get(`${HISTORY_KEY}:a`)).toEqual([1, 2]);
    tellAccount("b");
    await launched;
    expect(storage.entries.get(`${HISTORY_KEY}:b`)).toEqual([9, 3]);
    expect(storage.entries.get(`${HISTORY_KEY}:a`)).toEqual([1, 2]);
    expect(lists.list("history_source")).toEqual([9, 3]);
  });

  it("forgets every account's history, the one the earlier line's import listed included", async () => {
    const storage = memoryStorage({ [`${HISTORY_KEY}:old`]: [5], [HISTORY_KEYS_KEY]: ["old"] });
    const t = start({}, storage);
    await t.lists.ready;
    await t.lists.noteLaunch(1);
    t.switchAccount("b");
    await t.env.advance(0);
    await t.lists.noteLaunch(2);
    expect(storage.entries.get(HISTORY_KEYS_KEY)).toEqual(["old", "a", "b"]);
    await t.lists.forgetHistory();
    expect([...storage.entries.keys()].filter((k) => k.startsWith("play-history"))).toEqual([]);
    expect(t.lists.list("history_source")).toEqual([]);
    expect(t.heard.at(-1)).toEqual(["history_source"]);
  });

  it("reads a broken history as empty and writes it only with a launch", async () => {
    const t = start({}, memoryStorage({ [`${HISTORY_KEY}:a`]: "not a list" }));
    await t.lists.ready;
    expect(t.lists.list("history_source")).toEqual([]);
    expect(t.storage.calls.filter((c) => c.startsWith("write play"))).toEqual([]);
    await t.lists.noteLaunch(3);
    expect(t.storage.entries.get(`${HISTORY_KEY}:a`)).toEqual([3]);
  });

  it("cleans tags and removes the entry when none are left", async () => {
    const t = start();
    const long = "x".repeat(50);
    await t.lists.setTags(4, [
      "  Story ",
      long,
      "story",
      "Comfort",
      ...Array.from({ length: 25 }, (_, i) => `t${i}`),
    ]);
    const read = t.lists.tagsOf(4);
    expect(read.slice(0, 3)).toEqual(["Story", "x".repeat(40), "Comfort"]);
    expect(read).toHaveLength(20);
    await t.lists.setTags(4, ["  "]);
    expect(t.lists.tagsOf(4)).toEqual([]);
    expect(tombstones(t.store.current())["tags:4"]).toBeGreaterThan(0);
  });

  it("changes nothing past a cap and says so", async () => {
    const pinned = Array.from({ length: 200 }, (_, i) => ({
      id: `pin:${i + 1}`,
      appId: i + 1,
      rank: i + 1,
      updatedAt: 1,
      deviceId: "00000000000000aa",
    }));
    const t = start({ pinnedGames: pinned });
    expect(await t.lists.pin(999)).toBe("full");
    expect(t.store.saves).toHaveLength(0);
  });

  it("tells once which list changed, a document from elsewhere included", async () => {
    const t = start();
    await t.lists.pin(1);
    await t.lists.setTags(1, ["Story"]);
    t.store.replace({
      pinnedGames: [{ id: "pin:9", appId: 9, rank: 1, updatedAt: 1, deviceId: "00000000000000bb" }],
    });
    expect(t.heard).toEqual([["pinned_games"], ["custom_tags"], ["pinned_games"]]);
  });

  it("notes launches only while it runs", async () => {
    const t = start();
    await t.lists.ready;
    t.launch(3);
    await t.env.advance(0);
    t.lists.teardown();
    t.launch(4);
    await t.env.advance(0);
    expect(t.lists.list("history_source")).toEqual([3]);
  });

  it("gives the reference's lists in the sources' order", async () => {
    const earlier = fixture<Records>("results/earlier/device-records.json");
    const t = start({}, memoryStorage({ [`${HISTORY_KEY}:a`]: earlier.history }));
    for (const app of [...earlier.pinned].reverse()) await t.lists.pin(app);
    for (const app of earlier.temporaryQueue) await t.lists.queue(app);
    expect(t.lists.list("pinned_games")).toEqual(earlier.pinned);
    expect(t.lists.list("temporary_queue_source")).toEqual(earlier.temporaryQueue);
    expect(t.lists.list("history_source")).toEqual(earlier.history);
  });

  it("resolves again the shelves on a list that changed", async () => {
    const env = manualEnvironment(1_000_000);
    const store = fakeStore(env, () => "0123456789abcdef");
    const lists = gameLists({ store, environment: env });
    const apps: LibraryApp[] = [1, 2, 3].map((appId) => ({ appId, name: `Game ${appId}` }));
    const shelf = (id: string, source: Doc) => ({ id, name: id, enabled: true, limit: 10, source });
    const document = {
      current: () =>
        ({
          ...store.current(),
          shelves: [
            shelf("pins", { type: "builtin", sourceId: "pinned_games" }),
            shelf("played", { type: "builtin", sourceId: "history_source" }),
            shelf("weekend", { type: "collection", collectionId: "c1" }),
          ],
        }) as unknown as SettingsDocument,
      subscribe: () => () => {},
    };
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary(apps, { collections: [{ id: "c1", name: "Weekend", appIds: [3] }] }),
      document,
      gameLists: lists,
      journal: { records: [], next: 1 },
    });
    const seen: Record<string, number[][]> = {};
    for (const id of ["pins", "played", "weekend"])
      core.live.subscribe(id, (r) => {
        seen[id] = [...(seen[id] ?? []), [...r.ids]];
      });
    await env.advance(0);
    await lists.pin(2);
    await lists.noteLaunch(1);
    await env.advance(0);
    expect(seen.pins).toEqual([[], [2]]);
    expect(seen.played).toEqual([[], [1]]);
    expect(seen.weekend).toEqual([[3]]);
  });
});
