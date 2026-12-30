// The data library behind the backend: whether it keeps the restore points and the full backup, and
// the full backup's file, its preview and its import. Its backend package must answer the protocol
// this core was built with; on another one, all of it stays off and the diagnostics say why.
import { openBackend } from "@shelveslabs/data/backend";
import type { Logger } from "../ports";
import type { Doc } from "../settings/values";
import { goingOnWithout } from "./restore-point";

/** Whether the library keeps the data, and why not: no data folder, a folder inside the
 *  installation, no backend package, another protocol, or a backend that did not answer. */
export interface DataState {
  readonly on: boolean;
  readonly reason: string;
}

export interface Exported {
  readonly ok: boolean;
  /** `backup_incomplete`, `file_exists`, `file_is_link`, `not_a_file`, `invalid_path`,
   *  `write_failed` or `unavailable`. */
  readonly error?: string;
  /** The datasets that did not read, for an incomplete backup. */
  readonly missing?: readonly string[];
}

export interface BackupPreview {
  /** A UTC instant, as the file says. */
  readonly createdAt: string;
  readonly everyAccount: boolean;
  /** The datasets the file lacks, when it was written partial. */
  readonly missing: readonly string[];
  readonly settings?: Doc;
}

export interface Imported {
  readonly settings?: Doc;
  readonly report: Readonly<Record<string, unknown>>;
}

export interface DataSizes {
  readonly settings: number;
  readonly snapshots: number;
  /** The bytes of each other dataset, by id. */
  readonly datasets: Readonly<Record<string, number>>;
}

export interface Recovered {
  /** The settings were read back from a copy since the backend started. */
  readonly settings: boolean;
  /** The library's own report: the copies it set aside and the point it offers. */
  readonly data: Readonly<Record<string, unknown>>;
}

export interface ExportChoice {
  /** The signed-in account's key; every account when left out. */
  readonly account?: string;
  readonly everyAccount?: boolean;
  /** Writes what reads, naming what does not. */
  readonly partial?: boolean;
}

type Answer = Record<string, unknown> | undefined;

interface Options {
  /** One backend call; rejects on a failure or past its time. */
  readonly call: (method: string, args: Record<string, unknown>) => Promise<unknown>;
  /** A development build on fixture data writes no backend file. */
  readonly fixture: boolean;
  readonly log?: Logger;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function previewOf(answer: Record<string, unknown>): BackupPreview {
  const complete = answer.complete;
  return {
    createdAt: typeof answer.createdAt === "string" ? answer.createdAt : "",
    everyAccount: answer.scope === "all",
    missing: complete === true ? [] : textList(complete),
    settings: isRecord(answer.settings) ? answer.settings : undefined,
  };
}

const exportedOf = (answer: Answer): Exported =>
  answer?.ok === true
    ? { ok: true }
    : {
        ok: false,
        error: String(answer?.error ?? "write_failed"),
        missing: textList(answer?.missing),
      };

const recordOr = (value: unknown, fallback?: Record<string, unknown>) =>
  isRecord(value) ? value : fallback;

const importedOf = (answer: Answer): Imported | undefined =>
  answer?.ok === true
    ? { settings: recordOr(answer.state), report: recordOr(answer.report, {}) ?? {} }
    : undefined;

const bytes = (value: unknown) => Number(value) || 0;

function sizesOf(answer: Record<string, unknown>): DataSizes {
  const datasets = Object.entries(recordOr(answer.datasets, {}) ?? {});
  return {
    settings: bytes(answer.settings),
    snapshots: bytes(answer.snapshots),
    datasets: Object.fromEntries(datasets.map(([id, n]) => [id, bytes(n)])),
  };
}

export function fullBackups({ call, fixture, log }: Options) {
  let known: Promise<DataState> | undefined;

  async function ask(method: string, args: Record<string, unknown>): Promise<Answer> {
    try {
      const answer = await call(method, args);
      return isRecord(answer) ? answer : undefined;
    } catch (error) {
      log?.error(`backups: ${method} failed`, { error: String(error) });
      return undefined;
    }
  }

  async function stateNow(): Promise<DataState> {
    const status = await ask("data_status", {});
    if (status?.on !== true) return { on: false, reason: String(status?.reason ?? "unavailable") };
    const opened = await openBackend((method, args) => call(method, { ...args }));
    return opened.ok ? { on: true, reason: "" } : { on: false, reason: opened.code };
  }

  return {
    /** Read once: the backend and its package do not change while the plugin runs. */
    state: (): Promise<DataState> => {
      known ??= stateNow();
      return known;
    },
    /** Writes the full backup and answers only once it reads back and verifies. */
    async exportAll(path: string, choice: ExportChoice = {}): Promise<Exported> {
      if (fixture) return { ok: false, error: "unavailable" };
      const scope = choice.everyAccount ? "all" : "account";
      const args = {
        dest_path: path,
        scope,
        account: choice.account ?? "",
        partial: !!choice.partial,
      };
      return exportedOf(await ask("export_full_backup", args));
    },
    /** What a file holds, read within the limits and verified; why not, as the library's code. */
    async inspect(path: string): Promise<BackupPreview | { readonly error: string }> {
      const answer = await ask("inspect_full_backup", { path });
      if (answer?.ok === true) return previewOf(answer);
      return { error: String(answer?.error ?? "unavailable") };
    },
    /** Brings a file in after its restore point, asking to go on without one when it failed;
     *  answers the settings for the import to merge. */
    async importFile(
      path: string,
      mode: "merge" | "replace",
      goOnWithout: () => Promise<boolean>,
    ): Promise<Imported | undefined> {
      if (fixture) return undefined;
      const run = (unprotected: boolean) => ask("import_full_backup", { path, mode, unprotected });
      return importedOf(await goingOnWithout(run, goOnWithout));
    },
    async sizes(): Promise<DataSizes | undefined> {
      const answer = await ask("data_sizes", {});
      return answer?.ok === true ? sizesOf(answer) : undefined;
    },
    async recovery(): Promise<Recovered | undefined> {
      const answer = await ask("data_recovery", {});
      if (!answer || answer.ok === false) return undefined;
      return { settings: answer.settings === true, data: isRecord(answer.data) ? answer.data : {} };
    },
    /** Removes this line's settings, history, archive and restore points of every account. */
    async eraseAll(): Promise<boolean> {
      if (fixture) return false;
      return (await ask("erase_all_data", {}))?.ok === true;
    },
  };
}

export type FullBackups = ReturnType<typeof fullBackups>;
