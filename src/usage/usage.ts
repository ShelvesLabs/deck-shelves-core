// What the plugin counts of its own use, per local day: the shelves games are launched from, the
// kinds of card launched and the features used. The counts stay on the device.
import type { EnvironmentPort, StoragePort } from "../ports";

export const USAGE_KEY = "usage-v1";
const KEEP_DAYS = 120;
const WRITE_MS = 4_000;
const SHELF_MINUTE = 60_000;
const DAY_MS = 86_400_000;

type Counts = Record<string, number>;

export interface UsageDay {
  readonly shelfViews: Counts;
  readonly cardLaunches: Counts;
  readonly featureUse: Counts;
}

export interface UsageRecord {
  readonly v: 1;
  readonly days: Readonly<Record<string, UsageDay>>;
}

export interface UsageSummary {
  readonly shelfViews: Counts;
  readonly cardLaunches: Counts;
  readonly featureUse: Counts;
  readonly totalDays: number;
  readonly totalShelfViews: number;
  readonly totalCardLaunches: number;
  readonly totalFeatureUse: number;
}

export interface DailyTotal {
  readonly date: string;
  readonly launches: number;
  readonly views: number;
  readonly features: number;
}

type Bucket = keyof UsageDay;

const BUCKETS: readonly Bucket[] = ["shelfViews", "cardLaunches", "featureUse"];

export const emptyUsage = (): UsageRecord => ({ v: 1, days: {} });

const emptyDay = (): UsageDay => ({ shelfViews: {}, cardLaunches: {}, featureUse: {} });

/** The local day of an instant, as `YYYY-MM-DD`, `offset` minutes ahead of UTC. */
export function dayKey(ms: number, offset = 0): string {
  return new Date(ms + offset * 60_000).toISOString().slice(0, 10);
}

export function bump(record: UsageRecord, day: string, bucket: Bucket, key: string, n = 1) {
  if (!key || !Number.isFinite(n) || n <= 0) return record;
  const was = record.days[day] ?? emptyDay();
  const counts = { ...was[bucket], [key]: (was[bucket][key] ?? 0) + n };
  return { ...record, days: { ...record.days, [day]: { ...was, [bucket]: counts } } };
}

/** Only the newest `keep` days. */
export function prune(record: UsageRecord, keep = KEEP_DAYS): UsageRecord {
  const dates = Object.keys(record.days).sort();
  if (dates.length <= keep) return record;
  const days: Record<string, UsageDay> = {};
  for (const date of dates.slice(dates.length - keep)) days[date] = record.days[date] as UsageDay;
  return { ...record, days };
}

const sum = (counts: Counts) => Object.values(counts).reduce((a, n) => a + n, 0);

function addInto(target: Counts, source: Counts): void {
  for (const [key, n] of Object.entries(source)) target[key] = (target[key] ?? 0) + n;
}

export function summarize(record: UsageRecord, since?: string): UsageSummary {
  const out = { shelfViews: {}, cardLaunches: {}, featureUse: {} } as Record<Bucket, Counts>;
  let totalDays = 0;
  for (const [date, day] of Object.entries(record.days)) {
    if (since && date < since) continue;
    for (const bucket of BUCKETS) addInto(out[bucket], day[bucket]);
    totalDays++;
  }
  return {
    ...out,
    totalDays,
    totalShelfViews: sum(out.shelfViews),
    totalCardLaunches: sum(out.cardLaunches),
    totalFeatureUse: sum(out.featureUse),
  };
}

/** The last `days` local days, oldest first, each with its three totals. */
export function dailyTotals(record: UsageRecord, now: number, days: number, offset = 0) {
  const out: DailyTotal[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const date = dayKey(now - back * DAY_MS, offset);
    const day = record.days[date];
    out.push({
      date,
      launches: day ? sum(day.cardLaunches) : 0,
      views: day ? sum(day.shelfViews) : 0,
      features: day ? sum(day.featureUse) : 0,
    });
  }
  return out;
}

function isRecord(value: unknown): value is UsageRecord {
  const v = value as UsageRecord | undefined;
  return !!v && v.v === 1 && typeof v.days === "object" && v.days !== null;
}

// Counts made before the stored record was read join it.
function joined(stored: UsageRecord, early: UsageRecord): UsageRecord {
  let out = stored;
  for (const [date, day] of Object.entries(early.days))
    for (const bucket of BUCKETS)
      for (const [key, n] of Object.entries(day[bucket])) out = bump(out, date, bucket, key, n);
  return out;
}

export interface UsageOptions {
  readonly storage?: StoragePort;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  /** Settles when the stored record may be read: after the earlier line's copy reached it. */
  readonly readAfter?: Promise<void>;
}

async function readStored(storage: StoragePort, after?: Promise<void>) {
  await after;
  const stored = await storage.read(USAGE_KEY).catch(() => undefined);
  return isRecord(stored) ? stored : undefined;
}

export function usageCounts(options: UsageOptions) {
  const { storage, environment } = options;
  let record = emptyUsage();
  let cancelWrite: (() => void) | undefined;
  const lastShelfUse = new Map<string, number>();
  const listeners = new Set<() => void>();
  const now = () => environment.clock.now();
  const today = () => dayKey(now(), environment.clock.offsetMinutes?.() ?? 0);

  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  const loaded = storage
    ? readStored(storage, options.readAfter).then((stored) => {
        if (!stored) return;
        record = prune(joined(stored, record));
        tell();
      })
    : Promise.resolve();
  // Nothing is written before the stored record is read, so an early count never replaces it.
  const write = () => {
    cancelWrite?.();
    cancelWrite = undefined;
    if (storage) void loaded.then(() => storage.write(USAGE_KEY, record)).catch(() => {});
  };
  const count = (bucket: Bucket, key: string) => {
    record = prune(bump(record, today(), bucket, key));
    if (!cancelWrite) cancelWrite = environment.timers.set(WRITE_MS, write);
    tell();
  };

  return {
    loaded,
    /** A game launched from a card; the shelf counts at most once a minute. */
    cardLaunched(kind: string, shelfId?: string) {
      count("cardLaunches", kind);
      if (!shelfId) return;
      const at = now();
      if (at - (lastShelfUse.get(shelfId) ?? Number.NEGATIVE_INFINITY) < SHELF_MINUTE) return;
      lastShelfUse.set(shelfId, at);
      count("shelfViews", shelfId);
    },
    featureUsed: (id: string) => count("featureUse", id),
    record: () => record,
    summary: (since?: string) => summarize(record, since),
    daily: (days: number) =>
      dailyTotals(record, now(), days, environment.clock.offsetMinutes?.() ?? 0),
    async clear() {
      await loaded;
      record = emptyUsage();
      cancelWrite?.();
      cancelWrite = undefined;
      lastShelfUse.clear();
      await storage?.remove(USAGE_KEY).catch(() => {});
      tell();
    },
    /** Writes what is waiting at once. */
    flush: () => {
      if (cancelWrite) write();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      if (cancelWrite) write();
      listeners.clear();
    },
  };
}

export type UsageCounts = ReturnType<typeof usageCounts>;
