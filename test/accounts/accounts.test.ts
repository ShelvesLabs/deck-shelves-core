import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_KEY,
  type AccountEvent,
  accounts,
  redactAccountIds,
} from "../../src/accounts/accounts";
import type { AccountPort } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import { manualEnvironment, memoryStorage, recordingLog, scriptedBackend } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const SALT = "0123456789abcdef0123456789abcdef";
const OTHER_SALT = "fedcba9876543210fedcba9876543210";
const A = "76561190000000101";
const B = "76561190000000202";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const keyOf = (id: string, salt = SALT) => sha(salt + id).slice(0, 16);
const doc = (fields: Doc): SettingsDocument => parseSettings(fields).document;
const shelf = (id: string) => ({ id, title: id, source: { type: "tab", tab: "all" } });

interface Given {
  readings?: (string | undefined)[];
  record?: unknown;
  backendSalt?: string | (() => unknown);
  document?: SettingsDocument;
  fileRead?: boolean;
  noAccount?: boolean;
  digestFails?: boolean;
}

function harness(given: Given = {}) {
  const environment = manualEnvironment(1_000_000);
  const readings = [...(given.readings ?? [A, A])];
  let reading: string | undefined;
  const told = new Set<() => void>();
  const port: AccountPort = {
    current() {
      if (readings.length > 0) reading = readings.shift();
      return reading;
    },
    subscribe(listener) {
      told.add(listener);
      return () => told.delete(listener);
    },
  };
  const signIn = (...next: string[]) => {
    readings.push(...next);
    for (const listener of [...told]) listener();
  };
  const storage = memoryStorage(given.record === undefined ? {} : { [ACCOUNT_KEY]: given.record });
  let kept: string | undefined =
    typeof given.backendSalt === "string" ? given.backendSalt : undefined;
  const backend = scriptedBackend({
    keep_account_salt: ({ salt }) => {
      if (typeof given.backendSalt === "function") return given.backendSalt();
      kept ??= salt as string;
      return { salt: kept };
    },
  });
  let shown: SettingsDocument | undefined = given.document ?? doc({});
  let read = given.fileRead ?? true;
  const fileListeners: (() => void)[] = [];
  const saves: { doc: Doc; snapshot?: string }[] = [];
  let requested: string | undefined;
  const snapshots: string[] = [];
  const store = {
    current: () => shown,
    async save(next: SettingsDocument) {
      saves.push(requested ? { doc: next, snapshot: requested } : { doc: next });
      requested = undefined;
      shown = next;
      return true;
    },
    requestSnapshot(kind: string) {
      requested = kind;
    },
    fileRead: () => read,
    onFileRead(listener: () => void) {
      fileListeners.push(listener);
      return () => {};
    },
    readFile: () => {},
    finishRead(next?: SettingsDocument) {
      if (next) shown = next;
      read = true;
      for (const listener of fileListeners.splice(0)) listener();
    },
  };
  const log = recordingLog();
  const random = Uint8Array.from({ length: 16 }, (_, i) => i * 17);
  const feature = accounts({
    account: given.noAccount ? undefined : port,
    storage,
    backend,
    environment: {
      ...environment,
      randomBytes: () => random,
      digest: async (text) => {
        if (given.digestFails) throw new Error("no digest");
        return sha(text);
      },
    },
    store,
    snapshot: async (kind) => {
      snapshots.push(kind);
    },
    log,
  });
  const events: AccountEvent[] = [];
  feature.subscribe((event) => events.push(event));
  const record = () => storage.entries.get(ACCOUNT_KEY) as Doc | undefined;
  const run = async (ms = 30_000) => {
    const stop = feature.start();
    await environment.advance(ms);
    return stop;
  };
  return {
    feature,
    environment,
    storage,
    backend,
    store,
    saves,
    snapshots,
    events,
    log,
    record,
    run,
    signIn,
    told,
  };
}

