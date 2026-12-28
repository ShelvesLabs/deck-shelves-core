// The earlier line's records in the history: copied once, unassigned, each as it was, and joined
// to an account only when the user confirms it on this device.
import type { Data, Transaction } from "@shelveslabs/data";
import {
  type HistoryRecord,
  mergeHistory,
  type Origin,
  removeHistory,
  type Segment,
} from "@shelveslabs/data/history";
import { HISTORY_KEY as PLAY_HISTORY_KEY } from "../game-lists/lists";
import { nextDay } from "../local-time";
import type { LibraryApp, StoragePort } from "../ports";
import type { ShelfHistoryDay } from "../usage/statistics";
import type { UsageRecord } from "../usage/usage";
import {
  EARLIER,
  GAMES,
  type Games,
  joinMonths,
  SHELVES,
  type ShelvesMonth,
  USAGE,
} from "./datasets";
import { idsOf } from "./reads";

export const UNASSIGNED = "unassigned";
export const MIGRATED_KEY = "history-migrated-v1";
export const DECISION_KEY = "history-unassigned-v1";

const METRIC = { shelfViews: "shelf", cardLaunches: "card", featureUse: "feature" } as const;

type Buckets = keyof typeof METRIC;

/** What the earlier line's copy left in the Storage port. */
export interface EarlierCopies {
  readonly usage?: UsageRecord;
  readonly shelves: readonly ShelfHistoryDay[];
  readonly launched: readonly number[];
  readonly device?: unknown;
}

const isUsage = (value: unknown): value is UsageRecord =>
  (value as UsageRecord | undefined)?.v === 1 && typeof (value as UsageRecord).days === "object";

const appIds = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((id): id is number => Number.isInteger(id) && id > 0) : [];

/** The copies, read where the earlier line's copy wrote them. */
export async function earlierCopies(
  storage: StoragePort,
  keys: { usage: string; shelves: string; device: string },
  copied: readonly string[],
): Promise<EarlierCopies> {
  const read = (key: string) => storage.read(key).catch(() => undefined);
  const usage = await read(keys.usage);
  const shelves = await read(keys.shelves);
  const play = copied.find((key) => key.startsWith(`${PLAY_HISTORY_KEY}:`));
  return {
    usage: isUsage(usage) ? usage : undefined,
    shelves: Array.isArray(shelves) ? (shelves as ShelfHistoryDay[]) : [],
    launched: play ? appIds(await read(play)) : [],
    device: await read(keys.device),
  };
}

type Make = (metric: string, entity: string, value: number) => HistoryRecord;

function dayRecords(day: UsageRecord["days"][string], make: Make): HistoryRecord[] {
  return (Object.keys(METRIC) as Buckets[]).flatMap((bucket) =>
    Object.entries(day[bucket] ?? {})
      .filter(([, value]) => Number.isInteger(value) && value > 0)
      .map(([entity, value]) => make(METRIC[bucket], entity, value)),
  );
}

function usageRecords(usage: UsageRecord | undefined, origin: Origin, at: number) {
  return Object.entries(usage?.days ?? {}).flatMap(([period, day]) =>
    dayRecords(day, (metric, entity, value) => ({
      origin,
      period,
      metric,
      entity,
      kind: "count",
      value,
      revision: 1,
      at,
    })),
  );
}

function byMonth(records: readonly HistoryRecord[]): Map<string, HistoryRecord[]> {
  const out = new Map<string, HistoryRecord[]>();
  for (const r of records)
    out.set(r.period.slice(0, 7), [...(out.get(r.period.slice(0, 7)) ?? []), r]);
  return out;
}

const sameOrigin = (a: Origin, b: Origin) => a.device === b.device && a.epoch === b.epoch;

// The month's records of this copy in place of any it wrote before, so a second run adds nothing.
function usageSegment(current: Segment | undefined, records: HistoryRecord[], origin: Origin) {
  const days = [...new Set(records.map((r) => r.period))];
  const keep = (current?.records ?? []).filter((r) => !sameOrigin(r.origin, origin));
  return {
    records: [...keep, ...records],
    coverage: [
      ...(current?.coverage ?? []).filter((c) => !sameOrigin(c.origin, origin)),
      ...days.map((day) => ({ origin, range: { from: day, to: nextDay(day) } })),
    ],
    tombstones: current?.tombstones ?? [],
  };
}

function shelvesMonths(days: readonly ShelfHistoryDay[]): Map<string, ShelvesMonth> {
  const months = new Map<string, ShelvesMonth>();
  for (const { date, shelves, games } of days) {
    const id = date.slice(0, 7);
    const month = months.get(id) ?? { events: [], days: [] };
    const day = { day: date, utc: true, count: shelves, slots: games };
    months.set(id, { ...month, days: [...month.days, day] });
  }
  return months;
}

