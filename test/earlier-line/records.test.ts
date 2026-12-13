import { describe, expect, it } from "vitest";
import {
  earlierImport,
  earlierImportNotice,
  earlierSettings,
  MARKER_KEY,
} from "../../src/earlier-line/records";
import type { EarlierRecordsPort } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import { memoryStorage, scriptedBackend } from "../support/fakes";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

const records = fixture<{ storage: Record<string, unknown> }>(
  "inputs/earlier/device-records.json",
).storage;
const read = fixture<Doc>("results/earlier/device-records.json");
const DEVICE = "00000000000000aa";

function port(values: Record<string, unknown> = records): EarlierRecordsPort & { names: string[] } {
  const names: string[] = [];
  return {
    names,
    async read(name) {
      names.push(name);
      return name in values ? JSON.stringify(values[name]) : undefined;
    },
  };
}

function documentStore(fields: Doc = { shelves: [] }) {
  let doc: SettingsDocument = parseSettings(fields).document;
  const saves: unknown[] = [];
  return {
    saves,
    doc: () => doc as Doc,
    current: () => doc,
    async save(next: SettingsDocument, options?: unknown) {
      saves.push(options);
      doc = next;
      return true;
    },
  };
}

async function runAll(
  earlier: EarlierRecordsPort,
  storage = memoryStorage(),
  store = documentStore(),
) {
  const run = earlierImport({ earlier, storage });
  await run.ledgers;
  await run.records(() => "k");
  await run.lists(store, () => DEVICE);
  return { storage, store };
}

