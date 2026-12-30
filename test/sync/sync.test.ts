import { describe, expect, it } from "vitest";
import type { RoamingStoragePort } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import type { SaveOptions } from "../../src/settings/store";
import { EARLIER_COPY_KEYS } from "../../src/sync/copies";
import { cloudSync, LATEST_KEY, payloadOf, SYNC_KEY, type SyncNotice } from "../../src/sync/sync";
import {
  type MemoryStorage,
  manualEnvironment,
  memoryStorage,
  recordingLog,
} from "../support/fakes";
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
  /** Other keys the account holds. */
  others?: Record<string, string>;
  /** The place can remove a key. */
  removes?: boolean;
  /** The plugin's private storage, which outlives a restart. */
  storage?: MemoryStorage;
}

/** The account's roaming storage, with what it holds and every call made to it. */
function accountOf(given: Given) {
  const values = new Map<string, string>(Object.entries(given.others ?? {}));
  if (given.cloud) values.set(SYNC_KEY, given.cloud);
  const calls: string[] = [];
  const gates: Partial<Record<"read" | "write", Promise<void>>> = {};
  const fails = { read: (_key: string, _writes: number) => false };
  const fixed: RoamingStoragePort = {
    ceiling: given.ceiling,
    async read(key) {
      calls.push(`read ${key}`);
      await gates.read;
      if (fails.read(key, calls.filter((c) => c.startsWith("write")).length))
        throw new Error("not read");
      return values.get(key);
    },
    async write(key, value) {
      calls.push(`write ${key}`);
      await gates.write;
      if (!given.noReadBack) values.set(key, value);
    },
  };
  const remove = async (key: string) => {
    calls.push(`remove ${key}`);
    values.delete(key);
  };
  return { values, calls, gates, fails, roaming: given.removes ? { ...fixed, remove } : fixed };
}

