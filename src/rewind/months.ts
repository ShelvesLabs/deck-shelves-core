// Deck Shelves' own figures for an edition, asked of its history provider month by month through
// the period query, so the archive keeps what generates them again; the year's figures are the
// months joined.
import type {
  DistributionBucket,
  HistoryMetricKind,
  HistoryResult,
  HistorySpan,
  HistoryValue,
  RankEntry,
} from "@deck-shelves/api";
import type { Clock } from "@shelveslabs/data";
import { localDay } from "@shelveslabs/data/history";
import type { PeriodAnswer, PeriodAsk } from "../broker/periods";
import { HISTORY_METRICS, HISTORY_PROVIDER } from "../history/metrics";
import { dayStart } from "../local-time";
import { dayAfter, monthsBetween } from "../history/reads";
import type { Coverage, DayRange, EditionMetric, MonthInput, MonthResult } from "./edition";

export type Ask = (ask: PeriodAsk) => Promise<PeriodAnswer>;

const DAY_MS = 86_400_000;
const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;

/** The figures every other DS figure is made from. */
export const INPUTS = [
  "launchesBySource",
  "launchesByGame",
  "launchesByShelf",
  "firstLaunches",
  "returns",
  "playtimeByGame",
  "libraryGrowth",
  "shelfUses",
  "featureUses",
  "shelfEvents",
  "shelfEventsByOrigin",
  "shelfEdits",
].map(own);

// The figures whose coverage says which days an edition covers: launches and the uses, which the
// earlier line's records hold.
const COVERING = [own("launches"), own("shelfUses")];

const KINDS = new Map<string, HistoryMetricKind>(HISTORY_METRICS.map((m) => [m.id, m.kind]));

export const spanOf = (zone: Clock, days: DayRange): HistorySpan => ({
  from: dayStart(zone, days.from),
  to: dayStart(zone, days.to),
});

const ownResults = (answer: PeriodAnswer) =>
  answer.providers.find((p) => p.provider === HISTORY_PROVIDER)?.results ?? [];

const valued = (r: { status: string; value?: unknown }) =>
  (r.status === "known" || r.status === "partial") && r.value !== undefined;

const monthResult = (r: HistoryResult): MonthResult =>
  valued(r)
    ? { status: r.status as "known" | "partial", value: r.value, covered: r.covered }
    : { status: "unknown", covered: [] };

// ---- coverage

/** The spans in order, overlapping and touching ones joined. */
function joinSpans(spans: readonly HistorySpan[]): HistorySpan[] {
  const out: HistorySpan[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && span.from <= last.to)
      out[out.length - 1] = { ...last, to: Math.max(last.to, span.to) };
    else out.push({ ...span });
  }
  return out;
}

function daysIn(zone: Clock, span: HistorySpan): number {
  let days = 0;
  for (let day = localDay(zone, span.from); dayStart(zone, day) < span.to; day = dayAfter(day))
    days += 1;
  return days;
}

const countDays = (zone: Clock, range: DayRange) => daysIn(zone, spanOf(zone, range));

/** The days the covered spans of the year hold, up to the edition's end. */
export function coverageOf(zone: Clock, spans: readonly HistorySpan[], year: DayRange): Coverage {
  const joined = joinSpans(spans);
  const days = joined.reduce((total, span) => total + daysIn(zone, span), 0);
  const first = joined[0] && localDay(zone, joined[0].from);
  const end = joined.at(-1);
  const last = end && localDay(zone, end.to - 1);
  const share = days / Math.max(1, countDays(zone, year));
  return { spans: joined, first, last, days, share, partial: first !== year.from || share < 1 };
}

/** The spans the year's history covers, as Deck Shelves' provider reports them. */
export async function coveredSpans(ask: Ask, zone: Clock, year: DayRange): Promise<HistorySpan[]> {
  const answer = await ask({
    ...spanOf(zone, year),
    providers: [HISTORY_PROVIDER],
    metrics: COVERING,
  });
  return joinSpans(ownResults(answer).flatMap((r) => (valued(r) ? r.covered : [])));
}

// ---- the months

/** The months of the period, each cut to it. */
export function monthRanges(period: DayRange): DayRange[] {
  return monthsBetween(period.from, daysBeforeEnd(period)).map((month) => ({
    from: later(`${month}-01`, period.from),
    to: earlier(firstOfNext(month), period.to),
  }));
}

