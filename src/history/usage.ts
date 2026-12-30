// The usage counts as the history keeps them in `ds.usage`: one count a day per shelf, card kind
// and feature, under the account; and the screens' copy of the last 14 days in the Storage port.
import type { Data } from "@shelveslabs/data";
import { daysBefore, nextDay } from "../local-time";
import type { StoragePort } from "../ports";
import { type Bucket, bump, emptyUsage, type UsageRecord, type UsageSource } from "../usage/usage";
import type { Collector } from "./collector";
import { USAGE } from "./datasets";
import { dailyRecords } from "./reads";

export const CACHE_PREFIX = "history-cache-v1:";
const SHOWN_DAYS = 120;
const CACHED_DAYS = 14;

const METRIC: Record<Bucket, string> = {
  shelfViews: "shelf",
  cardLaunches: "card",
  featureUse: "feature",
};
const BUCKET = Object.fromEntries(Object.entries(METRIC).map(([b, m]) => [m, b])) as Record<
  string,
  Bucket
>;

export interface UsageHistoryOptions {
  readonly data: Data;
  readonly collector: Collector;
  /** Settles once the account is settled. */
  readonly known: Promise<unknown>;
  /** Settles once the account is settled and the earlier line's records are in. */
  readonly ready: Promise<unknown>;
  /** The screens' cache; only with the history in files. */
  readonly cache?: StoragePort;
  readonly today: () => string;
  /** Hears an account switch or this copy coming to count: the days to read again. */
  readonly changes: (listener: () => void) => () => void;
  readonly clear: () => Promise<void>;
}

function recordOf(records: Awaited<ReturnType<typeof dailyRecords>>): UsageRecord {
  let out = emptyUsage();
  for (const r of records) {
    const bucket = BUCKET[r.metric];
    if (bucket && r.entity && typeof r.value === "number")
      out = bump(out, r.period, bucket, r.entity, r.value);
  }
  return out;
}

const lastDays = (record: UsageRecord, from: string): UsageRecord => ({
  v: 1,
  days: Object.fromEntries(Object.entries(record.days).filter(([day]) => day >= from)),
});

const isCached = (value: unknown): value is UsageRecord =>
  (value as UsageRecord | undefined)?.v === 1 && typeof (value as UsageRecord).days === "object";

export function usageHistory(o: UsageHistoryOptions): UsageSource {
  const cacheKey = () => `${CACHE_PREFIX}${o.collector.account() ?? ""}`;

  async function read(): Promise<UsageRecord | undefined> {
    await o.ready;
    const account = o.collector.account();
    if (!account) return undefined;
    await o.collector.flush();
    const today = o.today();
    const records = await dailyRecords(
      o.data,
      USAGE,
      account,
      daysBefore(today, SHOWN_DAYS - 1),
      nextDay(today),
    );
    const record = recordOf(records);
    await o.cache?.write(cacheKey(), lastDays(record, daysBefore(today, CACHED_DAYS - 1)));
    return record;
  }

  return {
    read: () => read().catch(() => undefined),
    async cached() {
      if (!o.cache) return undefined;
      await o.known;
      const kept = await o.cache.read(cacheKey()).catch(() => undefined);
      return isCached(kept) ? kept : undefined;
    },
    counted(bucket, key, at) {
      o.collector.record(USAGE, {
        metric: METRIC[bucket],
        entity: key,
        kind: "count",
        value: 1,
        at,
      });
    },
    subscribe: o.changes,
    flush: () => void o.collector.flush(),
    clear: o.clear,
  };
}