function harness(given: Given = {}) {
  const environment = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const { values, calls, gates, fails, roaming } = accountOf(given);
  let earlierFails = false;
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
    currentKey: () => "acc-1",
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
    storage: given.storage,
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
    /** The reads of the roaming storage that fail, by key and how many writes came before. */
    failReads(fail: (key: string, writes: number) => boolean) {
      fails.read = fail;
    },
    failEarlier(fails = true) {
      earlierFails = fails;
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

describe("the copies earlier versions left in the account", () => {
  const NOW = Date.parse("2026-10-15T15:00:00Z");
  const DAY = 86_400_000;
  const [V2, V1] = EARLIER_COPY_KEYS as [string, string];
  const OURS = { shelves: [shelf("a")] };
  /** The user chose to keep only the latest copy on this device. */
  const LATEST = { cloudSyncKeepLatestOnly: true };
  const chose = (given: Given): Given => ({
    ...given,
    local: { ...LATEST, ...(given.local ?? OURS) },
  });
  /** An earlier copy of that age, of the harness's own settings unless given others. */
  const aged = (days: number, fields: Doc = OURS) =>
    copy(payloadOf(doc(fields), null), NOW - days * DAY);
  const removed = (h: { calls: string[] }) => h.calls.filter((c) => c.startsWith("remove"));
  const others = (v2Days: number, v1 = aged(1)) => ({
    [V2]: aged(v2Days),
    [V1]: v1,
    [`${V2}-kept`]: "another's",
    "another-plugin-settings": "another's",
  });
  const synced = async (given: Given) => {
    const h = harness(chose(given));
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    return h;
  };
  const keys = (h: { values: Map<string, string> }) => [...h.values.keys()].sort();

  it("are the two keys the earlier lines wrote, by exact name", () => {
    expect(EARLIER_COPY_KEYS).toEqual([
      "deck-shelves-settings-sync-v2",
      "deck-shelves-settings-sync-v1",
    ]);
  });

  it("lose the one nothing wrote for a month once in sync, and no other key goes", async () => {
    const h = await synced({ removes: true, others: others(31) });
    expect(removed(h)).toEqual([`remove ${V2}`]);
    expect(keys(h)).toEqual([SYNC_KEY, V1, `${V2}-kept`, "another-plugin-settings"].sort());
    h.calls.length = 0;
    await h.environment.advance(3 * 60_000);
    expect(h.calls).toEqual([`read ${SYNC_KEY}`]);
  });

  it("stay when the account changes or the sync is held before the pass ends, and go at the next", async () => {
    type Harness = ReturnType<typeof harness>;
    const events = [(h: Harness) => h.changeAccount(), (h: Harness) => h.holdSync()];
    for (const event of events) {
      const h = harness(chose({ removes: true, others: others(31) }));
      h.sync.start();
      h.settle();
      await h.environment.advance(1);
      event(h);
      await h.environment.advance(1_000);
      expect(removed(h)).toEqual([]);
    }
    const h = harness(chose({ removes: true, others: others(31) }));
    h.sync.start();
    h.settle();
    await h.environment.advance(1);
    h.holdSync();
    await h.environment.advance(1_000);
    h.lift();
    await h.environment.advance(1_000);
    expect(removed(h)).toEqual([`remove ${V2}`]);
  });

  it("go at the first pass after the user stops keeping them", async () => {
    const local = { cloudSyncKeepLatestOnly: false, shelves: [shelf("a")] };
    const h = await synced({ removes: true, others: others(31), local });
    await h.edit({ cloudSyncKeepLatestOnly: true, preferencesUpdatedAt: NOW });
    await h.environment.advance(5_000);
    expect(removed(h)).toEqual([`remove ${V2}`]);
  });

  it("stay while written within the month, without a date, or kept by the user", async () => {
    const lately = await synced({ removes: true, others: others(29, "no date") });
    expect(removed(lately)).toEqual([]);
    const local = { cloudSyncKeepLatestOnly: false, shelves: [shelf("a")] };
    const kept = await synced({ removes: true, others: others(31), local });
    expect(removed(kept)).toEqual([]);
  });

  it("stay while this line's copy does not hold them whole, or is the older one", async () => {
    const more = await synced({
      removes: true,
      others: { [V2]: aged(31, { shelves: [shelf("a"), shelf("only there")] }) },
    });
    expect(removed(more)).toEqual([]);
    const ours = payloadOf(doc(OURS), null);
    const older = copy(ours, NOW - 60 * DAY);
    const h = await synced({ removes: true, cloud: older, others: { [V2]: aged(31) } });
    expect(h.cloud().updatedAt).toBe(NOW - 60 * DAY);
    expect(removed(h)).toEqual([]);
    const otherwise = { ...OURS, hideRecents: true, preferencesUpdatedAt: 5 };
    const scalars = await synced({ removes: true, others: { [V2]: aged(31, otherwise) } });
    expect(removed(scalars)).toEqual([]);
  });

  it("stay for the pass whose reading of them failed, and while any key cannot be read", async () => {
    const h = harness(chose({ removes: true, others: others(31), earlier: "" }));
    h.failEarlier();
    h.sync.start();
    h.settle();
    await h.environment.advance(1_000);
    expect(removed(h)).toEqual([]);
    h.failEarlier(false);
    await h.environment.advance(3 * 60_000);
    expect(removed(h)).toEqual([`remove ${V2}`]);
    for (const key of [SYNC_KEY, V1, V2]) {
      const g = harness(chose({ removes: true, others: others(31) }));
      g.failReads((read, writes) => read === key && writes > 0 && key !== SYNC_KEY);
      g.sync.start();
      g.settle();
      await g.environment.advance(1_000);
      expect(removed(g)).toEqual(key === SYNC_KEY ? [`remove ${V2}`] : []);
      g.failReads((read) => read === key);
      expect(await g.sync.copies.find()).toBeUndefined();
      expect(keys(g)).toContain(V1);
    }
  });

  const NEVER = { cloudSyncKeepLatestOnly: undefined };

  it("stay while nobody chose on this device, whatever the profile and the other devices chose", async () => {
    for (const activeProfileName of [undefined, "Desk"]) {
      const settings = { ...payloadOf(doc(OURS), null), ...LATEST, preferencesUpdatedAt: NOW };
      const cloud = copy(settings, NOW - 1_000);
      const local = { ...OURS, ...NEVER, activeProfileName };
      const h = await synced({ removes: true, cloud, others: others(31), local });
      await h.edit({ shelves: [shelf("a", 20, "A")] });
      await h.environment.advance(10 * 60_000);
      expect(removed(h)).toEqual([]);
      expect(h.shown().cloudSyncKeepLatestOnly).toBeUndefined();
    }
  });

  it("tell the account nothing of a choice to clean, which stays on its device", async () => {
    const h = await synced({ removes: true, others: others(31) });
    expect(removed(h)).toEqual([`remove ${V2}`]);
    expect(h.cloud().settings).not.toHaveProperty("cloudSyncKeepLatestOnly");
  });

  it("go once the user chooses so, and stay after another device's merge with no choice", async () => {
    const h = await synced({ removes: true, others: others(31), local: { ...OURS, ...NEVER } });
    expect(removed(h)).toEqual([]);
    await h.edit(LATEST);
    await h.environment.advance(5_000);
    expect(removed(h)).toEqual([`remove ${V2}`]);
  });

  it("stay on every device while one keeps them, whatever their active profiles", async () => {
    const keeps = { ...OURS, cloudSyncKeepLatestOnly: false, activeProfileName: "Couch" };
    const theirs = copy(payloadOf(doc(OURS), null), NOW - 1_000);
    const one = await synced({ removes: true, cloud: theirs, others: others(31), local: keeps });
    expect(one.cloud().settings).toMatchObject({ cloudSyncKeepLatestOnly: false });
    expect(one.cloud().settings.syncActiveProfile).toBeUndefined();
    const given = { removes: true, cloud: one.values.get(SYNC_KEY), others: others(31) };
    for (const activeProfileName of [undefined, "Desk"]) {
      // It chose to clean, and told the account, before the other chose to keep them.
      const storage = memoryStorage({ [LATEST_KEY]: { "acc-1": "told" } });
      const other = await synced({ ...given, local: { ...OURS, activeProfileName }, storage });
      await other.edit({ shelves: [shelf("a", 20, "A")] });
      await other.environment.advance(5_000);
      expect(removed(other)).toEqual([]);
      expect(other.cloud().settings.shelves[0].title).toBe("A");
      expect(other.cloud().settings.cloudSyncKeepLatestOnly).toBe(false);
    }
    await one.edit(LATEST);
    await one.environment.advance(5_000);
    expect(one.cloud().settings).not.toHaveProperty("cloudSyncKeepLatestOnly");
    expect(removed(one)).toEqual([`remove ${V2}`]);
  });

  it("go once the user stops keeping them, though the plugin starts again before the copy says so", async () => {
    const storage = memoryStorage();
    const local = { ...OURS, cloudSyncKeepLatestOnly: false };
    const kept = await synced({ removes: true, others: others(31), local, storage });
    expect(kept.cloud().settings.cloudSyncKeepLatestOnly).toBe(false);
    await kept.edit(LATEST);
    await kept.environment.advance(0);
    const cloud = kept.values.get(SYNC_KEY);
    for (const more of [{}, { activeProfileName: "Desk" }]) {
      const entries = Object.fromEntries(storage.entries);
      const again = { removes: true, cloud, others: others(31), local: { ...OURS, ...more } };
      const h = await synced({ ...again, storage: memoryStorage(entries) });
      expect(h.cloud().settings).not.toHaveProperty("cloudSyncKeepLatestOnly");
      expect(removed(h)).toEqual([`remove ${V2}`]);
    }
  });

  it("stay for another account of the device, where the choice goes off", async () => {
    const storage = memoryStorage({ [LATEST_KEY]: { "acc-2": "told" } });
    const h = await synced({ removes: true, others: others(31), storage });
    await h.environment.advance(10 * 60_000);
    expect(removed(h)).toEqual([]);
    expect(h.shown().cloudSyncKeepLatestOnly).toBeUndefined();
    await h.edit(LATEST);
    await h.environment.advance(5_000);
    expect(removed(h)).toEqual([`remove ${V2}`]);
  });

  it("stay while this line's copy lacks an option turned off in them later", async () => {
    const at = NOW - 40 * DAY;
    const ours = { shelves: [shelf("a", at)] };
    const parsed = payloadOf(doc(ours), null);
    const { matchNativeSize: _, ...bare } = (parsed.shelves as Doc[])[0] ?? {};
    const mine: Doc = { ...parsed, shelves: [bare] };
    const later = { ...bare, updatedAt: at + DAY };
    const others = (option: Doc) => ({
      [V2]: copy({ ...mine, shelves: [{ ...later, ...option }] }, NOW - 31 * DAY),
    });
    const given = { removes: true, local: ours, cloud: copy(mine, NOW) };
    const same = await synced({ ...given, others: others({}) });
    expect(removed(same)).toEqual([`remove ${V2}`]);
    const h = await synced({ ...given, others: others({ matchNativeSize: false }) });
    expect((await h.sync.copies.find())?.question).toBe("unsure");
    expect(removed(h)).toEqual([]);
  });

  it("count a date that cannot be as none", async () => {
    for (const at of [0, -1, (NOW - 40 * DAY) / 1_000, NOW + DAY]) {
      const text = copy(payloadOf(doc(OURS), null), at);
      const h = await synced({ removes: true, others: { [V2]: text } });
      expect(removed(h)).toEqual([]);
      expect((await h.sync.copies.find())?.question).toBe("unsure");
    }
  });

  it("are cleaned at once on request, with what the account held before and holds after", async () => {
    const h = await synced({ removes: true, others: others(2) });
    expect(h.sync.copies.available).toBe(true);
    const found = await h.sync.copies.find();
    expect(found?.question).toBe("recent");
    const own = h.values.get(SYNC_KEY)?.length ?? 0;
    const earlier = (h.values.get(V2)?.length ?? 0) + (h.values.get(V1)?.length ?? 0);
    expect(await found?.clean()).toEqual({ before: own + earlier, after: own });
    expect(keys(h)).toEqual([SYNC_KEY, `${V2}-kept`, "another-plugin-settings"].sort());
    expect((await h.sync.copies.find())?.question).toBeUndefined();
  });

  it("ask first when one holds more or has no date, and leave one written since the question", async () => {
    const extra = aged(40, { shelves: [shelf("a"), shelf("only there")] });
    for (const text of [extra, "no date"]) {
      const h = await synced({ removes: true, others: { [V2]: text } });
      expect((await h.sync.copies.find())?.question).toBe("unsure");
    }
    const h = await synced({ removes: true, others: { [V2]: aged(2), [V1]: aged(2) } });
    const found = await h.sync.copies.find();
    h.values.set(V2, aged(0));
    await found?.clean();
    expect(keys(h)).toEqual([SYNC_KEY, V2].sort());
  });

  it("stay where the place removes no key, and while this line has no copy to keep", async () => {
    const fixed = await synced({ others: others(31) });
    expect(fixed.sync.copies.available).toBe(false);
    expect(await fixed.sync.copies.find()).toBeUndefined();
    const off = { cloudSyncEnabled: false, shelves: [shelf("a")] };
    const none = await synced({ removes: true, others: others(31), local: off });
    expect(await none.sync.copies.find()).toBeUndefined();
    const unsent = await synced({ removes: true, others: others(31), noReadBack: true });
    expect(await unsent.sync.copies.find()).toBeUndefined();
    const broken = await synced({ removes: true, others: others(31) });
    const found = await broken.sync.copies.find();
    broken.values.set(SYNC_KEY, copy(null as never, NOW));
    expect(await found?.clean()).toBeUndefined();
    expect(await broken.sync.copies.find()).toBeUndefined();
    for (const h of [none, unsent, broken]) expect(keys(h)).toContain(V1);
  });
});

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
      h.failReads(() => which === "all");
      h.failEarlier(which === "earlier");
      h.sync.start();
      h.settle();
      await h.environment.advance(1);
      await h.edit({ shelves: [shelf("a"), shelf("made-meanwhile", 9)] });
      await h.environment.advance(10_000);
      expect(h.calls.filter((call) => call.startsWith("write"))).toEqual([]);
      expect(h.synced()).toBe(0);
      h.failReads(() => false);
      h.failEarlier(false);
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

  // The account's copy holds every field this device's does, so only the given values differ.
  async function givenValues(local: Doc, remote: Doc) {
    const h = harness({
      local: { shelves: [{ ...shelf("a"), source: { type: "external", sourceId: "acme.picks" } }] },
    });
    const [kept] = h.shown().shelves as Doc[];
    const withValues = (params: Doc, updatedAt: number) => ({
      ...h.shown(),
      shelves: [{ ...kept, updatedAt, source: { ...(kept?.source as Doc), params } }],
    });
    const other = harness({ local: withValues(local, 10), cloud: copy(withValues(remote, 50)) });
    other.sync.start();
    other.settle();
    await other.environment.advance(1_000);
    const [shown] = other.shown().shelves as unknown as { source: Doc }[];
    return { notices: other.notices, params: shown?.source.params };
  }

  it("tells of a value of a plugin's source turned off on another device", async () => {
    const off = { updatedAt: false, few: 3 };
    expect(await givenValues({ few: 3 }, off)).toEqual({ notices: ["applied"], params: off });
    expect(await givenValues({ ...off, updatedAt: true }, off)).toEqual({
      notices: ["applied"],
      params: off,
    });
  });

  it("tells nothing when the values of a plugin's source are the same", async () => {
    const same = { updatedAt: false, few: 3 };
    expect(await givenValues(same, { few: 3, updatedAt: false })).toEqual({
      notices: [],
      params: same,
    });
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
