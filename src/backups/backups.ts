// The snapshot list and the backend's file actions, as the renderer calls them. Each call is
// best-effort: a failure answers an empty list, false or undefined, and is logged. A snapshot counts
// as taken only on the backend's explicit `ok`.
import type { BackendPort, EnvironmentPort, Logger } from "../ports";
import { parseSettings, type SettingsDocument } from "../settings/model";
import { fullBackups } from "./full-backup";
import { goingOnWithout, stateOf } from "./restore-point";

const LIST_MS = 8_000;
const FILE_MS = 15_000;

export interface BackupEntry {
  readonly name: string;
  /** Seconds since the epoch. */
  readonly mtime: number;
  readonly size: number;
  readonly summary: {
    readonly shelves: number;
    readonly smartShelves: number;
    readonly profiles: number;
    readonly filters: number;
  };
  /** Whether it holds the history too, so restoring it may put that back. */
  readonly history?: boolean;
}

export type SafetyKind = "import" | "profile" | "account" | "reset";

export interface BackupsOptions {
  readonly backend: BackendPort;
  readonly environment: Pick<EnvironmentPort, "timers">;
  /** Shows a restored document at once. */
  readonly show: (doc: SettingsDocument) => void;
  readonly log?: Logger;
  /** A development build on fixture data writes no backend file. */
  readonly fixtureBuild?: boolean;
  /** Whether a restore goes on after its restore point could not be saved; it stops without. */
  readonly goOnWithout?: () => Promise<boolean>;
  /** Runs once a restore put a snapshot's history back. */
  readonly historyRestored?: () => Promise<void>;
}

const STOP = () => Promise.resolve(false);

type Answer = Record<string, unknown> | undefined;

/** The kind a snapshot's name carries; undefined for a daily one. */
export function snapshotKind(name: string): string | undefined {
  const tags = [
    "account-switch",
    "pre-profile",
    "pre-import",
    "pre-restore",
    "pre-reset",
    "manual",
    "import",
  ];
  return tags.find((tag) => name.includes(`-${tag}`));
}

/** The snapshots and the list's total size, in bytes. */
export interface BackupList {
  readonly entries: BackupEntry[];
  readonly size: number;
}

