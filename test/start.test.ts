// The whole start over the kit's fakes: every part of the user's state composed in order, used,
// and torn down with nothing left running.
import { createHash } from "node:crypto";
import type { DataProviderDescriptor, DataQuery } from "@deck-shelves/api";
import type { Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { LAUNCHES } from "../src/history/datasets";
import { type LibraryApp, NetworkError } from "../src/ports";
import type { Registry } from "../src/registry/registry";
import { parseSettings } from "../src/settings/model";
import { startCore } from "../src/start";
import { fakeHost } from "./support/host";
import { FILE, kit, started, THURSDAY_3PM } from "./support/kit";
import { fakeLibrary, worldLibrary } from "./support/library";
import { settled } from "./support/settle";
import type { Doc } from "../src/settings/values";

// A plugin's provider of a field that depends on the account, recording what it is asked.
function recordQueries(registry: Registry): DataQuery[] {
  const queries: DataQuery[] = [];
  const provider: DataProviderDescriptor = {
    id: "plugin",
    displayName: "Plugin",
    fields: [
      {
        id: "plugin.mine",
        scope: "game",
        type: "number",
        displayName: "Mine",
        uses: ["filter"],
        dependsOnAccount: true,
      },
    ],
    async resolve(query) {
      queries.push(query);
      return { cells: {}, complete: true };
    },
  };
  registry.register("dataProvider", "plugin", provider);
  return queries;
}

const HOME = parseSettings({
  enabled: true,
  smartShelvesEnabled: true,
  globalDedupeByName: true,
  onlineFeaturesEnabled: true,
  onlineWishlistEnabled: true,
  onlinePriceSortEnabled: true,
  onlinePrivacyAccepted: true,
  shelves: [
    {
      id: "local",
      enabled: true,
      source: {
        type: "filter",
        filter: {
          sort: ["controller_support", "deck_compat"],
          condition: { filter: "multiplayerType", options: { kind: "local" } },
        },
      },
    },
    {
      id: "busy",
      enabled: true,
      source: {
        type: "filter",
        filter: { sort: "recent", condition: { filter: "updatePending" } },
      },
    },
    {
      id: "noMusic",
      enabled: true,
      source: {
        type: "filter",
        filter: {
          sort: "added",
          condition: { filter: "shortcutType", options: { kinds: ["music"] }, negate: true },
        },
      },
    },
    {
      id: "deals",
      enabled: true,
      source: {
        type: "composite",
        combine: "union",
        sources: [{ type: "store" }, { type: "wishlist", excludeOwned: true }],
      },
      sort: ["discount_high", "original_price_high"],
    },
  ],
  smartShelves: [{ id: "friends", enabled: true, mode: "friends_playing", sort: "recent" }],
}).document;

// A library past the broker's cap of cells, with a digest and a network that answer later and a
// wished game outside the library.
function bigHome() {
  const k = kit();
  const env = k.bindings.environment;
  const later = <T>(ms: number, value: () => T | Promise<T>) =>
    new Promise<T>((resolve) => env.timers.set(ms, () => resolve(value())));
  const base = worldLibrary().apps();
  const apps = Array.from({ length: 2500 }, (_, i) => ({
    ...base[i % base.length],
    appId: 100_000 + i,
    name: `App ${i}`,
  }));
  const library = fakeLibrary(apps);
  const bindings = {
    ...k.bindings,
    library,
    environment: {
      ...env,
      digest: (text: string) => later(40, () => createHash("sha256").update(text).digest("hex")),
    },
    backend: {
      ...k.bindings.backend,
      call: (method: string, args?: Record<string, unknown>) =>
        method === "get_settings"
          ? Promise.resolve({ ok: true, state: HOME, rev: 1 })
          : k.bindings.backend.call(method, args),
    },
    network: {
      request: () => later(300, () => Promise.reject(new NetworkError("failed"))),
      wishlist: () => later(300, () => [100_001, 777]),
    },
  };
  return { env: k.env, library, start: startCore(bindings, { host: fakeHost() }) };
}

// A shelf's results over a library that says it is loaded with no app, and lists `later` 2 s on.
async function statesOver(later: LibraryApp[] | undefined) {
  const k = kit();
  const library = fakeLibrary([], {}, true);
  const start = startCore({ ...k.bindings, library }, { host: fakeHost() });
  const states: string[] = [];
  start.activation?.live.subscribe("installed", (r) =>
    states.push(`${r.state} ${r.ids.join(",")}`),
  );
  await k.env.advance(2_000);
  if (later) library.replace(later);
  await k.env.advance(10_000);
  await start.teardown();
  return states;
}

describe("the whole start", () => {
  it("starts the user's state in order and uses it through one document", async () => {
    const s = await started();
    const { features } = s;
    const lists = await features.gameLists;
    // The earlier line's pinned games reached the lists, the newest first as its source showed them.
    expect(lists.list("pinned_games")).toEqual([10, 30]);
    // The account settled before the sync looked at the cloud.
    expect(features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    // The Home shows the smart shelf in its hours and turns at five.
    expect([...features.home.smartShown()]).toEqual(["office"]);
    expect(features.home.order().map((r) => r.id)).toEqual(["office", "installed"]);
    // A trigger on the rules: charging applies the profile.
    await s.setReadings({ charging: true });
    await settled(s.env, Promise.resolve());
    expect(features.store.current()?.activeProfileName).toBe("Charging");
    expect(features.store.current()?.hideRecents).toBe(true);
    await s.setReadings({ charging: false });
    expect(features.store.current()?.activeProfileName).toBeUndefined();
    // A command reaches the live shelf as its event.
    const results: Result[] = [];
    s.activation.live.subscribe("installed", (r) => results.push(r));
    await s.env.advance(0);
    expect(results.at(-1)?.ids).toEqual([10, 30]);
    await features.commands.change("installed", {
      source: { type: "filter", filter: { condition: { filter: "installed", negate: true } } },
    });
    await s.env.advance(0);
    expect(results.at(-1)?.ids).toEqual([20]);
    // The panel's notice follows the mount failures and the last update check.
    expect(features.notice.current()).toBeUndefined();
    features.mounts.report("home", true);
    expect([features.notice.current(), features.notice.marked()]).toEqual(["error", true]);
    features.mounts.report("home", false);
    features.updates.remember({
      hasUpdate: true,
      currentVersion: "3.5.0",
      latestVersion: "3.5.1",
      releaseUrl: null,
      checkedAt: THURSDAY_3PM,
    });
    expect(features.notice.current()).toBe("update");
    // The hour turns the smart shelf off.
    await s.env.advance(2 * 3_600_000);
    expect([...features.home.smartShown()]).toEqual([]);

    await s.start.teardown();
    expect(s.env.pending).toBe(0);
    expect(s.listening()).toBe(0);
    expect(s.activation.registry.owned("core")).toEqual([]);
    expect(await features.store.save(FILE)).toBe(false);
  });

  it("releases what the place gave in the turn of the teardown, and keeps the last launch", async () => {
    const s = await started();
    s.features.history.cardLaunched(10, "installed");
    const ended = s.start.teardown();
    expect([s.env.pending, s.listening()]).toEqual([0, 0]);
    await ended;
    const kept = [...s.bindings.storage.entries.keys()];
    expect(kept.some((key) => key.startsWith(`history-v1/${LAUNCHES.id}:`))).toBe(true);
  });

  it("waits for an integration's unmount with no listener of the place held", async () => {
    const k = kit();
    const host = fakeHost();
    const start = startCore(k.bindings, { host });
    await settled(k.env, start.features?.started ?? Promise.resolve(), 1_000);
    let unmounted = () => {};
    const slow = new Promise<void>((resolve) => {
      unmounted = resolve;
    });
    host.deckShelves?.register({
      name: "slow",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount() {},
      onUnmount: () => slow,
    });
    await k.env.advance(0);
    let ended = false;
    const teardown = start.teardown().then(() => {
      ended = true;
    });
    expect(k.listening()).toBe(0);
    await k.env.advance(0);
    expect(ended).toBe(false);
    unmounted();
    await teardown;
    expect(k.env.pending).toBe(0);
  });

  it("keeps a line in its log once every part started", async () => {
    const s = await started();
    await s.env.advance(0);
    const lines = s.start.log.current().filter((e) => e.message === "start: every part started");
    expect(lines).toMatchObject([{ level: "info" }]);
  });

  it("gives the lists and runs the triggers before the account settles", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    const features = start.features;
    if (!features) throw new Error("no features");
    const lists = await settled(k.env, features.gameLists);
    // The account needs two equal readings 5 s apart; nothing below waited for it.
    expect(features.accounts.currentKey()).toBeUndefined();
    expect(lists.list("pinned_games")).toEqual([10, 30]);
    expect(await lists.pin(20)).toBe("changed");
    await k.setReadings({ charging: true });
    await k.env.advance(0);
    expect(features.store.current()?.activeProfileName).toBe("Charging");
    expect(features.accounts.currentKey()).toBeUndefined();
    await settled(k.env, features.started, 1_000);
    expect(features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    await start.teardown();
    expect(k.env.pending).toBe(0);
  });

  it("knows no account from another's sign-in until its round settles, and drops the old account's results", async () => {
    const s = await started();
    const key = s.features.accounts.currentKey();
    const results: Result[] = [];
    s.activation.live.subscribe("installed", (r) => results.push(r));
    await s.env.advance(0);
    const before = results.length;
    s.switchAccount("76561190000000002");
    await s.env.advance(0);
    expect(s.features.accounts.currentKey()).toBeUndefined();
    expect(results.length).toBeGreaterThan(before);
    expect(results.at(-1)?.ids).toEqual([10, 30]);
    await settled(s.env, s.features.accounts.settled(), 1_000);
    expect(s.features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    expect(s.features.accounts.currentKey()).not.toBe(key);
    await s.start.teardown();
    expect(s.env.pending).toBe(0);
    expect(s.listening()).toBe(0);
  });

  it("keeps the recipes' answers under the key and tells a provider its own value, never the account id", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    const { activation, features } = start;
    if (!activation || !features) throw new Error("not started");
    const queries = recordQueries(activation.registry);
    const ask = () =>
      settled(
        k.env,
        activation.broker.snapshot({ scope: "game", entities: ["10"], fields: ["plugin.mine"] }),
      );
    await ask();
    await settled(k.env, features.started, 1_000);
    await ask();
    activation.live.subscribe("office", () => {});
    await k.env.advance(0);
    await k.env.advance(0);
    const key = features.accounts.currentKey() ?? "";
    const [first, ...after] = queries.map((q) => q.account);
    expect(first).toBeNull();
    expect(new Set(after).size).toBe(1);
    expect(after[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(after[0]).not.toBe(key);
    const stored = JSON.stringify([...k.bindings.storage.entries]);
    expect(stored).not.toContain("76561190000000001");
    expect(JSON.stringify(k.bindings.storage.entries.get("smart-answers-v2"))).toContain(key);
    await start.teardown();
  });

  it("gives no account to the shelves or the providers without a backend", async () => {
    const k = kit();
    const start = startCore({ ...k.bindings, backend: undefined }, { host: fakeHost() });
    const activation = start.activation;
    if (!activation) throw new Error("not started");
    const queries = recordQueries(activation.registry);
    await k.env.advance(30_000);
    await settled(
      k.env,
      activation.broker.snapshot({ scope: "game", entities: ["10"], fields: ["plugin.mine"] }),
    );
    expect(queries.map((q) => q.account)).toEqual([null]);
    await start.teardown();
  });

  it("exports and resets this line's records and every account's history, keeping the account's, the device id, the earlier marks and the earlier line's copy", async () => {
    const s = await started();
    const storage = s.bindings.storage;
    const key = s.features.accounts.currentKey();
    await storage.write("smart-answers-v2", []);
    await storage.write("trigger-baseline-v1", { name: "x", settings: {} });
    await storage.write(`play-history-v1:${key}`, [10]);
    await storage.write("play-history-v1:bbbbbbbbbbbbbbbb", [20]);
    await storage.write("play-history-keys-v1", [key, "bbbbbbbbbbbbbbbb"]);
    await storage.write("descriptions-v1:en", [[10, "A game"]]);
    s.features.mounts.report("recents", true);
    expect(await s.features.exportAndReset("/full/disk.json")).toBe(false);
    expect(storage.entries.has("smart-answers-v2")).toBe(true);
    expect(await s.features.exportAndReset("/home/user/Downloads/all.json")).toBe(true);
    // The save after the reset writes the cache and its result again, as the 3.x reset did.
    expect([...storage.entries.keys()].sort()).toEqual([
      "account-v1",
      "device-id-v1",
      "earlier-import-v1",
      "history-migrated-v1",
      "history-v1/",
      "history-v1/ds.earlier",
      "settings-cache-v1",
      "settings-last-save-ok",
    ]);
    const doc = s.features.store.current() as Doc;
    expect(doc.shelves).toEqual([]);
    expect(doc.showcasePanCards).toBe(false);
    expect(doc.accountSettings).toEqual((FILE as Doc).accountSettings);
    expect(s.features.notice.current()).toBeUndefined();
    await s.start.teardown();
  });

  it("resolves the Home's shelves over a loaded library that tells a change only during the start", async () => {
    const { env, library, start } = bigHome();
    const live = start.activation?.live;
    if (!start.features || !live) throw new Error("no features");
    const ids = ["local", "busy", "noMusic", "deals", "friends"];
    await env.advance(300);
    for (const id of ids) live.subscribe(id, () => {});
    // The change comes just before the account is known.
    await env.advance(4_450);
    library.change();
    await settled(env, start.features.started, 100);
    await env.advance(10_000);
    expect(ids.filter((id) => live.current(id)?.state === "loading")).toEqual([]);
    await start.teardown();
  });

  it("resolves a shelf that reads nothing of the account once, while the account becomes known", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    const { activation, features } = start;
    if (!activation || !features) throw new Error("not started");
    const resolved: string[] = [];
    const resolve = activation.shelves.resolve;
    Object.assign(activation.shelves, {
      resolve: (...args: Parameters<typeof resolve>) => {
        resolved.push(args[0].id);
        return resolve(...args);
      },
    });
    activation.live.subscribe("installed", () => {});
    activation.live.subscribe("office", () => {});
    await settled(k.env, features.started, 1_000);
    await k.env.advance(10_000);
    expect(features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    expect(resolved.filter((id) => id === "installed")).toHaveLength(1);
    expect(resolved.filter((id) => id === "office")).toHaveLength(2);
    expect(activation.live.current("installed")?.ids).toEqual([10, 30]);
    await start.teardown();
  });

  it("resolves nothing when the library tells a change that moved nothing", async () => {
    const s = await started();
    const resolve = s.activation.shelves.resolve;
    let resolved = 0;
    Object.assign(s.activation.shelves, {
      resolve: (...args: Parameters<typeof resolve>) => {
        resolved += 1;
        return resolve(...args);
      },
    });
    s.activation.live.subscribe("installed", () => {});
    await s.env.advance(1_000);
    const shown = resolved;
    s.library.change();
    await s.env.advance(1_000);
    expect(resolved).toBe(shown);
    s.library.replace(s.library.apps().map((a) => ({ ...a, installed: !a.installed })));
    await s.env.advance(1_000);
    expect(resolved).toBe(shown + 1);
    expect(s.activation.live.current("installed")?.ids).toEqual([20]);
    await s.start.teardown();
  });

  it("resolves each shelf once at the start through notices of apps whose listing did not move", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    const { activation, features } = start;
    if (!activation || !features) throw new Error("not started");
    const resolved: string[] = [];
    const resolve = activation.shelves.resolve;
    Object.assign(activation.shelves, {
      resolve: (...args: Parameters<typeof resolve>) => {
        resolved.push(args[0].id);
        return resolve(...args);
      },
    });
    activation.live.subscribe("installed", () => {});
    activation.live.subscribe("office", () => {});
    const ids = k.bindings.library.apps().map((a) => a.appId);
    for (let second = 0; second < 10; second += 1) {
      k.bindings.library.change(ids);
      await k.env.advance(1_000);
    }
    await settled(k.env, features.started, 1_000);
    expect(resolved.filter((id) => id === "installed")).toHaveLength(1);
    expect(resolved.filter((id) => id === "office")).toHaveLength(2);
    await start.teardown();
  });

  it("keeps the shelves loading while a loaded library lists no app yet, and reads one with none as empty 10 s on", async () => {
    expect(await statesOver([{ appId: 10, name: "Alpha", kind: "game", installed: true }])).toEqual(
      ["loading ", "ready 10"],
    );
    expect(await statesOver(undefined)).toEqual(["loading ", "empty "]);
  });

  it("starts the user's state and the screens with a backend and no library", async () => {
    const k = kit();
    let drawn = 0;
    const start = startCore(
      { ...k.bindings, library: undefined },
      {
        host: fakeHost(),
        screens: () => {
          drawn += 1;
          return () => {};
        },
      },
    );
    const features = start.features;
    if (!features || !start.activation) throw new Error("no features");
    await settled(k.env, features.started, 1_000);
    expect(drawn).toBe(1);
    expect(start.diagnostics().unavailable).toContain("library");
    const shelf = { id: "all", title: "All", source: { type: "filter", filter: {} } };
    const { ids } = await settled(k.env, start.activation.shelves.resolveShelf(shelf));
    expect(ids).toEqual([]);
    await start.teardown();
    expect(k.env.pending).toBe(0);
  });

  it("starts from the file when every read of the place's storage fails", async () => {
    const k = kit();
    k.bindings.storage.read = () => Promise.reject(new Error("unavailable"));
    const start = startCore(k.bindings, { host: fakeHost() });
    const features = start.features;
    if (!features) throw new Error("no features");
    await settled(k.env, features.started, 1_000);
    expect(features.store.current()?.shelves).toEqual(FILE.shelves);
    expect((await features.gameLists).list("pinned_games")).toEqual([10, 30]);
    await start.teardown();
  });

  it("starts only the domain without a backend", async () => {
    const k = kit();
    const start = startCore({ ...k.bindings, backend: undefined }, { host: fakeHost() });
    expect(start.activation).toBeDefined();
    expect(start.features).toBeUndefined();
    await start.teardown();
    expect(k.env.pending).toBe(0);
  });
});
