// What the plugin counts of its own use, per local day: the shelves games are launched from, the
// kinds of card launched and the features used. The history keeps them, on the device.
import { daysBefore, localClock, localDay } from "../local-time";
import type { EnvironmentPort, Logger } from "../ports";

export const USAGE_KEY = "usage-v1";
const KEEP_DAYS = 120;
const SHELF_MINUTE = 60_000;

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

export type Bucket = keyof UsageDay;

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

function totalOf(record: UsageRecord, date: string): DailyTotal {
  const day = record.days[date];
  if (!day) return { date, launches: 0, views: 0, features: 0 };
  return {
    date,
    launches: sum(day.cardLaunches),
    views: sum(day.shelfViews),
    features: sum(day.featureUse),
  };
}

/** The `days` local days up to `today`, oldest first, each with its three totals. */
export function dailyTotals(record: UsageRecord, today: string, days: number): DailyTotal[] {
  return Array.from({ length: days }, (_, i) => totalOf(record, daysBefore(today, days - 1 - i)));
}

// Counts made before the stored days were read join them.
function joined(stored: UsageRecord, early: UsageRecord): UsageRecord {
  let out = stored;
  for (const [date, day] of Object.entries(early.days))
    for (const bucket of BUCKETS)
      for (const [key, n] of Object.entries(day[bucket])) out = bump(out, date, bucket, key, n);
  return out;
}

/** Where the counts are kept: the history, for the account signed in. */
export interface UsageSource {
  /** The account's stored days, once they may be read, with every count it was given before. */
  read(): Promise<UsageRecord | undefined>;
  /** The days kept for the screens, read before the history answers. */
  cached?(): Promise<UsageRecord | undefined>;
  counted(bucket: Bucket, key: string, at: number): void;
  /** Hears when the days to show changed under the counts: another account, or read again. */
  subscribe(listener: () => void): () => void;
  /** Writes what waits at once. */
  flush(): void;
  /** Removes the account's history; the counts restart empty. */
  clear(): Promise<void>;
}

export interface UsageOptions {
  readonly source?: UsageSource;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  readonly log?: Logger;
}

export function usageCounts(options: UsageOptions) {
  const { source, environment } = options;
  let record = emptyUsage();
  // The counts made before the history answered, kept apart from the screens' kept days. The
  // history's answer already holds them, since it writes what waits before it reads.
  let early: UsageRecord | undefined = source ? emptyUsage() : undefined;
  const lastShelfUse = new Map<string, number>();
  const listeners = new Set<() => void>();
  const now = () => environment.clock.now();
  const local = localClock(environment.clock);
  const today = () => localDay(local, now());

  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  const take = (stored: UsageRecord | undefined, made: UsageRecord) => {
    record = prune(stored ? joined(stored, made) : made);
    tell();
  };
  void source?.cached?.().then((kept) => {
    if (kept && early) take(kept, early);
  });
  const loaded = source
    ? source.read().then((stored) => {
        take(stored, stored ? emptyUsage() : (early ?? emptyUsage()));
        early = undefined;
      })
    : Promise.resolve();
  const unheard = source?.subscribe(() => {
    void source.read().then((stored) => take(stored, emptyUsage()));
  });
  const count = (bucket: Bucket, key: string) => {
    record = prune(bump(record, today(), bucket, key));
    if (early) early = bump(early, today(), bucket, key);
    source?.counted(bucket, key, now());
    tell();
  };

  return {
    loaded,
    /** A game launched from a card; the shelf counts at most once a minute. */
    cardLaunched(kind: string, shelfId?: string) {
      options.log?.debug("usage: a game launched from a card", { kind, shelf: shelfId });
      count("cardLaunches", kind);
      if (!shelfId) return;
      const at = now();
      if (at - (lastShelfUse.get(shelfId) ?? Number.NEGATIVE_INFINITY) < SHELF_MINUTE) return;
      lastShelfUse.set(shelfId, at);
      count("shelfViews", shelfId);
    },
    featureUsed(id: string) {
      options.log?.debug("usage: a feature was used", { feature: id });
      count("featureUse", id);
    },
    record: () => record,
    summary: (since?: string) => summarize(record, since),
    daily: (days: number) => dailyTotals(record, today(), days),
    async clear() {
      await loaded;
      record = emptyUsage();
      lastShelfUse.clear();
      await source?.clear();
      tell();
    },
    /** Writes what is waiting at once. */
    flush: () => source?.flush(),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      unheard?.();
      listeners.clear();
    },
  };
}

export type UsageCounts = ReturnType<typeof usageCounts>;
