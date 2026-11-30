// The snapshot list and the backend's file actions, as the renderer calls them. Each call is
// best-effort: a failure answers an empty list, false or undefined, and is logged.
import type { BackendPort, EnvironmentPort, Logger } from "../ports";
import { parseSettings, type SettingsDocument } from "../settings/model";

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
}

export type SafetyKind = "import" | "profile" | "account";

export interface BackupsOptions {
  readonly backend: BackendPort;
  readonly environment: Pick<EnvironmentPort, "timers">;
  /** Shows a restored document at once. */
  readonly show: (doc: SettingsDocument) => void;
  readonly log?: Logger;
  /** A development build on fixture data writes no backend file. */
  readonly fixtureBuild?: boolean;
}

type Answer = Record<string, unknown> | undefined;

/** The kind a snapshot's name carries; undefined for a daily one. */
export function snapshotKind(name: string): string | undefined {
  const tags = ["account-switch", "pre-profile", "pre-import", "pre-restore", "manual", "import"];
  return tags.find((tag) => name.includes(`-${tag}`));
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
      return read((await call(method, args, ms)) as Answer);
    } catch (error) {
      log?.error(`backups: ${method} failed`, { error: String(error) });
      return fallback;
    }
  }

  const listOf = (answer: Answer): BackupEntry[] =>
    Array.isArray(answer?.backups) ? (answer.backups as BackupEntry[]) : [];

  const list = () => attempt("list_backups", {}, LIST_MS, [], listOf);

  const exportSettings = (destPath: string) =>
    attempt("export_settings", { dest_path: destPath }, FILE_MS, false, (a) => !!a);

  return {
    list,
    /** How many unreadable copies the backend keeps aside; 0 when unknown. */
    quarantined: () =>
      attempt("list_backups", {}, LIST_MS, 0, (a) =>
        typeof a?.quarantined === "number" ? a.quarantined : 0,
      ),
    create: () => (fixture ? list() : attempt("create_backup", {}, LIST_MS, [], listOf)),
    async safety(kind: SafetyKind): Promise<void> {
      if (fixture) return;
      await attempt("create_safety_snapshot", { kind }, LIST_MS, undefined, () => undefined);
    },
    async restore(name: string): Promise<SettingsDocument | undefined> {
      if (fixture) return undefined;
      const answer = await attempt("restore_backup", { name }, FILE_MS, undefined, (a) => a);
      if (answer?.ok !== true || answer.state === undefined) return undefined;
      const next = parseSettings(answer.state).document;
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
    /** Resets only after the full export was written. */
    async exportAndReset(destPath: string, reset: () => Promise<unknown>): Promise<boolean> {
      if (!(await exportSettings(destPath))) return false;
      await reset();
      return true;
    },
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
