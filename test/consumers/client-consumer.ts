// Reference consumer B: a plugin that registers through the package's lifecycle client, before
// Deck Shelves has loaded.
import {
  type DeckShelvesPublicAPI,
  type HistoryProviderDescriptor,
  type HistoryResult,
  type PeriodQuery,
  type PublicShelfResult,
  register,
} from "@deck-shelves/api";

export const METACRITIC: Readonly<Record<string, number>> = { 1: 71, 2: 93, 3: 85, 5: 60 };
export const LOG_START = Date.parse("2026-10-10T00:00:00Z");
export const SESSIONS = 4;

// Its log starts on the 10th, so any earlier period is only partly covered.
async function playLog(query: PeriodQuery): Promise<HistoryResult[]> {
  const from = Math.max(query.from, LOG_START);
  const status = from > query.from ? "partial" : "known";
  const covered = from < query.to ? [{ from, to: query.to }] : [];
  return query.metrics.map((id) => ({
    id,
    status,
    value: SESSIONS,
    covered,
    revision: "1",
    observedAt: query.to,
    provenance: "Play log",
  }));
}

const PLAY_LOG: HistoryProviderDescriptor = {
  id: "refbplay",
  displayName: "Play log",
  metrics: [
    {
      id: "refbplay.sessions",
      displayName: "Sessions",
      kind: "count",
      unit: "sessions",
      schemaVersion: 1,
      scopes: ["signed-in"],
    },
  ],
  resolve: playLog,
};

export interface ConsumerB {
  api?: DeckShelvesPublicAPI;
  cancel: () => void;
  /** Each result of the shelf it follows. */
  readonly followed: PublicShelfResult[];
  /** The page of that shelf's second and third games, as read at the last result. */
  page?: PublicShelfResult | null;
  /** What a shelf nothing shows read then. */
  unshown?: PublicShelfResult | null;
}

export function startConsumerB(): ConsumerB {
  const seen: Partial<ConsumerB> & Pick<ConsumerB, "followed"> = { followed: [] };
  seen.cancel = register({
    name: "reference-b",
    onMount(api) {
      seen.api = api;
      api.registerShelfSource({
        id: "refb.trending",
        displayName: "Trending",
        resolve: () => [5, 2],
      });
      api.registerDataProvider({
        id: "refbmeta",
        displayName: "Metadata",
        fields: [
          {
            id: "refbmeta.score",
            scope: "game",
            type: "number",
            displayName: "Score",
            uses: ["filter", "sort"],
            dependsOnAccount: false,
          },
        ],
        async resolve(query) {
          const cells = Object.fromEntries(
            query.entities.map((e) => [
              e,
              {
                "refbmeta.score":
                  e in METACRITIC
                    ? { known: true as const, value: METACRITIC[e] as number }
                    : { known: false as const },
              },
            ]),
          );
          return { cells, complete: true };
        },
      });
      api.registerStatisticsProvider({
        id: "refb.stats",
        displayName: "Scores",
        resolve: () => [
          { id: "scored", label: "Scored games", value: Object.keys(METACRITIC).length },
        ],
      });
      api.registerHistoryProvider(PLAY_LOG);
      api.registerWidgetProvider({ id: "refb.badge", displayName: "Badge", render: () => null });
      api.getShelves();
      api.refreshShelf("s-scored");
      // A core of an earlier contract has no shelf results, so the plugin looks for them first.
      api.subscribeShelfResult?.("s-weekend", (result) => {
        seen.followed.push(result);
        seen.page = api.getShelfResult("s-weekend", { offset: 1, size: 2 });
        seen.unshown = api.getShelfResult("s-picks");
      });
    },
  });
  return seen as ConsumerB;
}
