import { describe, expect, it } from "vitest";
import {
  inTurns,
  screensaverPool,
  takeIdleTimeouts,
  type PoolSources,
} from "../../src/home/screensaver";
import type { IdleTimeouts } from "../../src/ports";
import { manualEnvironment } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const ids = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
const shelf = (id: string, games: number[], fields: Doc = {}) => ({
  id,
  enabled: true,
  games,
  ...fields,
});

function sources(doc: Doc, more: Partial<PoolSources> = {}): PoolSources {
  return {
    document: doc,
    resolve: async (s) => (s.games as number[]) ?? [],
    recent: async () => [900, 101],
    recentsShelf: () => undefined,
    ...more,
  };
}

describe("the screensaver's pool", () => {
  it("takes the shelves in turn by groups, each game once", () => {
    expect(inTurns([ids(100, 12), ids(200, 3), ids(300, 8)], 5, 300)).toEqual([
      ...ids(100, 5),
      ...ids(200, 3),
      ...ids(300, 5),
      ...ids(105, 5),
      ...ids(305, 3),
      ...ids(110, 2),
    ]);
    expect(
      inTurns(
        [
          [1, 2, 3],
          [2, 4],
        ],
        2,
        300,
      ),
    ).toEqual([1, 2, 4, 3]);
    expect(inTurns([ids(1, 40)], 5, 7)).toEqual(ids(1, 7));
  });

  it("draws every shelf on and not hidden, then the client's recent games, each once", async () => {
    const doc = {
      screensaverShelfBatchSize: 2,
      shelves: [
        shelf("a", [101, 102, 103]),
        shelf("b", [201], { hidden: true }),
        shelf("c", [301, 302]),
        shelf("d", [401], { enabled: false }),
      ],
    };
    const pool = await screensaverPool(sources(doc));
    expect(pool.map((s) => s.appId)).toEqual([101, 102, 301, 302, 103, 900]);
    expect(pool.every((s) => s.kind === "app")).toBe(true);
  });

  it("takes the recents row's shelf instead of the client's games while the recents are hidden", async () => {
    const doc = { hideRecents: true, shelves: [shelf("a", [101])] };
    const row = shelf("r", [501, 101]);
    expect((await screensaverPool(sources(doc))).map((s) => s.appId)).toEqual([101]);
    const pool = await screensaverPool(sources(doc, { recentsShelf: () => row }));
    expect(pool.map((s) => s.appId)).toEqual([101, 501]);
  });

  it("adds the user's screenshots at the end only with the option, at most 30", async () => {
    const shots = ids(1, 40).map((i) => ({ appId: i, address: `shot:${i}` }));
    const doc = { shelves: [shelf("a", [101])] };
    const without = await screensaverPool(sources(doc, { screenshots: async () => shots }));
    expect(without.map((s) => s.kind)).toEqual(["app", "app"]);
    const withShots = await screensaverPool(
      sources(
        { ...doc, screensaverShelvesIncludeScreenshots: true },
        { screenshots: async () => shots },
      ),
    );
    expect(withShots).toHaveLength(32);
    expect(withShots[2]).toEqual({ kind: "screenshot", appId: 1, address: "shot:1" });
  });

  it("adds two store screenshots of each allowed game after the user's, at most 30", async () => {
    const store = new Map(ids(1, 20).map((i) => [i, [`a:${i}`, `b:${i}`, `c:${i}`]] as const));
    const asked: number[][] = [];
    const more: Partial<PoolSources> = {
      recent: undefined,
      storeScreenshots: async (games) => {
        asked.push([...games]);
        return store;
      },
      screenshotsAllowed: (games) => games.filter((g) => g !== 2),
    };
    const doc = { shelves: [shelf("a", ids(1, 20))], screensaverShelfBatchSize: 20 };
    expect(await screensaverPool(sources(doc, more))).toHaveLength(20);
    const pool = await screensaverPool(
      sources({ ...doc, screensaverOnlineScreenshotsEnabled: true }, more),
    );
    const shots = pool.filter((s) => s.kind === "screenshot");
    expect(shots).toHaveLength(30);
    expect(shots.slice(0, 3)).toEqual([
      { kind: "screenshot", appId: 1, address: "a:1" },
      { kind: "screenshot", appId: 1, address: "b:1" },
      { kind: "screenshot", appId: 3, address: "a:3" },
    ]);
    expect(asked).toEqual([ids(1, 20).filter((g) => g !== 2)]);
    const none = { ...more, screenshotsAllowed: () => [] };
    const off = await screensaverPool(
      sources({ ...doc, screensaverOnlineScreenshotsEnabled: true }, none),
    );
    expect(off.every((s) => s.kind === "app")).toBe(true);
  });

  it("keeps a shelf that fails out", async () => {
    const doc = { shelves: [shelf("a", [101]), shelf("b", [201])] };
    const pool = await screensaverPool(
      sources(doc, {
        resolve: async (s) => {
          if (s.id === "a") throw new Error("down");
          return s.games as number[];
        },
        recent: undefined,
      }),
    );
    expect(pool.map((s) => s.appId)).toEqual([201]);
  });
});

