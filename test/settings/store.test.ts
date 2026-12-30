import { describe, expect, it } from "vitest";
import { BackendError } from "../../src/ports";
import { manualEnvironment, memoryStorage, recordingLog, scriptedBackend } from "../support/fakes";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import {
  CACHE_KEY,
  createSettingsStore,
  FIXTURE_TAG,
  LAST_SAVE_KEY,
} from "../../src/settings/store";
import type { Doc } from "../../src/settings/values";

const DEVICE = "00000000000000aa";
const doc = (fields: Doc): Doc => parseSettings(fields).document as Doc;
const FILE = doc({ enabled: true, globalLogoSize: 120 });

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Given {
  storage?: Record<string, unknown>;
  read?: () => unknown;
  acting?: boolean;
  fixtureBuild?: boolean;
}

function harness(given: Given = {}) {
  const environment = manualEnvironment(10_000_000);
  const storage = memoryStorage(given.storage);
  const written: Doc[] = [];
  const backend = scriptedBackend({
    get_settings: given.read ?? (() => FILE),
    set_settings: ({ settings }) => {
      written.push(settings as Doc);
      return true;
    },
    was_settings_recovered: () => true,
  });
  const log = recordingLog();
  const store = createSettingsStore({
    backend,
    storage,
    environment,
    log,
    isActingCopy: () => given.acting ?? true,
    deviceId: () => DEVICE,
    fixtureBuild: given.fixtureBuild,
  });
  const shown: SettingsDocument[] = [];
  store.subscribe((next) => shown.push(next));
  const calls = (method: string) => backend.calls.filter((call) => call.method === method);
  return { store, storage, backend, environment, log, written, shown, calls };
}