function gamesOf(launched: readonly number[], apps: readonly LibraryApp[], day: string): Games {
  const byId = new Map(apps.map((a) => [a.appId, a]));
  const known = launched.flatMap((id) => {
    const app = byId.get(id);
    return app
      ? [[String(id), { name: app.name, steam: app.kind !== "shortcut", day }] as const]
      : [];
  });
  return { apps: Object.fromEntries(known) };
}

export interface MigrationInput {
  readonly copies: EarlierCopies;
  readonly origin: Origin;
  readonly at: number;
  readonly day: string;
  readonly apps: readonly LibraryApp[];
}

function gather(t: Transaction, input: MigrationInput, usage: HistoryRecord[]) {
  const { copies, origin } = input;
  const place = (id?: string) => ({ account: UNASSIGNED, ...(id ? { id } : {}) });
  for (const [id, records] of byMonth(usage))
    t.update(USAGE, (current) => usageSegment(current, records, origin), place(id));
  for (const [id, month] of shelvesMonths(copies.shelves))
    t.update(SHELVES, (current) => joinMonths(current, month), place(id));
  const games = gamesOf(copies.launched, input.apps, input.day);
  t.update(GAMES, (current) => GAMES.reconcile.merge(current, games), place());
  t.write(EARLIER, { launched: [...copies.launched], device: copies.device, copiedAt: input.at });
}

const usageTotal = (records: readonly HistoryRecord[]) =>
  records.reduce((total, r) => total + (r.value as number), 0);

/** The usage the copy holds now under the unassigned key, of this copy's origin. */
async function storedTotal(data: Data, months: readonly string[], origin: Origin) {
  let total = 0;
  for (const id of months) {
    const read = await data.readDocument(USAGE, { account: UNASSIGNED, id });
    const records = read.ok ? (read.value?.value.records ?? []) : [];
    total += usageTotal(records.filter((r) => sameOrigin(r.origin, origin)));
  }
  return total;
}

/**
 * Migrates the copies in one commit, then checks the counts: true once the usage reads back equal
 * to the copy's. Running it again changes nothing.
 */
export async function migrateEarlier(data: Data, input: MigrationInput): Promise<boolean> {
  const usage = usageRecords(input.copies.usage, input.origin, input.at);
  const saved = await data.transaction((t) => gather(t, input, usage));
  if (!saved.ok) return false;
  const months = [...new Set(usage.map((r) => r.period.slice(0, 7)))];
  return (await storedTotal(data, months, input.origin)) === usageTotal(usage);
}

async function segmentsOf(data: Data) {
  const listed = await data.listDocuments(USAGE, { account: UNASSIGNED });
  const ids = listed.ok ? listed.value : [];
  const out: { id: string; segment: Segment }[] = [];
  for (const id of ids) {
    const read = await data.readDocument(USAGE, { account: UNASSIGNED, id });
    if (read.ok && read.value) out.push({ id, segment: read.value.value });
  }
  return out;
}

async function unassignedMonths(data: Data) {
  const out: [string, ShelvesMonth][] = [];
  for (const id of await idsOf(data, SHELVES, UNASSIGNED)) {
    const read = await data.readDocument(SHELVES, { account: UNASSIGNED, id });
    if (read.ok && read.value) out.push([id, read.value.value]);
  }
  return out;
}

async function moveDocuments(data: Data, account: string) {
  const months = await unassignedMonths(data);
  const games = await data.readDocument(GAMES, { account: UNASSIGNED });
  const found = games.ok ? games.value?.value : undefined;
  return data.transaction((t) => {
    for (const [id, month] of months) {
      t.update(SHELVES, (current) => joinMonths(current, month), { account, id });
      t.remove(SHELVES, { account: UNASSIGNED, id });
    }
    if (found) t.update(GAMES, (current) => GAMES.reconcile.merge(current, found), { account });
    t.remove(GAMES, { account: UNASSIGNED });
  });
}

/** Joins every unassigned record to the account; the earlier line's own copy stays as it was. */
export async function joinUnassigned(data: Data, account: string): Promise<boolean> {
  const segments = await segmentsOf(data);
  const merged = await mergeHistory(
    data,
    USAGE,
    segments.map(({ id, segment }) => ({ account, id, segment })),
  );
  if (!merged.ok) return false;
  const removed = await removeHistory(data, USAGE, { account: UNASSIGNED });
  return removed.ok && (await moveDocuments(data, account)).ok;
}
