import { describe, expect, it } from "vitest";
import type { RoamingStoragePort } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import type { SaveOptions } from "../../src/settings/store";
import { cloudSync, payloadOf, SYNC_KEY, type SyncNotice } from "../../src/sync/sync";
import { manualEnvironment, recordingLog } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const shelf = (id: string, updatedAt = 10, title = id) => ({
  id,
  title,
  updatedAt,
  source: { type: "tab", tab: "all" },
});
const doc = (fields: Doc): SettingsDocument =>
  parseSettings({ cloudSyncEnabled: true, ...fields }).document;

interface Given {
  local?: Doc;
  cloud?: string;
  ceiling?: number;
  held?: boolean;
  noReadBack?: boolean;
  earlier?: string;
  fixtureBuild?: boolean;
  /** Another copy holds the roaming copy at first. */
  standing?: boolean;
  /** How many saves of "last synced" a concurrent save drops. */
  drops?: number;
}

function harness(given: Given = {}) {
  const environment = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const values = new Map<string, string>(given.cloud ? [[SYNC_KEY, given.cloud]] : []);
  const calls: string[] = [];
  const gates: Partial<Record<"read" | "write", Promise<void>>> = {};
  let fails = false;
  let earlierFails = false;
  const roaming: RoamingStoragePort = {
    ceiling: given.ceiling,
    async read(key) {
      calls.push(`read ${key}`);
      await gates.read;
      if (fails) throw new Error("not read");
      return values.get(key);
    },
    async write(key, value) {
      calls.push(`write ${key}`);
      await gates.write;
      if (!given.noReadBack) values.set(key, value);
    },
  };
  let shown: SettingsDocument = doc(given.local ?? { shelves: [shelf("a")] });
  let drops = given.drops ?? 0;
  const dropped = (next: SettingsDocument): SettingsDocument => {
    if (drops === 0 || next.cloudSyncLastSyncedAt === shown.cloudSyncLastSyncedAt) return next;
    drops -= 1;
    return { ...next, cloudSyncLastSyncedAt: shown.cloudSyncLastSyncedAt };
  };
  const listeners = new Set<(d: SettingsDocument) => void>();
  const saves: { doc: Doc; options?: SaveOptions }[] = [];
  const store = {
    current: () => shown,
    async save(next: SettingsDocument, options?: SaveOptions) {
      saves.push({ doc: next, options });
      shown = dropped(next);
      for (const l of Array.from(listeners)) l(next);
      return true;
    },
    subscribe(listener: (d: SettingsDocument) => void) {
      listeners.add(listener);
      listener(shown);
      return () => listeners.delete(listener);
    },
  };
  let held = given.held ?? false;
  let round: number | undefined = 1;
  let acting = given.standing !== true;
  const gains = new Set<() => void>();
  let synced = 0;
  const resumes = new Set<() => void>();
  let settle = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const account = {
    settled: () => settled,
    round: () => round,
    syncHeld: () => held,
    markSynced: () => {
      synced += 1;
    },
    onSyncResumed(listener: () => void) {
      resumes.add(listener);
      return () => resumes.delete(listener);
    },
  };
  const notices: SyncNotice[] = [];
  const log = recordingLog();
  const sync = cloudSync({
    roaming,
    store,
    account,
    environment,
    isActingCopy: () => acting,
    gained(listener) {
      gains.add(listener);
      return () => gains.delete(listener);
    },
    earlierCopy:
      given.earlier === undefined
        ? undefined
        : async () => {
            if (earlierFails) throw new Error("not read");
            return given.earlier;
          },
    notify: (n) => notices.push(n),
    log,
    fixtureBuild: given.fixtureBuild,
  });
  return {
    sync,
    environment,
    values,
    calls,
    saves,
    notices,
    log,
    settle,
    synced: () => synced,
    lift() {
      held = false;
      for (const l of resumes) l();
    },
    /** Holds the roaming storage's reads or writes until the result is called. */
    hold(kind: "read" | "write") {
      let release = () => {};
      gates[kind] = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    /** Whether the reads of the roaming storage, or of the earlier copy alone, fail. */
    failReads(which: "all" | "earlier" | "none") {
      fails = which === "all";
      earlierFails = which === "earlier";
    },
    changeAccount() {
      round = undefined;
    },
    holdSync() {
      held = true;
    },
    standDown() {
      acting = false;
    },
    /** This copy comes to hold the roaming copy. */
    takeOver() {
      acting = true;
      for (const l of gains) l();
    },
    edit(fields: Doc) {
      return store.save({ ...shown, ...fields });
    },
    shown: () => shown as Doc,
    cloud: () => JSON.parse(values.get(SYNC_KEY) ?? "null"),
  };
}

const copy = (settings: Doc, updatedAt = 1) => JSON.stringify({ updatedAt, settings });

describe("when a pass runs", () => {
  it("runs once the account is settled, 4 s after a change and every 3 minutes", async () => {
    const h = harness();
    h.sync.start();
    await h.environment.advance(10_000);
    expect(h.calls).toEqual([]);
    h.settle();
    await h.environment.advance(1);
    expect(h.calls.filter((c) => c.startsWith("write"))).toHaveLength(1);
    h.calls.length = 0;
    await h.edit({ shelves: [shelf("a", 20, "A")] });
    await h.environment.advance(1_000);
    await h.edit({ shelves: [shelf("a", 30, "AA")] });
    await h.environment.advance(3_999);
    expect(h.calls).toEqual([]);
    await h.environment.advance(1);
    expect(h.cloud().settings.shelves[0].title).toBe("AA");
    h.calls.length = 0;
    await h.environment.advance(3 * 60_000);
    expect(h.calls[0]).toBe(`read ${SYNC_KEY}`);
  });

  it("touches nothing while off, while held or in a fixture build", async () => {
    for (const given of [
      { local: { cloudSyncEnabled: false, shelves: [shelf("a")] } },
      { held: true },
      { fixtureBuild: true },
    ]) {
      const h = harness(given);
      h.sync.start();
      h.settle();
      await h.environment.advance(4 * 60_000);
      expect(h.calls).toEqual([]);
    }
  });

  it("touches nothing while another copy holds it, and runs at once when this one comes to", async () => {
    const h = harness({ standing: true });
    h.sync.start();
    h.settle();
    await h.edit({ shelves: [shelf("a", 20, "A")] });
    await h.environment.advance(4 * 60_000);
    expect(h.calls).toEqual([]);
    h.takeOver();
    await h.environment.advance(1);
    expect(h.calls[0]).toBe(`read ${SYNC_KEY}`);
  });

  it("runs at once when the hold is lifted and marks the account synced", async () => {
    const h = harness({ held: true });
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    h.lift();
    await h.environment.advance(1);
    expect(h.calls).toContain(`write ${SYNC_KEY}`);
    expect(h.synced()).toBe(1);
  });

  it("leaves nothing to run after the stop", async () => {
    const h = harness();
    const stop = h.sync.start();
    h.settle();
    await h.environment.advance(1);
    await h.edit({ shelves: [shelf("a", 20, "A")] });
    stop();
    h.calls.length = 0;
    await h.environment.advance(10 * 60_000);
    expect(h.calls).toEqual([]);
    expect(h.environment.pending).toBe(0);
  });
});

describe("one pass at a time", () => {
  it("joins the triggers that come during a pass into one more pass", async () => {
    const h = harness();
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    h.calls.length = 0;
    const release = h.hold("read");
    await h.environment.advance(3 * 60_000);
    await h.edit({ shelves: [shelf("a", 20, "A")] });
    await h.environment.advance(4_000);
    h.lift();
    expect(h.calls).toEqual([`read ${SYNC_KEY}`]);
    release();
    await h.environment.advance(1_000);
    expect(h.calls).toEqual([
      `read ${SYNC_KEY}`,
      `write ${SYNC_KEY}`,
      `read ${SYNC_KEY}`,
      `read ${SYNC_KEY}`,
    ]);
    expect(h.cloud().settings.shelves[0].title).toBe("A");
  });

  const remote = copy({ schemaVersion: 3, shelves: [shelf("a"), shelf("b", 50)] });
  const events: ((h: ReturnType<typeof harness>, stop: () => void) => void)[] = [
    (h) => h.changeAccount(),
    (h) => h.holdSync(),
    (h) => h.standDown(),
    (_, stop) => stop(),
  ];

  it("adopts and writes nothing once the account or the guards changed during the read", async () => {
    for (const event of events) {
      const h = harness({ cloud: remote });
      const release = h.hold("read");
      const stop = h.sync.start();
      h.settle();
      await h.environment.advance(1);
      event(h, stop);
      release();
      await h.environment.advance(1_000);
      expect(h.saves).toEqual([]);
      expect(h.calls).toEqual([`read ${SYNC_KEY}`]);
      expect(h.synced()).toBe(0);
    }
  });

  it("marks and records no sync once the account or the guards changed during the write", async () => {
    for (const event of events) {
      const h = harness({ cloud: remote });
      const release = h.hold("write");
      const stop = h.sync.start();
      h.settle();
      await h.environment.advance(1);
      event(h, stop);
      release();
      await h.environment.advance(1_000);
      expect(h.saves.map((save) => save.options)).toEqual([{ fromAnotherDevice: true }]);
      expect(h.synced()).toBe(0);
      expect(h.shown().cloudSyncLastSyncedAt).toBeUndefined();
    }
  });
});

describe("the record of the last sync", () => {
  type Harness = ReturnType<typeof harness>;
  const remote = copy({ schemaVersion: 3, shelves: [shelf("a"), shelf("b", 50)] });

  it("is tried again after a concurrent save drops it", async () => {
    const h = harness({ cloud: remote, drops: 1 });
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    expect(h.saves.filter((save) => save.doc.cloudSyncLastSyncedAt)).toHaveLength(2);
    expect(h.shown().cloudSyncLastSyncedAt).toBeTypeOf("number");
  });

  it("is not tried again once the account changed or the sync was held", async () => {
    for (const event of [(h: Harness) => h.changeAccount(), (h: Harness) => h.holdSync()]) {
      const h = harness({ cloud: remote, drops: 1 });
      h.sync.start();
      h.settle();
      await h.environment.advance(1);
      event(h);
      await h.environment.advance(1_000);
      expect(h.saves.filter((save) => save.doc.cloudSyncLastSyncedAt)).toHaveLength(1);
      expect(h.shown().cloudSyncLastSyncedAt).toBeUndefined();
    }
  });
});

describe("the payload", () => {
  it("leaves out the fields local to a device, nulls and the account record", () => {
    const payload = payloadOf(
      {
        shelves: [],
        cloudSyncEnabled: true,
        devModeEnabled: true,
        accountSettings: { owner: "x" },
        setupWizardSeen: true,
        betaChannelEnabled: true,
        hideRecents: null,
        fixtureData: true,
      } as never,
      "Docked",
    );
    expect(payload).toEqual({ shelves: [], syncActiveProfile: "Docked" });
  });

  it("writes nothing over a copy it could not read, and merges it at the next pass", async () => {
    const theirs = copy(payloadOf(doc({ shelves: [shelf("only-there", 5)] }), null));
    for (const [which, given] of [
      ["all", { cloud: theirs }],
      ["earlier", { earlier: theirs }],
    ] as const) {
      const h = harness(given);
      h.failReads(which);
      h.sync.start();
      h.settle();
      await h.environment.advance(1);
      await h.edit({ shelves: [shelf("a"), shelf("made-meanwhile", 9)] });
      await h.environment.advance(10_000);
      expect(h.calls.filter((call) => call.startsWith("write"))).toEqual([]);
      expect(h.synced()).toBe(0);
      h.failReads("none");
      await h.environment.advance(3 * 60_000);
      const all = ["a", "made-meanwhile", "only-there"];
      const ids = (settings: Doc) => (settings.shelves as Doc[]).map((s) => s.id as string).sort();
      expect(ids(h.shown())).toEqual(all);
      expect(ids(h.cloud().settings)).toEqual(all);
    }
  });

  it("counts a copy that is not one, or a fixture build's, as no copy", async () => {
    for (const cloud of [
      "7",
      "{nope",
      JSON.stringify({ settings: {} }),
      copy({ shelves: [shelf("z")], fixtureData: true }),
    ]) {
      const h = harness({ cloud });
      h.sync.start();
      h.settle();
      await h.environment.advance(1);
      expect((h.shown().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a"]);
      expect(h.cloud().settings.shelves.map((s: Doc) => s.id)).toEqual(["a"]);
    }
  });

  it("counts a copy whose settings are null, or a list, as no copy, and writes over it", async () => {
    for (const settings of [null, []]) {
      const unreadable = JSON.stringify({ updatedAt: 9, settings });
      for (const given of [{ cloud: unreadable }, { earlier: unreadable }]) {
        const h = harness(given);
        h.sync.start();
        h.settle();
        await h.environment.advance(1);
        expect(h.cloud().settings.shelves.map((s: Doc) => s.id)).toEqual(["a"]);
      }
    }
  });

  it("adopts a shelf the copy holds without a clock, and keeps it in the copy", async () => {
    const { schemaVersion } = doc({});
    const undated = { id: "z", title: "Z", source: { type: "tab", tab: "all" } };
    const h = harness({ cloud: copy({ schemaVersion, shelves: [undated] }) });
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    expect((h.shown().shelves as Doc[]).map((s: Doc) => s.id).sort()).toEqual(["a", "z"]);
    expect(
      h
        .cloud()
        .settings.shelves.map((s: Doc) => s.id)
        .sort(),
    ).toEqual(["a", "z"]);
  });

  it("writes nothing above the ceiling, and leaves the game lists out when that fits", async () => {
    const pins = Array.from({ length: 150 }, (_, i) => ({
      id: `pin:${i + 1}`,
      appId: i + 1,
      rank: i + 1,
      updatedAt: 5,
      deviceId: "00000000000000aa",
    }));
    const bare = JSON.stringify({
      updatedAt: 0,
      settings: payloadOf(doc({ shelves: [shelf("a")] }), null),
    }).length;
    const ceiling = bare + 500;
    const lists = harness({ local: { shelves: [shelf("a")], pinnedGames: pins }, ceiling });
    lists.sync.start();
    lists.settle();
    await lists.environment.advance(1);
    expect(lists.notices).toContain("gameListsTooLarge");
    expect(lists.cloud().settings.pinnedGames).toBeUndefined();
    const big = harness({
      local: { shelves: Array.from({ length: 40 }, (_, i) => shelf(`s${i}`)) },
      ceiling,
    });
    big.sync.start();
    big.settle();
    await big.environment.advance(1);
    expect(big.notices).toContain("tooLarge");
    expect(big.calls.filter((c) => c.startsWith("write"))).toEqual([]);
  });
});

describe("a pass", () => {
  it("adopts another device's change as from another device, tells of it, and keeps the active profile", async () => {
    const remote = {
      schemaVersion: 3,
      preferencesUpdatedAt: 99,
      globalLogoSize: 170,
      shelves: [shelf("a"), shelf("b", 50)],
    };
    const h = harness({
      cloud: copy(remote),
      local: { shelves: [shelf("a")], preferencesUpdatedAt: 1, activeProfileName: null },
    });
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    const adopted = h.saves[0];
    expect(adopted?.options).toEqual({ fromAnotherDevice: true });
    expect((adopted.doc.shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a", "b"]);
    expect(adopted?.doc.globalLogoSize).toBe(170);
    expect(h.notices).toContain("applied");
    expect(h.shown().cloudSyncLastSyncedAt).toBeTypeOf("number");
  });

  it("migrates a copy of an older schema before merging it", async () => {
    const remote = {
      schemaVersion: 1,
      preferencesUpdatedAt: 99,
      shelves: [shelf("a"), shelf("b", 50)],
      smartShelves: [],
    };
    const h = harness({ cloud: copy(remote) });
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    expect(h.shown().schemaVersion).toBe(3);
    expect((h.shown().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a", "b"]);
  });

  it("neither adopts nor publishes a merge without shelves", async () => {
    const h = harness({ local: { shelves: [] } });
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    expect(h.calls).toEqual([`read ${SYNC_KEY}`]);
  });

  it("does not count a write that does not read back", async () => {
    const h = harness({ noReadBack: true });
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    expect(h.synced()).toBe(0);
    expect(h.shown().cloudSyncLastSyncedAt).toBeUndefined();
  });

  it("reads the earlier line's copy once while this line's key holds nothing", async () => {
    const earlier = copy({ preferencesUpdatedAt: 99, shelves: [shelf("a"), shelf("old", 50)] });
    const h = harness({ earlier });
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    expect((h.shown().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a", "old"]);
    expect([...h.values.keys()]).toEqual([SYNC_KEY]);
  });

  it("logs sizes and counts, never the payload", async () => {
    const h = harness({
      local: { shelves: [shelf("a", 10, "76561190000000101 ".repeat(200))] },
      ceiling: 500,
    });
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    expect(JSON.stringify(h.log.entries)).not.toContain("7656119");
  });
});
