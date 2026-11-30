// Reference consumer B: a plugin that registers through the package's lifecycle client, before
// Deck Shelves has loaded.
import { type DeckShelvesPublicAPI, register } from "@deck-shelves/api";

export const METACRITIC: Readonly<Record<string, number>> = { 1: 71, 2: 93, 3: 85, 5: 60 };

export interface ConsumerB {
  api?: DeckShelvesPublicAPI;
  cancel: () => void;
}

export function startConsumerB(): ConsumerB {
  const seen: Partial<ConsumerB> = {};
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
      api.registerWidgetProvider({ id: "refb.badge", displayName: "Badge", render: () => null });
      api.getShelves();
      api.refreshShelf("s-scored");
    },
  });
  return seen as ConsumerB;
}