describe("the earlier line's device records", () => {
  it("copies the account record, the histories and the counts once, and nothing else", async () => {
    const earlier = port();
    const { storage } = await runAll(earlier);
    expect(storage.entries.get("account-v1")).toEqual(records["deck-shelves-account-v1"]);
    expect(storage.entries.get("play-history-v1:k")).toEqual(read.history);
    expect(storage.entries.get("play-history-keys-v1")).toEqual(["k"]);
    expect(storage.entries.get("usage-v1")).toEqual(records.ds_usage_v1);
    expect(storage.entries.get("suggestions-seen-v1")).toEqual(records["ds-notified-suggestions"]);
    expect(storage.entries.get("earlier-device-history-v1")).toEqual(records.ds_device_history_v1);
    for (const name of [
      "deck-shelves-settings-cache-v3",
      "deck-shelves-last-save-ok",
      "ds-trigger-baseline-v1",
      "ds-price-cache-v1",
    ])
      expect(earlier.names).not.toContain(name);
    expect(storage.entries.get(MARKER_KEY)).toEqual({
      copied: [
        "usage-v1",
        "suggestions-seen-v1",
        "earlier-device-history-v1",
        "account-v1",
        "play-history-v1:k",
        "pinnedGames",
        "gameQueue",
        "gameTags",
      ],
    });
    storage.entries.delete("usage-v1");
    await runAll(earlier, storage);
    expect(storage.entries.has("usage-v1")).toBe(false);
  });

  it("carries which sections were open, and only their open or closed marks", async () => {
    const sections = { shelves: true, behavior: false, "adv-diagnostics": true, odd: "yes" };
    const storage = memoryStorage();
    await runAll(port({ ...records, "ds-qam-sections": sections }), storage);
    expect(storage.entries.get("qam-sections-v1")).toEqual({
      shelves: true,
      behavior: false,
      "adv-diagnostics": true,
    });
  });

  it("keeps the shelf history's days and the device history, and leaves the earlier records as they were", async () => {
    const start = Date.parse("2026-07-01T00:00:00Z");
    const days = Array.from({ length: 90 }, (_, i) => ({
      date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      shelves: 3 + (i % 4),
      games: 40 + i,
    }));
    const values = { ...records, ds_stats_history: days };
    const before = JSON.stringify(values);
    const storage = memoryStorage();
    await runAll(port(values), storage);
    expect(storage.entries.get("stats-history-v1")).toEqual(days);
    expect(storage.entries.get("earlier-device-history-v1")).toEqual(records.ds_device_history_v1);
    expect(JSON.stringify(values)).toBe(before);

    storage.entries.delete("stats-history-v1");
    await runAll(port(values), storage);
    expect(storage.entries.has("stats-history-v1")).toBe(false);
  });

  it("keeps one shelf history entry a day and leaves out what is not one", async () => {
    const kept = { date: "2026-10-02", shelves: 4, games: 61 };
    const history = [
      { date: "2026-10-01", shelves: 2, games: 30 },
      { date: "2026-10-02", shelves: 3, games: 50 },
      kept,
      { date: "2026-10-03T10:00:00Z", shelves: 1, games: 1 },
      { date: "2026-10-04", shelves: "5", games: 1 },
      { date: "2026-10-05", shelves: 1, games: 1, extra: true },
      null,
    ];
    const storage = memoryStorage();
    await runAll(port({ ...records, ds_stats_history: history }), storage);
    expect(storage.entries.get("stats-history-v1")).toEqual([
      { date: "2026-10-01", shelves: 2, games: 30 },
      kept,
      { date: "2026-10-05", shelves: 1, games: 1 },
    ]);
  });

  it("keeps a record of this line that already holds data", async () => {
    const storage = memoryStorage({ "account-v1": { salt: "f".repeat(32) } });
    await runAll(port(), storage);
    expect(storage.entries.get("account-v1")).toEqual({ salt: "f".repeat(32) });
    expect(storage.entries.has(MARKER_KEY)).toBe(true);
  });

  it("does nothing in a fixture build or without the port", async () => {
    const storage = memoryStorage();
    const fixtureBuild = earlierImport({ earlier: port(), storage, fixtureBuild: true });
    await fixtureBuild.ledgers;
    await fixtureBuild.records(() => "");
    await earlierImport({ storage }).records(() => "");
    expect(storage.entries.size).toBe(0);
  });

  it("puts the pins, the queue and the tags in the document's game lists with clock 1", async () => {
    const { store } = await runAll(port());
    const d = store.doc();
    expect(
      (d.pinnedGames as Doc[]).map((e: Doc) => [e.appId, e.rank, e.updatedAt, e.deviceId]),
    ).toEqual((read.pinned as number[]).map((id, i: number) => [id, i + 1, 1, DEVICE]));
    expect((d.gameQueue as Doc[]).map((e: Doc) => e.appId)).toEqual(read.temporaryQueue);
    expect(d.gameTags).toEqual([
      { id: "tags:1001", appId: 1001, tags: ["Comfort"], updatedAt: 1, deviceId: DEVICE },
      { id: "tags:1006", appId: 1006, tags: ["Story", "Comfort"], updatedAt: 1, deviceId: DEVICE },
    ]);
    expect(store.saves).toEqual([{ fromAnotherDevice: true }]);
    expect(parseSettings(store.current()).document.pinnedGames).toHaveLength(2);
  });

  it("copies the lists only on the first start, so a list emptied here stays empty", async () => {
    const storage = memoryStorage();
    const store = documentStore();
    await runAll(port(), storage, store);
    await store.save({ ...store.current(), pinnedGames: [] });
    await runAll(port(), storage, store);
    expect(store.doc().pinnedGames).toEqual([]);
    expect(store.saves).toHaveLength(2);
  });

  it("marks the run only once every part ran, so a start cut short copies the rest later", async () => {
    const storage = memoryStorage();
    const first = earlierImport({ earlier: port(), storage });
    await first.ledgers;
    await first.records(() => "k");
    expect(storage.entries.has(MARKER_KEY)).toBe(false);
    const store = documentStore();
    await runAll(port(), storage, store);
    expect((store.doc().pinnedGames as Doc[]).length).toBeGreaterThan(0);
    expect(storage.entries.get(MARKER_KEY)).toEqual({
      copied: ["pinnedGames", "gameQueue", "gameTags"],
    });
  });

  it("leaves the marker for later while there is no document or its save fails", async () => {
    const storage = memoryStorage();
    const run = earlierImport({ earlier: port(), storage });
    await run.ledgers;
    await run.records(() => "k");
    await run.lists({ current: () => undefined, save: async () => true }, () => DEVICE);
    await run.lists({ ...documentStore(), save: async () => false }, () => DEVICE);
    expect(storage.entries.has(MARKER_KEY)).toBe(false);
  });
});