describe("knowing the account", () => {
  it("knows the account after two equal readings five seconds apart", async () => {
    for (const [readings, known] of [
      [[A, A], true],
      [[undefined, A, A], true],
      [[A, B, B], true],
      [[undefined, undefined, undefined, undefined], false],
      [[A, B, A, B], false],
    ] as const) {
      const h = harness({ readings: [...readings], record: { salt: SALT } });
      await h.run();
      expect(h.feature.currentKey() !== undefined).toBe(known);
      expect(h.snapshots).toEqual([]);
    }
  });

  it("derives the key from the salt and the id and never keeps the id", async () => {
    const h = harness({ record: { salt: SALT } });
    await h.run();
    expect(h.feature.currentKey()).toBe(keyOf(A));
    const kept = JSON.stringify([...h.storage.entries, h.backend.calls, h.log.entries]);
    expect(kept).not.toContain(A);
  });

  it("counts the account as unknown when the digest fails", async () => {
    const h = harness({ record: { salt: SALT }, digestFails: true });
    await h.run();
    expect(h.feature.currentKey()).toBeUndefined();
  });

  it("stays quiet without the account port", async () => {
    const h = harness({ noAccount: true, record: { salt: SALT, last: keyOf(B) } });
    await h.run();
    expect(h.backend.calls).toEqual([]);
    expect(h.snapshots).toEqual([]);
    expect(h.feature.syncHeld()).toBe(false);
  });

  it("settles at once for an unknown round and after the decision for a known one", async () => {
    const unknown = harness({ readings: [undefined, undefined, undefined, undefined] });
    unknown.feature.start();
    let done = false;
    void unknown.feature.settled().then(() => {
      done = true;
    });
    await unknown.environment.advance(20_000);
    expect(done).toBe(true);
    const known = harness({ record: { salt: SALT }, fileRead: false });
    known.feature.start();
    let decided = false;
    void known.feature.settled().then(() => {
      decided = true;
    });
    await known.environment.advance(6_000);
    expect(decided).toBe(false);
    known.store.finishRead();
    await known.environment.advance(1);
    expect(decided).toBe(true);
  });
});

describe("the salt", () => {
  it("keeps the mirror when the backend answers the same salt", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(A) }, backendSalt: SALT });
    await h.run();
    expect(h.record()).toEqual({ salt: SALT, last: keyOf(A) });
  });

  it("takes the backend's salt and drops the keys made with the other one", async () => {
    const h = harness({
      record: {
        salt: OTHER_SALT,
        last: "aaaaaaaaaaaaaaaa",
        synced: "aaaaaaaaaaaaaaaa",
        switched: true,
      },
      backendSalt: SALT,
    });
    await h.run();
    expect(h.record()).toEqual({ salt: SALT, switched: true, last: keyOf(A) });
  });

  it("uses the mirror when the backend does not answer and offers it again once settled", async () => {
    let answers = 0;
    const h = harness({
      record: { salt: SALT },
      backendSalt: () => (answers++ === 0 ? new Promise(() => {}) : { salt: SALT }),
    });
    await h.run();
    expect(h.feature.currentKey()).toBe(keyOf(A));
    expect(h.backend.calls.map((c) => c.method)).toEqual([
      "keep_account_salt",
      "keep_account_salt",
    ]);
  });

  it("asks the backend twice before using a new salt when there is no mirror", async () => {
    const h = harness({ backendSalt: () => ({ salt: "" }) });
    await h.run();
    const fresh = "00112233445566778899aabbccddeeff";
    expect(h.record()?.salt).toBe(fresh);
    expect(h.backend.calls.filter((c) => c.method === "keep_account_salt")).toHaveLength(3);
    expect(h.feature.currentKey()).toBe(keyOf(A, fresh));
  });

  it("counts an invalid salt as missing on either side", async () => {
    const h = harness({ record: { salt: "NOT-A-SALT" }, backendSalt: () => ({ salt: "short" }) });
    await h.run();
    expect(h.record()?.salt).toBe("00112233445566778899aabbccddeeff");
  });
});

