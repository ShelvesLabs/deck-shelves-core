import { describe, expect, it } from "vitest";
import {
  importEarlierLists,
  importEarlierRecords,
  MARKER_KEY,
} from "../../src/earlier-line/records";
import type { EarlierRecordsPort } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import { memoryStorage } from "../support/fakes";
import { fixture } from "../support/reference";

type Doc = Record<string, any>;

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

describe("the earlier line's device records", () => {
  it("copies the account record, the history and the ledgers once, and nothing else", async () => {
    const storage = memoryStorage();
    const earlier = port();
    expect(await importEarlierRecords({ earlier, storage, historyKey: () => "k" })).toBe(true);
    expect(storage.entries.get("account-v1")).toEqual(records["deck-shelves-account-v1"]);
    expect(storage.entries.get("play-history-v1:k")).toEqual(read.history);
    expect(storage.entries.get("usage-v1")).toEqual(records.ds_usage_v1);
    expect(storage.entries.get("device-history-v1")).toEqual(records.ds_device_history_v1);
    expect(storage.entries.get("notified-suggestions-v1")).toEqual(
      records["ds-notified-suggestions"],
    );
    for (const name of [
      "deck-shelves-settings-cache-v3",
      "deck-shelves-last-save-ok",
      "ds-trigger-baseline-v1",
      "ds-price-cache-v1",
    ])
      expect(earlier.names).not.toContain(name);
    expect(await importEarlierRecords({ earlier, storage, historyKey: () => "k" })).toBe(false);
  });

  it("keeps a record of this line that already holds data", async () => {
    const storage = memoryStorage({ "account-v1": { salt: "f".repeat(32) } });
    await importEarlierRecords({ earlier: port(), storage, historyKey: () => "" });
    expect(storage.entries.get("account-v1")).toEqual({ salt: "f".repeat(32) });
    expect(storage.entries.has(MARKER_KEY)).toBe(true);
  });

  it("does nothing in a fixture build or without the port", async () => {
    const storage = memoryStorage();
    expect(
      await importEarlierRecords({
        earlier: port(),
        storage,
        historyKey: () => "",
        fixtureBuild: true,
      }),
    ).toBe(false);
    expect(await importEarlierRecords({ storage, historyKey: () => "" })).toBe(false);
    expect(storage.entries.size).toBe(0);
  });

  it("puts the pins, the queue and the tags in the document's game lists with clock 1", async () => {
    let doc: SettingsDocument = parseSettings({ shelves: [] }).document;
    const saves: unknown[] = [];
    const store = {
      current: () => doc,
      async save(next: SettingsDocument, options?: unknown) {
        saves.push(options);
        doc = next;
        return true;
      },
    };
    expect(await importEarlierLists({ earlier: port(), store, deviceId: () => DEVICE })).toBe(true);
    const d = doc as Doc;
    expect(d.pinnedGames.map((e: Doc) => [e.appId, e.rank, e.updatedAt, e.deviceId])).toEqual(
      read.pinned.map((id: number, i: number) => [id, i + 1, 1, DEVICE]),
    );
    expect(d.gameQueue.map((e: Doc) => e.appId)).toEqual(read.temporaryQueue);
    expect(d.gameTags).toEqual([
      { id: "tags:1001", appId: 1001, tags: ["Comfort"], updatedAt: 1, deviceId: DEVICE },
      { id: "tags:1006", appId: 1006, tags: ["Story", "Comfort"], updatedAt: 1, deviceId: DEVICE },
    ]);
    expect(saves).toEqual([{ fromAnotherDevice: true }]);
    expect(parseSettings(doc).document.pinnedGames).toHaveLength(2);
    expect(await importEarlierLists({ earlier: port(), store, deviceId: () => DEVICE })).toBe(
      false,
    );
  });
});
