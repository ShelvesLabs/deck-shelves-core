// What a history provider answered, checked against the metric it declared: a value of the wrong
// kind, a known result without a value or coverage outside the period reads unknown, and nothing
// stands in for a value that is not there.
import type {
  HistoryMetric,
  HistoryMetricKind,
  HistoryResult,
  HistorySpan,
  PeriodQuery,
} from "@deck-shelves/api";

type Doc = Record<string, unknown>;
type Unanswered = "unknown" | "unavailable" | "error";

const isDoc = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const listOf = (value: unknown, check: (item: Doc) => boolean) =>
  Array.isArray(value) && value.every((item) => isDoc(item) && check(item));

const isRankEntry = (e: Doc) =>
  typeof e.entity === "string" &&
  isNumber(e.value) &&
  Number.isInteger(e.position) &&
  (e.position as number) >= 1;
const isSpan = (e: Doc) => isNumber(e.from) && isNumber(e.to) && e.from < e.to;
const isPoint = (e: Doc) => isSpan(e) && isNumber(e.value);
const isBucket = (e: Doc) => typeof e.label === "string" && isNumber(e.value);

const FITS: Readonly<Record<HistoryMetricKind, (value: unknown) => boolean>> = {
  count: isNumber,
  duration: (value) => isNumber(value) && value >= 0,
  ratio: (value) => isNumber(value) && value >= 0 && value <= 1,
  rank: (value) => listOf(value, isRankEntry),
  series: (value) => listOf(value, isPoint),
  distribution: (value) => listOf(value, isBucket),
};

const WITHOUT_VALUE: ReadonlySet<unknown> = new Set(["unknown", "unavailable", "error"]);
const CONFIDENCE: ReadonlySet<unknown> = new Set(["observed", "estimated"]);

const inside = (span: Doc, period: HistorySpan) =>
  isSpan(span) && (span.from as number) >= period.from && (span.to as number) <= period.to;

const coveredIn = (covered: unknown, period: HistorySpan): covered is HistorySpan[] =>
  listOf(covered, (span) => inside(span, period));

/** A result the broker gives itself, for a metric it did not get an answer for. */
export function blank(
  id: string,
  status: Unanswered,
  provenance: string,
  at: number,
): HistoryResult {
  return { id, status, covered: [], revision: "", observedAt: at, provenance };
}

function base(raw: Doc, covered: HistorySpan[], provider: string) {
  return {
    id: raw.id as string,
    covered: covered.map((span) => ({ from: span.from, to: span.to })),
    revision: String(raw.revision ?? ""),
    observedAt: isNumber(raw.observedAt) ? raw.observedAt : 0,
    provenance: typeof raw.provenance === "string" ? raw.provenance : provider,
    ...(CONFIDENCE.has(raw.confidence) && { confidence: raw.confidence as "observed" }),
  };
}

function withStatus(metric: HistoryMetric, raw: Doc, covered: HistorySpan[], provider: string) {
  const status = raw.status;
  if (WITHOUT_VALUE.has(status))
    return { ...base(raw, covered, provider), status } as HistoryResult;
  const valued = status === "known" || status === "partial";
  if (!valued || !FITS[metric.kind](raw.value)) return undefined;
  return { ...base(raw, covered, provider), status, value: raw.value } as HistoryResult;
}

/** The result as the metric's kind and the period allow it, or undefined when it does not fit. */
export function fitted(
  metric: HistoryMetric,
  raw: unknown,
  query: PeriodQuery,
  provider: string,
): HistoryResult | undefined {
  if (!isDoc(raw) || !coveredIn(raw.covered, query)) return undefined;
  return withStatus(metric, raw, raw.covered, provider);
}

const idOf = (raw: unknown) => (isDoc(raw) && typeof raw.id === "string" ? raw.id : undefined);

/** The provider's answer by metric id, the first of each id; none when it is not a list. */
export function answersById(answer: unknown): Map<string, unknown> | undefined {
  if (!Array.isArray(answer)) return undefined;
  const byId = new Map<string, unknown>();
  for (const raw of [...answer].reverse()) {
    const id = idOf(raw);
    if (id !== undefined) byId.set(id, raw);
  }
  return byId;
}
