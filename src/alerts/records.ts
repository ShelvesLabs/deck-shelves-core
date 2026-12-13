// The alerts' records on this device, under each account's key: per alert what its checks keep,
// and for the account the history of what was told and the games told in the last hour. Never in
// the settings document.
import type { StoragePort } from "../ports";
import type { Kept } from "./changes";

export const RECORDS_KEY = "alerts-records-v1";

/** One told change, as the Alerts tab lists it. */
export interface HistoryEntry {
  readonly at: number;
  readonly alert: string;
  readonly name: string;
  readonly kind: "entry" | "exit";
  readonly count: number;
  /** The first games, with their names as they were told. */
  readonly games: readonly { readonly appId: number; readonly name: string }[];
}

export interface AccountRecords {
  readonly alerts: Readonly<Record<string, Kept>>;
  readonly history: readonly HistoryEntry[];
  /** The games told, with when, for an hour. */
  readonly told: readonly (readonly [appId: number, at: number])[];
}

type Doc = Record<string, unknown>;

const HISTORY = 100;
const HOUR = 3_600_000;

export const EMPTY_RECORDS: AccountRecords = { alerts: {}, history: [], told: [] };

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((n): n is number => Number.isInteger(n)) : [];

const pairs = (value: unknown): [number, number][] =>
  Array.isArray(value)
    ? value.filter(
        (p): p is [number, number] => Array.isArray(p) && numbers(p).length === 2 && p.length === 2,
      )
    : [];

const namePairs = (value: unknown): [number, string][] =>
  Array.isArray(value)
    ? value.filter(
        (p): p is [number, string] =>
          Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && typeof p[1] === "string",
      )
    : [];

function readKept(value: unknown): Kept | undefined {
  if (!isRecord(value) || typeof value.signature !== "string") return undefined;
  return {
    ...(value as unknown as Kept),
    baseline: numbers(value.baseline),
    undecided: numbers(value.undecided),
    exits: pairs(value.exits),
    names: namePairs(value.names),
  };
}

function readAlerts(value: unknown): Record<string, Kept> {
  const entries = Object.entries(isRecord(value) ? value : {}).filter(([id]) => id !== "__proto__");
  const read = entries.flatMap(([id, kept]) => {
    const found = readKept(kept);
    return found ? [[id, found] as const] : [];
  });
  return Object.fromEntries(read);
}

const readHistory = (value: unknown): HistoryEntry[] =>
  Array.isArray(value)
    ? (value.filter((e) => isRecord(e) && typeof e.at === "number") as HistoryEntry[])
    : [];

/** One account's records out of what the Storage port kept; empty where it kept none. */
export function recordsOf(stored: unknown, account: string): AccountRecords {
  const all = isRecord(stored) ? stored : {};
  const mine = isRecord(all[account]) ? (all[account] as Doc) : {};
  return {
    alerts: readAlerts(mine.alerts),
    history: readHistory(mine.history).slice(0, HISTORY),
    told: pairs(mine.told),
  };
}

/** The records of the alerts still in the document, the games told in the last hour. */
export function pruned(records: AccountRecords, ids: ReadonlySet<string>, now: number) {
  const alerts = Object.fromEntries(Object.entries(records.alerts).filter(([id]) => ids.has(id)));
  return { ...records, alerts, told: records.told.filter(([, at]) => at > now - HOUR) };
}

/** The history with a new entry first, the oldest leaving past 100. */
export const withHistory = (records: AccountRecords, entry: HistoryEntry): AccountRecords => ({
  ...records,
  history: [entry, ...records.history].slice(0, HISTORY),
});

/** Reads and writes one account's records, keeping the other accounts' as they were. */
export function recordBook(storage: StoragePort) {
  return {
    async read(account: string): Promise<AccountRecords> {
      return recordsOf(await storage.read(RECORDS_KEY).catch(() => undefined), account);
    },
    async write(account: string, records: AccountRecords): Promise<void> {
      const stored = await storage.read(RECORDS_KEY).catch(() => undefined);
      const all = isRecord(stored) ? stored : {};
      await storage.write(RECORDS_KEY, { ...all, [account]: records }).catch(() => {});
    },
  };
}

export type RecordBook = ReturnType<typeof recordBook>;