export function backups(options: BackupsOptions) {
  const { backend, environment, log } = options;
  const fixture = options.fixtureBuild === true;

  async function call(method: string, args: Record<string, unknown>, ms: number): Promise<unknown> {
    let cancel = () => {};
    const timeout = new Promise<never>((_, reject) => {
      cancel = environment.timers.set(ms, () => reject(new Error(`${method} timed out`)));
    });
    try {
      return await Promise.race([backend.call(method, args), timeout]);
    } finally {
      cancel();
    }
  }

  async function attempt<T>(
    method: string,
    args: Record<string, unknown>,
    ms: number,
    fallback: T,
    read: (answer: Answer) => T,
  ): Promise<T> {
    try {
      const answer = (await call(method, args, ms)) as Answer;
      log?.debug(`backups: ${method} answered`);
      return read(answer);
    } catch (error) {
      log?.error(`backups: ${method} failed`, { error: String(error) });
      return fallback;
    }
  }

  const kept = (answer: Answer): answer is Record<string, unknown> => {
    if (answer?.ok === true) return true;
    log?.warn("backups: the snapshot was not kept", { reason: String(answer?.error ?? "") });
    return false;
  };

  const listOf = (answer: Answer): BackupEntry[] =>
    Array.isArray(answer?.backups) ? (answer.backups as BackupEntry[]) : [];

  const list = () => attempt("list_backups", {}, LIST_MS, [], listOf);
  const goOnWithout = options.goOnWithout ?? STOP;
  const safety = async (kind: SafetyKind): Promise<boolean> => {
    if (fixture) return true;
    return attempt("create_safety_snapshot", { kind }, LIST_MS, false, kept);
  };

  const exportSettings = (destPath: string) =>
    attempt("export_settings", { dest_path: destPath }, FILE_MS, false, (a) => !!a);
  const full = fullBackups({ call: (method, args) => call(method, args, FILE_MS), fixture, log });
  const writeBackup = async (destPath: string, account?: string) =>
    destPath.endsWith(".json")
      ? exportSettings(destPath)
      : (await full.exportAll(destPath, { account })).ok;
  const keptOrGoOn = async (kind: SafetyKind) => (await safety(kind)) || goOnWithout();
  const restored = async (name: string, history: boolean) => {
    const run = (unprotected: boolean) =>
      attempt("restore_backup", { name, unprotected, history }, FILE_MS, undefined, (a) => a);
    const state = stateOf(await goingOnWithout(run, goOnWithout));
    if (state !== undefined && history) await options.historyRestored?.();
    return state;
  };

  return {
    list,
    /** How many unreadable copies the backend keeps aside; 0 when unknown. */
    quarantined: () =>
      attempt("list_backups", {}, LIST_MS, 0, (a) =>
        typeof a?.quarantined === "number" ? a.quarantined : 0,
      ),
    /** The new list, or undefined when the snapshot was not kept. */
    create: (): Promise<BackupEntry[] | undefined> =>
      fixture
        ? list()
        : attempt("create_backup", {}, LIST_MS, undefined, (a) =>
            kept(a) ? listOf(a) : undefined,
          ),
    /** The snapshots with their total size; an empty list when unknown. */
    listed: (): Promise<BackupList> =>
      attempt("list_backups", {}, LIST_MS, { entries: [], size: 0 }, (a) => ({
        entries: listOf(a),
        size: typeof a?.size === "number" ? a.size : 0,
      })),
    /** Whether the safety snapshot was kept, so a risky action may go on. */
    safety,
    /** Restores a snapshot's settings, and its history too when `history` asks for it. */
    async restore(name: string, history = false): Promise<SettingsDocument | undefined> {
      if (fixture) return undefined;
      const state = await restored(name, history);
      if (state === undefined) return undefined;
      const next = parseSettings(state).document;
      options.show(next);
      return next;
    },
    async remove(name: string): Promise<BackupEntry[] | undefined> {
      if (fixture) return undefined;
      return attempt("delete_backup", { name }, LIST_MS, undefined, (a) =>
        a?.ok ? listOf(a) : undefined,
      );
    },
    clear: () => (fixture ? list() : attempt("clear_backups", {}, LIST_MS, [], listOf)),
    exportSnapshot: (name: string, dest: string) =>
      attempt("export_backup", { name, dest }, FILE_MS, false, (a) => !!a),
    async importSnapshot(srcPath: string): Promise<BackupEntry[] | undefined> {
      if (fixture) return undefined;
      return attempt("import_backup", { src_path: srcPath }, FILE_MS, undefined, (a) =>
        a?.ok ? listOf(a) : undefined,
      );
    },
    /** The backend's full export of the whole document. */
    exportSettings,
    /** The full backup, then a `pre-reset` snapshot, and the reset only once both were kept; a
     *  `.json` path writes the full export instead, where the data library keeps nothing. */
    async exportAndReset(
      destPath: string,
      reset: () => Promise<unknown>,
      account?: string,
    ): Promise<boolean> {
      if (!(await writeBackup(destPath, account))) return false;
      if (!(await keptOrGoOn("reset"))) return false;
      await reset();
      return true;
    },
    full,
    writeJson: (path: string, content: string) =>
      attempt("write_json_file", { path, content }, FILE_MS, false, (a) => !!a),
    readJson: (path: string) =>
      attempt("read_json_file", { path }, FILE_MS, undefined, (a) =>
        a?.ok === true && typeof a.content === "string" ? a.content : undefined,
      ),
    defaultFolder: () =>
      attempt("default_folder", {}, LIST_MS, undefined, (a) =>
        typeof a === "string" ? a : undefined,
      ),
  };
}

export type Backups = ReturnType<typeof backups>;