describe("settings store", () => {
  it("shows the cache at once, else the file, else stand-in defaults", async () => {
    const cached = harness({ storage: { [CACHE_KEY]: doc({ enabled: true }) } });
    const started = cached.store.start();
    await cached.environment.advance(0);
    expect(cached.shown[0]?.enabled).toBe(true);
    await started;
    expect(cached.calls("get_settings")).toHaveLength(1);
    expect(cached.store.current()?.globalLogoSize).toBe(120);

    const fresh = harness();
    await fresh.store.start();
    expect(fresh.store.current()?.globalLogoSize).toBe(120);

    const failing = harness({
      read: () => {
        throw new BackendError("failed");
      },
    });
    await failing.store.start();
    expect(failing.store.current()?.enabled).toBe(false);
    expect(failing.store.current()).not.toHaveProperty("schemaVersion");
    expect(failing.storage.entries.has(CACHE_KEY)).toBe(false);
    expect(failing.written).toEqual([]);
  });

  it("reads the file when its own cache read fails", async () => {
    const h = harness();
    h.storage.read = () => Promise.reject(new Error("unavailable"));
    await h.store.start();
    expect(h.calls("get_settings")).toHaveLength(1);
    expect(h.store.current()?.globalLogoSize).toBe(120);
  });

  it("reads the file when its own cache read throws", async () => {
    const h = harness();
    h.storage.read = () => {
      throw new Error("unavailable");
    };
    await h.store.start();
    expect(h.calls("get_settings")).toHaveLength(1);
    expect(h.store.current()?.globalLogoSize).toBe(120);
  });

  it("reads the file when its own cache read does not answer", async () => {
    const h = harness();
    h.storage.read = () => new Promise(() => {});
    const started = h.store.start();
    await h.environment.advance(1_999);
    expect(h.calls("get_settings")).toHaveLength(0);
    await h.environment.advance(1);
    await started;
    expect(h.calls("get_settings")).toHaveLength(1);
    expect(h.store.current()?.globalLogoSize).toBe(120);
  });

  it("marks the file read once, without a change for an equal document", async () => {
    const h = harness({ storage: { [CACHE_KEY]: FILE } });
    let heard = 0;
    h.store.onFileRead(() => {
      heard += 1;
    });
    await h.store.start();
    expect(h.store.fileRead()).toBe(true);
    expect(heard).toBe(1);
    expect(h.shown).toHaveLength(1);
  });

  it("lays early saves over the file and writes them once", async () => {
    const answer = deferred<unknown>();
    const h = harness({
      storage: { [CACHE_KEY]: doc({ enabled: false }) },
      read: () => answer.promise,
    });
    void h.store.start();
    await h.environment.advance(0);
    let answered = false;
    h.store.subscribe((next) => {
      if (!answered && next.hideRecents === true) {
        answered = true;
        void listenerSave.push(h.store.save({ ...next, hideHomeTabs: true }));
      }
    });
    const listenerSave: Promise<boolean>[] = [];
    const first = h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    answer.resolve(FILE);
    await h.environment.advance(0);
    expect(await first).toBe(true);
    expect(await listenerSave[0]).toBe(true);
    expect(h.written).toHaveLength(1);
    expect(h.written[0]).toMatchObject({
      globalLogoSize: 120,
      hideRecents: true,
      hideHomeTabs: true,
    });
    expect(h.store.current()).toMatchObject({
      globalLogoSize: 120,
      hideRecents: true,
      hideHomeTabs: true,
    });
  });

  it("writes the shown document when the file does not answer in 10 s", async () => {
    const h = harness({ read: () => new Promise(() => {}) });
    void h.store.start();
    await h.environment.advance(100);
    const saved = h.store.save({ ...(h.store.current() ?? doc({})), hideRecents: true });
    await h.environment.advance(9_000);
    expect(h.written).toHaveLength(0);
    await h.environment.advance(1_000);
    expect(h.store.fileRead()).toBe(true);
    expect(await saved).toBe(true);
    expect(h.written).toHaveLength(1);
  });

  it("drops a read overtaken by another, and one the user's edit overtook", async () => {
    const reads: ReturnType<typeof deferred<unknown>>[] = [];
    const h = harness({
      read: () => {
        const read = deferred<unknown>();
        reads.push(read);
        return read.promise;
      },
    });
    const answer = async (index: number, fields: Doc) => {
      await h.environment.advance(0);
      reads[index]?.resolve(doc({ enabled: true, ...fields }));
      await h.environment.advance(0);
    };
    void h.store.start();
    await answer(0, { globalLogoSize: 120 });
    void h.store.refresh();
    void h.store.refresh();
    await answer(2, { globalLogoSize: 150 });
    await answer(1, { globalLogoSize: 90 });
    expect(h.store.current()?.globalLogoSize).toBe(150);
    void h.store.refresh();
    await h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    await answer(3, { globalLogoSize: 60 });
    expect(h.store.current()).toMatchObject({ globalLogoSize: 150, hideRecents: true });
  });

  it("takes no differing read while the last save is unconfirmed", async () => {
    const h = harness();
    await h.store.start();
    const release = h.backend.hold();
    const saving = h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    const reading = h.store.refresh();
    release();
    await Promise.all([saving, reading]);
    expect(h.store.current()?.hideRecents).toBe(true);
  });

  it("keeps a fixture build away from the backend and tags its cache", async () => {
    const fixture = harness({ fixtureBuild: true });
    await fixture.store.start();
    expect(
      await fixture.store.save({ ...(fixture.store.current() as Doc), hideRecents: true }),
    ).toBe(true);
    expect(fixture.written).toEqual([]);
    await fixture.environment.advance(0);
    expect((fixture.storage.entries.get(CACHE_KEY) as Doc)[FIXTURE_TAG]).toBe(true);

    const normal = harness({ storage: { [CACHE_KEY]: fixture.storage.entries.get(CACHE_KEY) } });
    await normal.store.start();
    expect(normal.shown.every((shown) => !(FIXTURE_TAG in shown))).toBe(true);
    const tagged = harness({ read: () => ({ ...FILE, [FIXTURE_TAG]: true }) });
    await tagged.store.start();
    expect(tagged.store.current()).not.toHaveProperty(FIXTURE_TAG);
  });

  it("coalesces saves behind the one in flight and carries the snapshot asked for", async () => {
    const h = harness();
    await h.store.start();
    const release = h.backend.hold();
    const base = h.store.current() as Doc;
    const saves = [1, 2, 3, 4, 5].map((n) => {
      if (n === 3) h.store.requestSnapshot("profile");
      return h.store.save({ ...base, smartSurpriseMeCount: n });
    });
    release();
    expect(await Promise.all(saves)).toEqual([true, true, true, true, true]);
    const sets = h.calls("set_settings");
    expect(sets.map((call) => (call.args.settings as Doc).smartSurpriseMeCount)).toEqual([1, 5]);
    expect(sets.map((call) => call.args.snapshot)).toEqual([undefined, "profile"]);
  });

  it("stamps a user's save and keeps another device's clocks", async () => {
    const h = harness();
    await h.store.start();
    const shelf = { id: "s", title: "S", source: { type: "tab", tab: "all" }, updatedAt: 3 };
    await h.store.save(
      { ...(h.store.current() as Doc), shelves: [shelf] },
      { fromAnotherDevice: true },
    );
    expect((h.written[0].shelves as Doc[])[0].updatedAt).toBe(3);
    await h.store.save({ ...(h.store.current() as Doc), shelves: [{ ...shelf, title: "T" }] });
    expect((h.written[1].shelves as Doc[])[0].updatedAt).toBe(h.environment.clock.now());
  });

  it("settles false when the backend fails or takes 8 s, and keeps that", async () => {
    const h = harness();
    await h.store.start();
    h.backend.hold();
    const slow = h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    await h.environment.advance(8_000);
    expect(await slow).toBe(false);
    expect(h.storage.entries.get(LAST_SAVE_KEY)).toBe(false);
  });

  it("numbers its writes, so the backend can refuse one it gave up on", async () => {
    const h = harness();
    await h.store.start();
    const release = h.backend.hold();
    const first = h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    await h.environment.advance(8_000);
    expect(await first).toBe(false);
    const second = h.store.save({ ...(h.store.current() as Doc), hideRecents: false });
    release();
    expect(await second).toBe(true);
    const [early, late] = h.calls("set_settings").map((call) => call.args.origin as Doc);
    expect([early?.order, late?.order]).toEqual([1, 2]);
    expect(late?.session).toBe(early?.session);
    expect(String(early?.session)).not.toBe("");
    expect(h.store.current()?.hideRecents).toBe(false);
    expect(h.storage.entries.get(LAST_SAVE_KEY)).toBe(true);
  });

  it("saves the cache again at start after a failed last save", async () => {
    const cached = doc({ enabled: true, hideRecents: true });
    const h = harness({ storage: { [CACHE_KEY]: cached, [LAST_SAVE_KEY]: false } });
    const release = h.backend.hold();
    const started = h.store.start();
    await h.environment.advance(0);
    expect(h.store.fileRead()).toBe(true);
    expect(h.calls("set_settings")).toHaveLength(1);
    release();
    await started;
    expect(h.store.current()?.hideRecents).toBe(true);
    expect(h.storage.entries.get(LAST_SAVE_KEY)).toBe(true);
  });

  it("shows and confirms the saves of a copy that stands down, without the backend", async () => {
    const h = harness({ acting: false });
    await h.store.start();
    expect(await h.store.save({ ...(h.store.current() as Doc), hideRecents: true })).toBe(true);
    expect(h.store.current()?.hideRecents).toBe(true);
    expect(h.calls("set_settings")).toEqual([]);
  });

  it("notifies changes only, past a listener that throws, until unsubscribed", async () => {
    const h = harness();
    await h.store.start();
    const heard: SettingsDocument[] = [];
    h.store.subscribe(() => {
      throw new Error("listener");
    });
    const stop = h.store.subscribe((next) => heard.push(next));
    expect(heard).toHaveLength(1);
    await h.store.save(h.store.current() as Doc);
    expect(heard).toHaveLength(1);
    await h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    expect(heard).toHaveLength(2);
    expect((h.storage.entries.get(CACHE_KEY) as Doc).hideRecents).toBe(true);
    stop();
    await h.store.save({ ...(h.store.current() as Doc), hideRecents: false });
    expect(heard).toHaveLength(2);
    expect(h.log.entries.some((entry) => entry.message.includes("listener failed"))).toBe(true);
  });

  it("reads and writes no record of the earlier line", async () => {
    const earlier = {
      "deck-shelves-settings-cache-v3": { enabled: true },
      "deck-shelves-last-save-ok": false,
    };
    const h = harness({ storage: earlier });
    await h.store.start();
    await h.store.save({ ...(h.store.current() as Doc), hideRecents: true });
    expect(h.storage.calls.filter((call) => call.includes("deck-shelves"))).toEqual([]);
    expect(h.storage.calls.every((call) => /settings-(cache-v1|last-save-ok)$/.test(call))).toBe(
      true,
    );
  });

  it("retries a backend that is not ready at 0.5, 1, 2 and 4 s", async () => {
    let attempts = 0;
    const h = harness({
      read: () => {
        attempts += 1;
        if (attempts <= 4) throw new BackendError("not-ready");
        return FILE;
      },
    });
    await h.store.start();
    for (const [wait, seen] of [
      [500, 2],
      [1_000, 3],
      [2_000, 4],
      [4_000, 5],
    ] as const) {
      await h.environment.advance(wait);
      expect(attempts).toBe(seen);
    }
    expect(h.store.current()?.globalLogoSize).toBe(120);
    const never = harness({
      read: () => {
        throw new BackendError("not-ready");
      },
    });
    await never.store.start();
    await never.environment.advance(120_000);
    expect(never.calls("get_settings")).toHaveLength(11);
  });

  it("sends one read for two requests and keeps the early save's 10 s", async () => {
    const h = harness({ read: () => new Promise(() => {}) });
    h.store.readFile();
    h.store.readFile();
    expect(h.calls("get_settings")).toHaveLength(1);
    const saved = h.store.save(doc({ hideRecents: true }));
    await h.environment.advance(9_999);
    expect(h.written).toHaveLength(0);
    await h.environment.advance(1);
    expect(await saved).toBe(true);
  });

  it("asks the backend once whether it recovered the settings", async () => {
    const h = harness();
    expect(await h.store.wasRecovered()).toBe(true);
    expect(await h.store.wasRecovered()).toBe(true);
    expect(h.calls("was_settings_recovered")).toHaveLength(1);
  });
});
