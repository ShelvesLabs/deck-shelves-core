import { describe, expect, it } from "vitest";
import { backups } from "../../src/backups/backups";
import { fullBackups } from "../../src/backups/full-backup";
import { manualEnvironment, scriptedBackend } from "../support/fakes";

type Handlers = Parameters<typeof scriptedBackend>[0];

const on = {
  data_status: () => ({ on: true, reason: "" }),
  data_protocol: () => ({ ok: true, protocol: 1, version: "0.1.0" }),
};

function full(handlers: Handlers = {}, fixture = false) {
  const backend = scriptedBackend({ ...on, ...handlers });
  return { backend, full: fullBackups({ call: backend.call, fixture }) };
}

describe("full backups", () => {
  it("is on only with a data folder and the protocol it was built with", async () => {
    expect(await full().full.state()).toEqual({ on: true, reason: "" });
    const other = full({ data_protocol: () => ({ ok: true, protocol: 2, version: "9" }) });
    expect(await other.full.state()).toEqual({ on: false, reason: "protocol-mismatch" });
    const none = full({ data_status: () => ({ on: false, reason: "no-folder" }) });
    expect(await none.full.state()).toEqual({ on: false, reason: "no-folder" });
    const silent = fullBackups({ call: scriptedBackend().call, fixture: false });
    expect(await silent.state()).toEqual({ on: false, reason: "unavailable" });
  });

  it("reads the state once", async () => {
    const { backend, full: f } = full();
    await f.state();
    await f.state();
    expect(backend.calls.map((c) => c.method)).toEqual(["data_status", "data_protocol"]);
  });

  it("writes the signed-in account unless every account is picked, and names what is missing", async () => {
    const { backend, full: f } = full({
      export_full_backup: ({ partial }) =>
        partial ? { ok: true } : { ok: false, error: "backup_incomplete", missing: ["ds.history"] },
    });
    expect(await f.exportAll("/a.slvault", { account: "7" })).toEqual({
      ok: false,
      error: "backup_incomplete",
      missing: ["ds.history"],
    });
    expect(await f.exportAll("/b.slvault", { everyAccount: true, partial: true })).toEqual({
      ok: true,
    });
    expect(backend.calls.map((c) => c.args)).toEqual([
      { dest_path: "/a.slvault", scope: "account", account: "7", partial: false },
      { dest_path: "/b.slvault", scope: "all", account: "", partial: true },
    ]);
  });

  it("previews what a file holds, or says why it cannot", async () => {
    const { full: f } = full({
      inspect_full_backup: ({ path }) =>
        path === "/good.slvault"
          ? {
              ok: true,
              createdAt: "2026-12-11T10:00:00Z",
              scope: "all",
              complete: ["ds.rewind"],
              settings: { shelves: [{ id: "a" }] },
            }
          : { ok: false, error: "envelope-damaged" },
    });
    expect(await f.inspect("/good.slvault")).toEqual({
      createdAt: "2026-12-11T10:00:00Z",
      everyAccount: true,
      missing: ["ds.rewind"],
      settings: { shelves: [{ id: "a" }] },
    });
    expect(await f.inspect("/bad.slvault")).toEqual({ error: "envelope-damaged" });
  });

  it("imports without the restore point only when the user goes on", async () => {
    const { backend, full: f } = full({
      import_full_backup: ({ unprotected }) =>
        unprotected
          ? { ok: true, state: { enabled: true }, report: { "ds.history": { added: 3 } } }
          : { ok: false, error: "no_restore_point" },
    });
    expect(await f.importFile("/a.slvault", "merge", async () => false)).toBeUndefined();
    expect(await f.importFile("/a.slvault", "replace", async () => true)).toEqual({
      settings: { enabled: true },
      report: { "ds.history": { added: 3 } },
    });
    expect(backend.calls.map((c) => [c.args.mode, c.args.unprotected])).toEqual([
      ["merge", false],
      ["replace", false],
      ["replace", true],
    ]);
  });

  it("measures, recovers and erases through the backend", async () => {
    const { full: f } = full({
      data_sizes: () => ({ ok: true, settings: 10, snapshots: 20, datasets: { "ds.rewind": 5 } }),
      data_recovery: () => ({ settings: true, data: { recovered: [] } }),
      erase_all_data: () => ({ ok: true, removed: 4 }),
    });
    expect(await f.sizes()).toEqual({ settings: 10, snapshots: 20, datasets: { "ds.rewind": 5 } });
    expect(await f.recovery()).toEqual({ settings: true, data: { recovered: [] } });
    expect(await f.eraseAll()).toBe(true);
  });

  it("writes and erases nothing in a fixture build", async () => {
    const { backend, full: f } = full({}, true);
    expect(await f.exportAll("/a.slvault")).toEqual({ ok: false, error: "unavailable" });
    expect(await f.importFile("/a.slvault", "merge", async () => true)).toBeUndefined();
    expect(await f.eraseAll()).toBe(false);
    expect(backend.calls).toEqual([]);
  });
});

describe("export and reset", () => {
  function harness(handlers: Handlers, goOnWithout?: () => Promise<boolean>) {
    const backend = scriptedBackend({ ...on, ...handlers });
    const b = backups({ backend, environment: manualEnvironment(), show: () => {}, goOnWithout });
    const resets: number[] = [];
    const reset = async () => resets.push(1);
    return { b, backend, resets, reset };
  }

  it("writes the full backup, then keeps a pre-reset snapshot, then resets", async () => {
    const { b, backend, resets, reset } = harness({
      export_full_backup: () => ({ ok: true }),
      create_safety_snapshot: () => ({ ok: true }),
    });
    expect(await b.exportAndReset("/d/deck-shelves-2026-12-11.slvault", reset, "7")).toBe(true);
    expect(backend.calls.map((c) => c.method)).toEqual([
      "export_full_backup",
      "create_safety_snapshot",
    ]);
    expect(backend.calls[1]?.args).toEqual({ kind: "reset" });
    expect(resets).toEqual([1]);
  });

  it("writes the full export to a .json path", async () => {
    const { b, backend, reset } = harness({
      export_settings: () => true,
      create_safety_snapshot: () => ({ ok: true }),
    });
    expect(await b.exportAndReset("/d/backup.json", reset)).toBe(true);
    expect(backend.calls[0]?.method).toBe("export_settings");
  });

  it("resets nothing when the file was not written", async () => {
    const { b, backend, resets, reset } = harness({
      export_full_backup: () => ({ ok: false, error: "write_failed" }),
    });
    expect(await b.exportAndReset("/d/a.slvault", reset)).toBe(false);
    expect(backend.calls).toHaveLength(1);
    expect(resets).toEqual([]);
  });

  it("asks before resetting without the restore point", async () => {
    const asked: number[] = [];
    const stop = harness(
      { export_full_backup: () => ({ ok: true }), create_safety_snapshot: () => ({ ok: false }) },
      async () => asked.push(1) < 0,
    );
    expect(await stop.b.exportAndReset("/d/a.slvault", stop.reset)).toBe(false);
    expect(stop.resets).toEqual([]);
    const go = harness(
      { export_full_backup: () => ({ ok: true }), create_safety_snapshot: () => ({ ok: false }) },
      async () => true,
    );
    expect(await go.b.exportAndReset("/d/a.slvault", go.reset)).toBe(true);
    expect(go.resets).toEqual([1]);
    expect(asked).toEqual([1]);
  });
});