describe("the earlier line's settings on the Backup screen", () => {
  const MARKER = {
    at: 1_791_700_000_000,
    source: "record",
    rev: 42,
    updatedAt: 1_791_600_000_000,
    copied: { document: true, snapshots: 4, salt: true },
  };
  const SUMMARY = {
    rev: 43,
    updatedAt: 1_791_650_000_000,
    shelves: 3,
    smartShelves: 1,
    profiles: 2,
  };

  it("tells each import once, and again after the backend's folder went and it imported anew", async () => {
    let marker: Doc = MARKER;
    const backend = scriptedBackend({ earlier_import_marker: () => marker });
    const storage = memoryStorage();
    const notice = () => earlierImportNotice({ backend, storage });
    expect(await notice()).toEqual({ rev: 42, updatedAt: 1_791_600_000_000 });
    expect(await notice()).toBeUndefined();
    marker = { ...MARKER, at: MARKER.at + 60_000 };
    expect(await notice()).toEqual({ rev: 42, updatedAt: 1_791_600_000_000 });
    expect(await notice()).toBeUndefined();
  });

  it("says where the settings came from and what an import would bring", async () => {
    const backend = scriptedBackend({
      earlier_import_marker: () => MARKER,
      earlier_settings: () => SUMMARY,
    });
    const view = await earlierSettings({ backend, show: () => {} }).read();
    expect(view).toEqual({ imported: { rev: 42, updatedAt: 1_791_600_000_000 }, found: SUMMARY });
  });

  it("says nothing of an import that copied no document, without an earlier record or in a fixture build", async () => {
    const backend = scriptedBackend({
      earlier_import_marker: () => ({ ...MARKER, copied: { document: false } }),
      earlier_settings: () => null,
    });
    expect(await earlierSettings({ backend, show: () => {} }).read()).toEqual({
      imported: undefined,
      found: undefined,
    });
    const fixture = scriptedBackend({ earlier_settings: () => SUMMARY });
    expect(
      await earlierSettings({ backend: fixture, show: () => {}, fixtureBuild: true }).read(),
    ).toEqual({});
    expect(fixture.calls).toEqual([]);
  });

  it("imports again and shows the new document; a failure changes nothing", async () => {
    const shown: Doc[] = [];
    let answer: unknown = { ok: true, state: { shelves: [{ id: "a", title: "A" }] } };
    const backend = scriptedBackend({ import_earlier_settings: () => answer });
    const earlier = earlierSettings({ backend, show: (doc) => shown.push(doc as Doc) });
    const doc = (await earlier.importAgain()) as Doc;
    expect((doc.shelves as Doc[]).map((s) => s.id)).toEqual(["a"]);
    expect(shown).toEqual([doc]);
    answer = { ok: false, error: "not_found" };
    expect(await earlier.importAgain()).toBeUndefined();
    expect(shown).toHaveLength(1);
  });

  it("imports again without the restore point only when the user goes on", async () => {
    const backend = scriptedBackend({
      import_earlier_settings: ({ unprotected }) =>
        unprotected
          ? { ok: true, state: { shelves: [] } }
          : { ok: false, error: "no_restore_point" },
    });
    expect(await earlierSettings({ backend, show: () => {} }).importAgain()).toBeUndefined();
    const going = earlierSettings({ backend, show: () => {}, goOnWithout: async () => true });
    expect((await going.importAgain())?.shelves).toEqual([]);
    expect(backend.calls.map((c) => c.args.unprotected)).toEqual([false, false, true]);
  });
});
