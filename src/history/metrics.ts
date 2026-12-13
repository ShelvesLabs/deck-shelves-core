// What Deck Shelves' own history answers about a period: the metrics its history provider declares
// and how each is counted from the records. A period counts the local days it touches in the
// query's zone, each day whole; the records' days are the device's.
import type {
  DistributionBucket,
  HistoryMetric,
  HistoryMetricKind,
  HistoryResult,
  HistorySpan,
  HistoryValue,
  PeriodQuery,
  RankEntry,
  SeriesPoint,
} from "@deck-shelves/api";
import type { Clock, Data } from "@shelveslabs/data";
import {
  type HistoryDataset,
  localDay,
  type Range,
  type HistoryResult as Row,
} from "@shelveslabs/data/history";
import {
  DISCOVERY,
  LAUNCHES,
  LIBRARY,
  PLAYTIME,
  type ShelfEventRecord,
  SHELVES,
  USAGE,
} from "./datasets";
import { dayStart, localClock, namedZone } from "../local-time";
import { RETURN_METRIC, type LaunchSource } from "./launches";
import { dayAfter, firstDay, monthsBetween, numbersOf, queryParts } from "./reads";

export const HISTORY_PROVIDER = "deck-shelves.history";
const PREFIX = `${HISTORY_PROVIDER}.`;
const PROVENANCE = "Deck Shelves";
const SOURCES: readonly LaunchSource[] = ["card", "recents", "search", "surprise", "elsewhere"];
const SOURCE_METRICS = SOURCES.map((source) => `source:${source}`);
const SHELF_METRIC = "shelf:";

type Status = "known" | "partial" | "unknown";

interface Read {
  readonly rows: readonly Row[];
  readonly covered: readonly Range[];
  readonly status: Status;
}

type Coverage = Pick<Read, "covered" | "status">;

interface Found extends Coverage {
  readonly value?: HistoryValue;
}

interface Window {
  readonly data: Data;
  readonly account: string;
  readonly query: PeriodQuery;
  readonly zone: Clock;
  /** The local days the period touches. */
  readonly days: Range;
}

// ---- days and instants

/** The zone a query names; the device's local time for a name the platform does not know. */
export const zoneOf = (name: string, local?: Clock): Clock =>
  namedZone(name) ?? local ?? localClock({ now: Date.now });

// The days as instants, cut to the period.
function spanOf(w: Window, days: Range): HistorySpan {
  const from = Math.max(dayStart(w.zone, days.from), w.query.from);
  return { from, to: Math.min(dayStart(w.zone, days.to), w.query.to) };
}

const spansOf = (w: Window, ranges: readonly Range[]) =>
  ranges.map((days) => spanOf(w, days)).filter((span) => span.from < span.to);

const lastDay = (w: Window) => localDay(w.zone, w.query.to - 1);

const inDays = (w: Window, at: number) => {
  const day = localDay(w.zone, at);
  return day >= w.days.from && day < w.days.to;
};

function yearsOf(w: Window): string[] {
  const years: string[] = [];
  for (let y = Number(w.days.from.slice(0, 4)); y <= Number(lastDay(w).slice(0, 4)); y++)
    years.push(String(y));
  return years;
}

function monthDays(w: Window, month: string): Range {
  return { from: later(`${month}-01`, w.days.from), to: earlier(monthAfter(month), w.days.to) };
}

