// A history over memory, its collector and a manual clock, for the history's tests.
import type { Data } from "@shelveslabs/data";
import type { HistoryDataset } from "@shelveslabs/data/history";
import { type HistoryAccount, historyCollector } from "../../src/history/collector";
import { openHistoryData } from "../../src/history/data";
import { localClock } from "../../src/local-time";
import { numbersOf, queryParts } from "../../src/history/reads";
import type { LogFields, Logger, StoragePort } from "../../src/ports";
import { manualEnvironment } from "../support/fakes";

export const NOW = Date.parse("2026-12-10T15:00:00Z");
export const ACCOUNT = "0123456789abcdef";

export function settableAccount(initial: string | undefined = ACCOUNT) {
  let key: string | undefined = initial;
  const listeners = new Set<() => void>();
  const account: HistoryAccount & { set(next: string | undefined): void } = {
    current: () => key,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      key = next;
      for (const listener of listeners) listener();
    },
  };
  return account;
}

interface MemoryOptions {
  readonly account?: string;
  readonly counting?: () => boolean;
  /** Every write of the history fails. */
  readonly failing?: boolean;
  /** Where the history lives; memory when left out. */
  readonly storage?: StoragePort;
  /** The place's time zone; UTC when left out. */
  readonly zone?: string;
}

/** A log that keeps its warnings. */
function keptLog() {
  const warnings: [string, LogFields | undefined][] = [];
  const log: Logger = {
    debug() {},
    info() {},
    error() {},
    warn: (message, fields) => void warnings.push([message, fields]),
  };
  return { warnings, log };
}

const failingWrites = (data: Data): Data => ({
  ...data,
  transaction: async () => ({ ok: false, code: "unavailable", params: {} }),
});

export async function memoryHistory(o: MemoryOptions = {}) {
  const env = manualEnvironment(NOW);
  const placeClock = { ...env.clock, timeZoneName: () => o.zone ?? "UTC" };
  const clock = localClock(placeClock);
  const { data } = await openHistoryData({
    filesOn: false,
    storage: o.storage,
    clock: placeClock,
  });
  const account = settableAccount("account" in o ? o.account : ACCOUNT);
  const log = keptLog();
  const collector = historyCollector({
    data: o.failing ? failingWrites(data) : data,
    clock,
    timers: env.timers,
    account,
    origin: () => ({ device: "deck", epoch: 1 }),
    counting: o.counting ?? (() => true),
    log: log.log,
  });
  return { env, clock, data, account, collector, log: log.warnings };
}

/** A dataset, or the parts the playtime is kept in. */
export type Source = HistoryDataset | readonly HistoryDataset[];

const partsOf = (source: Source) => ("id" in source ? [source] : source);

/** The value of one metric over December 2026, by entity. */
export async function valuesOf(data: Data, source: Source, metric: string) {
  const read = await queryParts(data, partsOf(source), {
    account: ACCOUNT,
    range: { from: "2026-12-01", to: "2027-01-01" },
    metrics: [metric],
  });
  if (!read.ok) throw new Error(read.code);
  const rows = read.value.filter((r) => r.entity !== undefined);
  if (!("id" in source)) return Object.fromEntries(numbersOf(rows));
  return Object.fromEntries(rows.map((r) => [r.entity, r.value]));
}