const daysBeforeEnd = (period: DayRange) =>
  new Date(Date.parse(`${period.to}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

function firstOfNext(month: string): string {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, "0")}-01`;
}

const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

async function monthInput(ask: Ask, zone: Clock, days: DayRange): Promise<MonthInput> {
  const span = spanOf(zone, days);
  const answer = await ask({ ...span, providers: [HISTORY_PROVIDER], metrics: INPUTS });
  const results = Object.fromEntries(ownResults(answer).map((r) => [r.id, monthResult(r)]));
  return { month: days.from.slice(0, 7), span, results };
}

/** Each month's inputs; the provider answers each month apart. */
export const monthInputs = (ask: Ask, zone: Clock, period: DayRange) =>
  Promise.all(monthRanges(period).map((days) => monthInput(ask, zone, days)));

// What the archive held for a metric the history no longer answers.
function pick(fresh: MonthResult | undefined, kept: MonthResult | undefined): MonthResult {
  if (fresh && valued(fresh)) return fresh;
  if (kept && valued(kept)) return { ...kept, kept: true };
  return fresh ?? { status: "unknown", covered: [] };
}

function joinMonth(fresh: MonthInput | undefined, kept: MonthInput | undefined): MonthInput {
  const base = (fresh ?? kept) as MonthInput;
  const ids = new Set([...Object.keys(fresh?.results ?? {}), ...Object.keys(kept?.results ?? {})]);
  const results = Object.fromEntries(
    [...ids].map((id) => [id, pick(fresh?.results[id], kept?.results[id])]),
  );
  return { ...base, results };
}

/** The fresh months, with the archive's values where the history no longer has them. */
export function withArchived(
  fresh: readonly MonthInput[],
  kept: readonly MonthInput[] = [],
): MonthInput[] {
  const months = [...new Set([...fresh, ...kept].map((m) => m.month))].sort();
  const find = (list: readonly MonthInput[], month: string) => list.find((m) => m.month === month);
  return months.map((month) => joinMonth(find(fresh, month), find(kept, month)));
}

// ---- joining the months

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

function totals<T>(
  lists: readonly (readonly T[])[],
  key: (item: T) => string,
  value: (item: T) => number,
) {
  const out = new Map<string, number>();
  for (const item of lists.flat()) out.set(key(item), (out.get(key(item)) ?? 0) + value(item));
  return [...out].filter(([, v]) => v > 0).sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}

const ranked = (lists: readonly (readonly RankEntry[])[]): RankEntry[] =>
  totals(
    lists,
    (e) => e.entity,
    (e) => e.value,
  ).map(([entity, value], i) => ({
    entity,
    value,
    position: i + 1,
  }));

const distributed = (lists: readonly (readonly DistributionBucket[])[]): DistributionBucket[] =>
  totals(
    lists,
    (b) => b.label,
    (b) => b.value,
  ).map(([label, value]) => ({ label, value }));

function joinValues(kind: HistoryMetricKind | undefined, values: readonly HistoryValue[]) {
  if (kind === "rank") return ranked(values as RankEntry[][]);
  if (kind === "distribution") return distributed(values as DistributionBucket[][]);
  return sum(values as number[]);
}

/** One metric over every month: known when each month is, unknown when none has a value. */
export function joined(inputs: readonly MonthInput[], id: string): EditionMetric | undefined {
  const results = inputs.map((m) => m.results[id]);
  const withValue = results.filter((r): r is MonthResult => r !== undefined && valued(r));
  if (withValue.length === 0) return undefined;
  const known = withValue.length === inputs.length && withValue.every((r) => r.status === "known");
  return {
    id,
    status: known ? "known" : "partial",
    value: joinValues(
      KINDS.get(id),
      withValue.map((r) => r.value as HistoryValue),
    ),
    covered: joinSpans(withValue.flatMap((r) => r.covered)),
    provenance: "deck-shelves",
    ...(withValue.some((r) => r.kept) && { kept: true }),
  };
}

const valuesOf = <T>(m: EditionMetric | undefined) => (m?.value ?? []) as readonly T[];
const sumOf = (list: readonly { value: number }[]) => sum(list.map((e) => e.value));

function monthSeries(inputs: readonly MonthInput[]) {
  const source = own("launchesBySource");
  return inputs.flatMap((m) => {
    const r = m.results[source];
    return r && valued(r) ? [{ ...m.span, value: sumOf(r.value as DistributionBucket[]) }] : [];
  });
}

// The figures the provider also gives that the inputs already hold: each from one input.
const MADE: readonly [
  string,
  string,
  (m: EditionMetric, inputs: readonly MonthInput[]) => HistoryValue,
][] = [
  ["launches", "launchesBySource", (m) => sumOf(valuesOf<DistributionBucket>(m))],
  ["gamesLaunched", "launchesByGame", (m) => valuesOf<RankEntry>(m).length],
  ["launchesByMonth", "launchesBySource", (_, inputs) => monthSeries(inputs)],
  ["playtime", "playtimeByGame", (m) => sumOf(valuesOf<RankEntry>(m))],
];

/** Every DS figure of the edition with a value, by id. */
export function ownMetrics(inputs: readonly MonthInput[]): Map<string, EditionMetric> {
  const found = INPUTS.map((id) => joined(inputs, id)).filter((m) => m !== undefined);
  const out = new Map(found.map((m) => [m.id, m]));
  for (const [name, from, value] of MADE) {
    const base = out.get(own(from));
    if (base) out.set(own(name), { ...base, id: own(name), value: value(base, inputs) });
  }
  return out;
}
