// Deck Shelves' own history provider, of the same shape as any plugin's, so the recap and the
// screens read its metrics through the period query like the others'.
import type { HistoryProviderDescriptor, HistoryResult, PeriodQuery } from "@deck-shelves/api";
import { HISTORY_METRICS, HISTORY_PROVIDER, unknownResults } from "./metrics";

export interface HistoryAnswers {
  answer(query: PeriodQuery): Promise<HistoryResult[]>;
  /** Hears each write and removal of the history. */
  subscribe(listener: () => void): () => void;
}

/** The provider over the history found when it is asked; `unknown` for everything without one. */
export function historyProvider(
  history: (() => HistoryAnswers | undefined) | undefined,
  now: () => number,
): HistoryProviderDescriptor {
  return {
    id: HISTORY_PROVIDER,
    displayName: "Deck Shelves",
    metrics: HISTORY_METRICS,
    resolve: async (query) =>
      (await history?.()?.answer(query)) ??
      unknownResults(query.metrics, { revision: "", at: now() }),
    subscribe: (onChange) => history?.()?.subscribe(() => onChange({})) ?? (() => {}),
  };
}