describe("switches", () => {
  it("takes a snapshot, marks the switch and records the new key", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(B) } });
    await h.run();
    expect(h.snapshots).toEqual(["account"]);
    expect(h.record()).toMatchObject({ last: keyOf(A), switched: true });
    expect(h.feature.switchSeen()).toBe(true);
  });

  it("tells of the switch only while the settings are shared", async () => {
    const shared = harness({
      record: { salt: SALT, last: keyOf(B) },
      document: doc({ accountSettings: { mode: "shared" } }),
    });
    await shared.run();
    expect(shared.events).toEqual([{ kind: "switched" }]);
    const own = harness({ record: { salt: SALT, last: keyOf(B) } });
    await own.run();
    expect(own.events).not.toContainEqual({ kind: "switched" });
    expect(own.snapshots).toEqual(["account"]);
  });

  it("starts another round when the port tells of a switch, after the current one", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(A) } });
    const stop = h.feature.start();
    h.signIn(B, B);
    await h.environment.advance(60_000);
    expect(h.snapshots).toEqual(["account"]);
    expect(h.feature.currentKey()).toBe(keyOf(B));
    expect(h.record()).toMatchObject({ last: keyOf(B), switched: true });
    stop();
    expect(h.told.size).toBe(0);
  });

  it("tells no round from a change notice until the rounds it starts settle", async () => {
    const quiet = harness({ noAccount: true });
    await quiet.run();
    expect(quiet.feature.round()).toBe(0);
    const h = harness({ record: { salt: SALT, last: keyOf(A) } });
    await h.run();
    expect(h.feature.round()).toBe(1);
    h.signIn(B, B);
    h.signIn(B, B);
    expect(h.feature.round()).toBeUndefined();
    await h.environment.advance(5_000);
    expect(h.feature.round()).toBeUndefined();
    await h.environment.advance(60_000);
    expect(h.feature.round()).toBe(3);
  });

  it("gives no key from a change notice until its round settles, and tells both", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(A) } });
    await h.run();
    let heard = 0;
    h.feature.subscribeRounds(() => {
      heard += 1;
    });
    h.signIn(B, B);
    expect([heard, h.feature.currentKey(), h.feature.round()]).toEqual([1, undefined, undefined]);
    await h.environment.advance(60_000);
    expect([heard, h.feature.currentKey(), h.feature.round()]).toEqual([2, keyOf(B), 2]);
  });

  it("keeps no key after a change notice whose round finds no account", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(A) } });
    await h.run();
    h.signIn("", "", "", "");
    await h.environment.advance(60_000);
    expect([h.feature.currentKey(), h.feature.round()]).toEqual([undefined, 2]);
  });

  it("sees no switch for the same key", async () => {
    const h = harness({ record: { salt: SALT, last: keyOf(A) } });
    await h.run();
    expect(h.snapshots).toEqual([]);
    expect(h.feature.switchSeen()).toBe(false);
  });
});