function idleRig(start: Doc, failSaves = false, safe = false) {
  const env = manualEnvironment(0);
  let doc: Doc = { enabled: true, ...start };
  let safeMode = safe;
  const safeHeard = new Set<() => void>();
  const listeners = new Set<() => void>();
  const writes: IdleTimeouts[] = [];
  let client: IdleTimeouts = { onPower: 300, onBattery: 120 };
  const rig = {
    env,
    writes,
    client: () => client,
    doc: () => doc,
    set(next: Doc) {
      doc = { ...doc, ...next };
      for (const l of [...listeners]) l();
    },
    leaveSafeMode() {
      safeMode = false;
      for (const l of [...safeHeard]) l();
    },
    stop: () => {},
  };
  rig.stop = takeIdleTimeouts({
    port: {
      readIdle: async () => client,
      writeIdle: async (timeouts) => {
        writes.push(timeouts);
        client = timeouts;
      },
    },
    document: {
      current: () => doc,
      subscribe(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    save: async (fields) => {
      if (!failSaves) rig.set(fields);
    },
    wait: (ms) => new Promise((done) => env.timers.set(ms, done)),
    held: {
      current: () => safeMode,
      subscribe(l) {
        safeHeard.add(l);
        return () => safeHeard.delete(l);
      },
    },
  });
  return rig;
}

describe("the client's idle timeouts", () => {
  it("are saved and read back before they turn off, and written back when the screensaver goes", async () => {
    const rig = idleRig({ screensaverShelvesEnabled: true });
    await rig.env.advance(1_000);
    expect(rig.doc()).toMatchObject({
      screensaverIdleBackupAcSec: 300,
      screensaverIdleBackupBatterySec: 120,
    });
    expect(rig.writes).toEqual([{ onPower: 0, onBattery: 0 }]);
    rig.set({ screensaverShelvesEnabled: false });
    await rig.env.advance(1_000);
    expect(rig.client()).toEqual({ onPower: 300, onBattery: 120 });
    expect(rig.doc().screensaverIdleBackupAcSec).toBeNull();
    expect(rig.doc().screensaverIdleBackupBatterySec).toBeNull();
  });

  it("stay as they are without a confirmed save, and come back at the teardown", async () => {
    const failing = idleRig({ screensaverShelvesEnabled: true }, true);
    await failing.env.advance(2_000);
    expect(failing.writes).toEqual([]);

    const kept = idleRig({
      screensaverShelvesEnabled: true,
      screensaverIdleBackupAcSec: 600,
      screensaverIdleBackupBatterySec: 60,
    });
    await kept.env.advance(0);
    expect(kept.writes).toEqual([{ onPower: 0, onBattery: 0 }]);
    kept.stop();
    await kept.env.advance(1_000);
    expect(kept.client()).toEqual({ onPower: 600, onBattery: 60 });
  });

  it("come back when the plugin is turned off, and stay off the screensaver in Safe Mode", async () => {
    const rig = idleRig({ screensaverShelvesEnabled: true });
    await rig.env.advance(1_000);
    expect(rig.client()).toEqual({ onPower: 0, onBattery: 0 });
    rig.set({ enabled: false });
    await rig.env.advance(1_000);
    expect(rig.client()).toEqual({ onPower: 300, onBattery: 120 });

    const safe = idleRig({ screensaverShelvesEnabled: true }, false, true);
    await safe.env.advance(1_000);
    expect(safe.writes).toEqual([]);
    safe.leaveSafeMode();
    await safe.env.advance(1_000);
    expect(safe.writes).toEqual([{ onPower: 0, onBattery: 0 }]);
  });

  it("are never touched while the screensaver is off", async () => {
    const rig = idleRig({});
    await rig.env.advance(1_000);
    rig.stop();
    await rig.env.advance(1_000);
    expect(rig.writes).toEqual([]);
  });
});