function monthAfter(month: string): string {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, "0")}-01`;
}

const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

// ---- reads

// A dataset, or the parts of one; the parts share their coverage.
type Source = HistoryDataset | readonly HistoryDataset[];

const partsOf = (source: Source): readonly HistoryDataset[] => ("id" in source ? [source] : source);

async function rangeRead(
  w: Window,
  source: Source,
  metrics: readonly string[],
  range: Range = w.days,
): Promise<Read> {
  const read = await queryParts(w.data, partsOf(source), { account: w.account, range, metrics });
  const rows = read.ok ? read.value : [];
  const first = rows[0];
  return { rows, covered: first?.covered ?? [], status: first?.status ?? "unknown" };
}

// The first day the account holds a record of the dataset on.
async function earliest(w: Window, source: Source): Promise<string | undefined> {
  return firstDay(w.data, partsOf(source), w.account);
}

// The last observation of each entity before the period.
async function before(w: Window, source: Source, metric: string) {
  const since = await earliest(w, source);
  if (!since || since >= w.days.from) return new Map<string, number>();
  const read = await rangeRead(w, source, [metric], { from: since, to: w.days.from });
  return numbersOf(read.rows);
}

async function metricsIn(w: Window, dataset: HistoryDataset, prefix: string) {
  const ids = [...monthsBetween(w.days.from, lastDay(w)), ...yearsOf(w)];
  const place = (id: string) => ({ account: w.account, id });
  const reads = await Promise.all(ids.map((id) => w.data.readDocument(dataset, place(id))));
  const names = reads.flatMap((read) =>
    read.ok ? (read.value?.value.records ?? []).map((r) => r.metric) : [],
  );
  return [...new Set(names.filter((name) => name.startsWith(prefix)))].sort();
}

async function shelfEvents(w: Window): Promise<ShelfEventRecord[]> {
  const place = (id: string) => ({ account: w.account, id });
  const months = monthsBetween(w.days.from, lastDay(w));
  const reads = await Promise.all(months.map((id) => w.data.readDocument(SHELVES, place(id))));
  const events = reads.flatMap((read) => (read.ok ? (read.value?.value.events ?? []) : []));
  return events.filter((event) => inDays(w, event.at));
}

const once = <T>(make: () => Promise<T>) => {
  let made: Promise<T> | undefined;
  return () => {
    made ??= make();
    return made;
  };
};

// What the metrics of one query read, each read once.
function periodReads(w: Window) {
  const launches = once(() => rangeRead(w, LAUNCHES, SOURCE_METRICS));
  const shelfNames = once(() => metricsIn(w, LAUNCHES, SHELF_METRIC));
  const discovery = once(() => rangeRead(w, DISCOVERY, [RETURN_METRIC]));
  const firsts = once(async () => {
    const since = (await earliest(w, DISCOVERY)) ?? w.days.from;
    return rangeRead(w, DISCOVERY, ["first"], { from: earlier(since, w.days.from), to: w.days.to });
  });
  return {
    launches,
    shelfLaunches: once(async () => {
      const names = await shelfNames();
      return names.length ? rangeRead(w, LAUNCHES, names) : { ...(await launches()), rows: [] };
    }),
    usage: once(() => rangeRead(w, USAGE, ["shelf", "feature"])),
    discovery,
    firsts,
    playtime: once(() => rangeRead(w, PLAYTIME, ["playtime"])),
    playtimeBefore: once(() => before(w, PLAYTIME, "playtime")),
    library: once(() => rangeRead(w, LIBRARY, ["total"])),
    libraryBefore: once(() => before(w, LIBRARY, "total")),
    events: once(() => shelfEvents(w)),
  };
}

type Reads = ReturnType<typeof periodReads>;

// ---- values

function totalsBy(rows: readonly Row[], key: (row: Row) => string | undefined) {
  const totals = new Map<string, number>();
  for (const row of rows) addTo(totals, key(row), row.value);
  return totals;
}

function addTo(totals: Map<string, number>, key: string | undefined, value: unknown) {
  if (key === undefined || typeof value !== "number") return;
  totals.set(key, (totals.get(key) ?? 0) + value);
}

function countBy<T>(items: readonly T[], key: (item: T) => string | undefined) {
  const totals = new Map<string, number>();
  for (const item of items) addTo(totals, key(item), 1);
  return totals;
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

const highest = ([a, x]: [string, number], [b, y]: [string, number]) => y - x || a.localeCompare(b);

const ordered = (totals: ReadonlyMap<string, number>) =>
  [...totals].filter(([, value]) => value > 0).sort(highest);

const ranked = (totals: ReadonlyMap<string, number>): RankEntry[] =>
  ordered(totals).map(([entity, value], i) => ({ entity, value, position: i + 1 }));

const distributed = (totals: ReadonlyMap<string, number>): DistributionBucket[] =>
  ordered(totals).map(([label, value]) => ({ label, value }));

const found = (coverage: Coverage, value?: HistoryValue): Found => ({
  covered: coverage.covered,
  status: coverage.status,
  value,
});

const afterPrefix = (prefix: string) => (row: Row) => row.metric.slice(prefix.length);
const byEntity = (row: Row) => row.entity;
const ofMetric = (metric: string) => (row: Row) => (row.metric === metric ? row.entity : undefined);

// The playtime of the period by app, for the apps observed before it; how many were not.
async function playtimes(r: Reads) {
  const [now, earlierTotals] = await Promise.all([r.playtime(), r.playtimeBefore()]);
  const deltas = new Map<string, number>();
  let missing = 0;
  for (const [app, total] of numbersOf(now.rows)) {
    const base = earlierTotals.get(app);
    if (base === undefined) missing += 1;
    else deltas.set(app, Math.max(0, total - base));
  }
  return { deltas, missing, read: now };
}

async function playtimeAnswer(r: Reads, value: (deltas: Map<string, number>) => HistoryValue) {
  const { deltas, missing, read } = await playtimes(r);
  if (missing > 0 && deltas.size === 0) return found(read);
  const status = missing > 0 && read.status === "known" ? "partial" : read.status;
  return { ...found(read, value(deltas)), status };
}

async function libraryGrowth(r: Reads): Promise<Found> {
  const [now, earlierTotals] = await Promise.all([r.library(), r.libraryBefore()]);
  const base = earlierTotals.get("total");
  if (base === undefined) return found(now);
  return found(now, (numbersOf(now.rows).get("total") ?? base) - base);
}

async function firstLaunches(w: Window, r: Reads): Promise<Found> {
  const [firsts, coverage] = await Promise.all([r.firsts(), r.discovery()]);
  const inPeriod = firsts.rows.filter(
    (row) => typeof row.value === "number" && inDays(w, row.value),
  );
  return found(coverage, inPeriod.length);
}

async function launchesByMonth(w: Window, r: Reads): Promise<Found> {
  const months = monthsBetween(w.days.from, lastDay(w)).map((month) => monthDays(w, month));
  const reads = await Promise.all(
    months.map((days) => rangeRead(w, LAUNCHES, SOURCE_METRICS, days)),
  );
  const points = reads.flatMap((read, i): SeriesPoint[] =>
    read.status === "unknown" ? [] : [{ ...spanOf(w, months[i] as Range), value: sumOf(read) }],
  );
  return found(await r.launches(), points);
}

const sumOf = (read: Read) => sum(totalsBy(read.rows, byEntity).values());

async function shelfEventsBy(r: Reads, key: (e: ShelfEventRecord) => string | undefined) {
  const [events, coverage] = await Promise.all([r.events(), r.launches()]);
  return { totals: countBy(events, key), coverage };
}

type Answer = (r: Reads, w: Window) => Promise<Found>;

const fromLaunches =
  (value: (read: Read) => HistoryValue): Answer =>
  async (r) => {
    const read = await r.launches();
    return found(read, value(read));
  };

const fromUsage =
  (metric: string): Answer =>
  async (r) => {
    const read = await r.usage();
    return found(read, ranked(totalsBy(read.rows, ofMetric(metric))));
  };

const fromEvents =
  (
    key: (e: ShelfEventRecord) => string | undefined,
    shape: typeof ranked | typeof distributed,
  ): Answer =>
  async (r) => {
    const { totals, coverage } = await shelfEventsBy(r, key);
    return found(coverage, shape(totals));
  };

const ANSWERS: ReadonlyMap<string, [string, HistoryMetricKind, string, Answer]> = new Map(
  Object.entries({
    launches: ["Launches", "count", "launches", fromLaunches(sumOf)],
    gamesLaunched: [
      "Games launched",
      "count",
      "games",
      fromLaunches((read) => ordered(totalsBy(read.rows, byEntity)).length),
    ],
    launchesBySource: [
      "Launches by source",
      "distribution",
      "launches",
      fromLaunches((read) => distributed(totalsBy(read.rows, afterPrefix("source:")))),
    ],
    launchesByGame: [
      "Launches by game",
      "rank",
      "launches",
      fromLaunches((read) => ranked(totalsBy(read.rows, byEntity))),
    ],
    launchesByShelf: [
      "Launches by shelf",
      "rank",
      "launches",
      async (r) => {
        const read = await r.shelfLaunches();
        return found(read, ranked(totalsBy(read.rows, afterPrefix(SHELF_METRIC))));
      },
    ],
    launchesByMonth: ["Launches by month", "series", "launches", (r, w) => launchesByMonth(w, r)],
    firstLaunches: [
      "Games launched for the first time",
      "count",
      "games",
      (r, w) => firstLaunches(w, r),
    ],
    returns: [
      "Returns",
      "count",
      "returns",
      async (r) => {
        const read = await r.discovery();
        return found(read, sum(totalsBy(read.rows, byEntity).values()));
      },
    ],
    playtime: ["Playtime", "duration", "minutes", (r) => playtimeAnswer(r, (d) => sum(d.values()))],
    playtimeByGame: ["Playtime by game", "rank", "minutes", (r) => playtimeAnswer(r, ranked)],
    libraryGrowth: ["Library growth", "count", "games", libraryGrowth],
    shelfUses: ["Shelf uses", "rank", "uses", fromUsage("shelf")],
    featureUses: ["Feature uses", "rank", "uses", fromUsage("feature")],
    shelfEvents: ["Shelf events", "distribution", "events", fromEvents((e) => e.kind, distributed)],
    shelfEventsByOrigin: [
      "Shelf events by origin",
      "distribution",
      "events",
      fromEvents((e) => e.origin, distributed),
    ],
    shelfEdits: [
      "Shelf edits",
      "rank",
      "events",
      fromEvents((e) => (e.origin === "user" ? e.shelf : undefined), ranked),
    ],
  } satisfies Record<string, [string, HistoryMetricKind, string, Answer]>),
);

/** The metrics the history provider declares, in the order they are listed. */
export const HISTORY_METRICS: readonly HistoryMetric[] = [...ANSWERS].map(
  ([name, [displayName, kind, unit]]) =>
    ({
      id: `${PREFIX}${name}`,
      displayName,
      kind,
      unit,
      schemaVersion: 1,
      scopes: ["signed-in"],
    }) as HistoryMetric,
);

// ---- results

export interface Answering {
  readonly data: Data;
  readonly account: string;
  readonly query: PeriodQuery;
  /** Rises with each write and removal of the history. */
  readonly revision: string;
  readonly at: number;
  /** The device's local time, for a zone the platform does not know. */
  readonly local?: Clock;
}

const resultBase = (id: string, covered: HistorySpan[], o: Pick<Answering, "revision" | "at">) => ({
  id,
  covered,
  revision: o.revision,
  observedAt: o.at,
  provenance: PROVENANCE,
  confidence: "observed" as const,
});

/** `unknown` for each metric, as when the account the history is kept under is not known. */
export const unknownResults = (
  metrics: readonly string[],
  o: Pick<Answering, "revision" | "at">,
): HistoryResult[] => metrics.map((id) => ({ ...resultBase(id, [], o), status: "unknown" }));

function resultOf(w: Window, id: string, f: Found | undefined, o: Answering): HistoryResult {
  const covered = f ? spansOf(w, f.covered) : [];
  if (!f || f.status === "unknown" || f.value === undefined)
    return { ...resultBase(id, covered, o), status: "unknown" };
  return { ...resultBase(id, covered, o), status: f.status, value: f.value } as HistoryResult;
}

function windowOf(o: Answering): Window | undefined {
  const { query } = o;
  if (!(query.to > query.from)) return undefined;
  const zone = zoneOf(query.timeZone, o.local);
  const days = { from: localDay(zone, query.from), to: dayAfter(localDay(zone, query.to - 1)) };
  return { data: o.data, account: o.account, query, zone, days };
}

/** Each metric asked over the period, from the account's records. */
export async function answerPeriod(o: Answering): Promise<HistoryResult[]> {
  const w = windowOf(o);
  if (!w) return unknownResults(o.query.metrics, o);
  const r = periodReads(w);
  const answer = async (id: string) => {
    const entry = id.startsWith(PREFIX) ? ANSWERS.get(id.slice(PREFIX.length)) : undefined;
    const f = entry ? await entry[3](r, w).catch(() => undefined) : undefined;
    return resultOf(w, id, f, o);
  };
  return Promise.all(o.query.metrics.map(answer));
}