describe("settings per account", () => {
  const keyA = keyOf(A);
  const keyB = "bbbbbbbbbbbbbbbb";

  it("decides from the shown document", async () => {
    const cases: [Doc, string | undefined, string][] = [
      [{ accountSettings: { owner: keyA } }, undefined, "none"],
      [{ shelves: [shelf("s1")] }, keyA, "assign"],
      [{}, undefined, "assign"],
      [{ shelves: [shelf("s1")] }, keyB, "ask-legacy"],
      [
        { accountSettings: { owner: keyB, buckets: { [keyA]: { shelves: [] } } } },
        undefined,
        "restore",
      ],
      [{ accountSettings: { owner: keyB } }, undefined, "ask-new"],
    ];
    for (const [fields, last, expected] of cases) {
      const h = harness({
        record: last ? { salt: SALT, last } : { salt: SALT },
        document: doc(fields),
      });
      await h.run();
      const outcome =
        h.feature.question() ??
        (h.events.some((e) => e.kind === "restored")
          ? "restore"
          : h.saves.length > 0
            ? "assign"
            : "none");
      expect(outcome).toBe(expected);
    }
  });

  it("waits for the file read, at most fifteen seconds", async () => {
    const h = harness({ record: { salt: SALT }, fileRead: false, document: doc({}) });
    h.feature.start();
    await h.environment.advance(10_000);
    expect(h.saves).toEqual([]);
    await h.environment.advance(15_000);
    expect(h.saves).toHaveLength(1);
  });

  it("restores this account's own fields and buckets the owner's, with the snapshot", async () => {
    const h = harness({
      record: { salt: SALT, last: keyB },
      document: doc({
        shelves: [shelf("b")],
        pinnedGames: [{ appId: 1, rank: 1 }],
        accountSettings: { owner: keyB, buckets: { [keyA]: { shelves: [shelf("a")] } } },
      }),
    });
    await h.run();
    const saved = h.saves[h.saves.length - 1] as { doc: Doc; snapshot?: string };
    expect(saved.snapshot).toBe("account");
    expect((saved.doc.shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a"]);
    expect(saved.doc.pinnedGames).toEqual([]);
    expect(saved.doc.accountSettings).toEqual({
      owner: keyA,
      buckets: {
        [keyB]: expect.objectContaining({ shelves: [expect.objectContaining({ id: "b" })] }),
      },
    });
    expect(h.events).toContainEqual({ kind: "restored" });
  });

  it("applies both answers to both questions without removing a bucket", async () => {
    const legacy = { shelves: [shelf("old")] };
    const owned = { shelves: [shelf("b")], accountSettings: { owner: keyB, buckets: { c: {} } } };
    for (const [fields, choice] of [
      [legacy, "keep"],
      [legacy, "fresh"],
      [owned, "keep"],
      [owned, "fresh"],
    ] as const) {
      const h = harness({ record: { salt: SALT, last: keyB }, document: doc(fields) });
      await h.run();
      expect(h.feature.syncHeld()).toBe(true);
      expect(await h.feature.answer(choice)).toBe(true);
      const saved = h.saves[h.saves.length - 1] as { doc: Doc; snapshot?: string };
      const record = saved.doc.accountSettings;
      expect(saved.snapshot).toBe("account");
      expect((record as Doc).owner).toBe(keyA);
      const ids = (saved.doc.shelves as Doc[]).map((s: Doc) => s.id);
      const holder = "accountSettings" in fields ? keyB : "legacy";
      if (choice === "fresh") {
        expect(ids).toEqual([]);
        expect(((record as Doc).buckets as Record<string, Doc>)[holder].shelves).toHaveLength(1);
      } else {
        expect(ids).toHaveLength(1);
        if (holder === keyB)
          expect(((record as Doc).buckets as Record<string, Doc>)[keyB].shelves).toHaveLength(1);
        else expect((record as Doc).buckets).toEqual({});
      }
      expect(h.feature.question()).toBeUndefined();
      expect(h.feature.syncHeld()).toBe(false);
    }
  });

  it("turns shared mode on and off, making the known account the owner", async () => {
    const h = harness({
      record: { salt: SALT, last: keyOf(A) },
      document: doc({ accountSettings: { owner: keyA } }),
    });
    await h.run();
    await h.feature.setPerAccount(false);
    expect(h.store.current()?.accountSettings).toEqual({ owner: keyA, mode: "shared" });
    await h.feature.setPerAccount(true);
    expect(h.store.current()?.accountSettings).toEqual({ owner: keyA });
  });

  it("counts the other accounts that keep their own settings", async () => {
    const h = harness({
      record: { salt: SALT, last: keyA },
      document: doc({ accountSettings: { owner: keyA, buckets: { [keyB]: {}, legacy: {} } } }),
    });
    await h.run();
    expect(h.feature.otherAccounts()).toBe(2);
  });
});

describe("the sync hold", () => {
  it("holds while the synced key names another account in shared mode", async () => {
    const h = harness({
      record: { salt: SALT, last: keyOf(A), synced: "bbbbbbbbbbbbbbbb" },
      document: doc({ accountSettings: { mode: "shared" } }),
    });
    await h.run();
    expect(h.feature.syncHeld()).toBe(true);
    let resumed = 0;
    h.feature.onSyncResumed(() => resumed++);
    h.feature.resumeSync();
    expect(resumed).toBe(1);
    expect(h.record()?.synced).toBe(keyOf(A));
  });

  it("lifts the hold when the shown settings are already this account's", async () => {
    const h = harness({
      record: { salt: SALT, last: keyOf(A), synced: "bbbbbbbbbbbbbbbb" },
      document: doc({ accountSettings: { owner: keyOf(A) } }),
    });
    await h.run();
    expect(h.feature.syncHeld()).toBe(false);
    expect(h.record()?.synced).toBe(keyOf(A));
  });

  it("marks the synced key after an unheld pass", async () => {
    const h = harness({
      record: { salt: SALT, last: keyOf(A) },
      document: doc({ accountSettings: { mode: "shared" } }),
    });
    await h.run();
    h.feature.markSynced();
    expect(h.record()?.synced).toBe(keyOf(A));
  });
});

describe("privacy", () => {
  it("replaces every SteamID64 in a text and keeps other numbers", () => {
    const text = `user ${A} failed; url /profiles/76561197960287930/ ok`;
    expect(redactAccountIds(text)).toBe("user [steamid] failed; url /profiles/[steamid]/ ok");
    expect(redactAccountIds("appid 1222680, build 1792626604")).toBe(
      "appid 1222680, build 1792626604",
    );
  });
});
