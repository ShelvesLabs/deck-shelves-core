// The other plugins' figures: the metrics their history providers declare with an official meaning,
// asked through the period query for each account scope they answer. A provider that fails, runs
// out of time or answers out of shape gives nothing.
import type {
  AccountScope,
  HistoryMetric,
  HistoryProviderDescriptor,
  HistoryResult,
  HistorySpan,
} from "@deck-shelves/api";
import type { ProviderResults } from "../broker/periods";
import { HISTORY_PROVIDER } from "../history/metrics";
import { type EditionMetric, OFFICIAL_SEMANTICS } from "./edition";
import type { Ask } from "./months";

export interface OfficialMetric {
  readonly provider: string;
  readonly metric: HistoryMetric;
}

const OFFICIAL = new Set<string>(OFFICIAL_SEMANTICS);

/** The metrics with an official meaning, of every provider but Deck Shelves', in their order. */
export function officialMetrics(providers: readonly HistoryProviderDescriptor[]): OfficialMetric[] {
  return providers
    .filter((p) => p.id !== HISTORY_PROVIDER)
    .flatMap((p) =>
      p.metrics
        .filter((m) => m.semantic !== undefined && OFFICIAL.has(m.semantic))
        .map((metric) => ({ provider: p.id, metric })),
    );
}

export interface ExternalRead {
  readonly metrics: readonly EditionMetric[];
  /** The answers for the account signed in, and for the device where only it is answered. */
  readonly answers: readonly ProviderResults[];
}

const valued = (r: HistoryResult) => r.status === "known" || r.status === "partial";

function figure(found: OfficialMetric, result: HistoryResult, scope: AccountScope): EditionMetric {
  return {
    id: result.id,
    status: result.status as "known" | "partial",
    value: result.value as NonNullable<HistoryResult["value"]>,
    covered: result.covered,
    provenance: found.provider,
    scope,
    semantic: found.metric.semantic,
    unit: found.metric.unit,
    source: result.provenance,
  };
}

async function readScope(
  ask: Ask,
  span: HistorySpan,
  asked: readonly OfficialMetric[],
  scope: AccountScope,
) {
  const metrics = asked.filter((m) => m.metric.scopes.includes(scope));
  if (metrics.length === 0) return { figures: [], answers: [] };
  const providers = [...new Set(metrics.map((m) => m.provider))];
  const answer = await ask({ ...span, providers, metrics: metrics.map((m) => m.metric.id), scope });
  const byId = new Map(metrics.map((m) => [m.metric.id, m]));
  const figures = answer.providers.flatMap((p) =>
    p.results.filter(valued).flatMap((r) => {
      const found = byId.get(r.id);
      return found?.provider === p.provider ? [figure(found, r, scope)] : [];
    }),
  );
  return { figures, answers: answer.providers };
}

// A device answer is kept as a summary only for a metric the account itself is not answered for.
const deviceOnly = (answers: readonly ProviderResults[], asked: readonly OfficialMetric[]) =>
  answers.map((p) => ({
    provider: p.provider,
    results: p.results.filter(
      (r) => !asked.find((m) => m.metric.id === r.id)?.metric.scopes.includes("signed-in"),
    ),
  }));

/** Every official figure the providers answer over the span, each with its scope. */
export async function readExternal(
  ask: Ask,
  span: HistorySpan,
  asked: readonly OfficialMetric[],
): Promise<ExternalRead> {
  const [own, device] = await Promise.all([
    readScope(ask, span, asked, "signed-in"),
    readScope(ask, span, asked, "device"),
  ]);
  return {
    metrics: [...own.figures, ...device.figures],
    answers: [...own.answers, ...deviceOnly(device.answers, asked)],
  };
}

const sameFigure = (a: EditionMetric, b: EditionMetric) =>
  a.id === b.id && a.provenance === b.provenance && a.scope === b.scope;

/** The fresh figures, with the archive's where a provider no longer answers. */
export function keptFigures(
  fresh: readonly EditionMetric[],
  archived: readonly EditionMetric[] = [],
): EditionMetric[] {
  const lost = archived.filter((a) => !fresh.some((f) => sameFigure(f, a)));
  return [...fresh, ...lost.map((m) => ({ ...m, kept: true }))];
}
