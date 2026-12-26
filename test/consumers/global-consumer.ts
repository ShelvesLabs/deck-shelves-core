// Reference consumer A: a plugin that talks to the runtime global directly, with no client. Its
// two data providers replace two filter types an earlier release of it registered.
import type {
  DeckShelvesGlobal,
  DeckShelvesIntegration,
  DeckShelvesPublicAPI,
  PublicShelf,
  PublicSmartShelf,
} from "@deck-shelves/api";

interface Window {
  deckShelves?: DeckShelvesGlobal;
  addEventListener?(type: string, listener: () => void): void;
}

/** Game lengths in hours and co-op support, by app id. */
export const LENGTHS: Readonly<Record<string, number>> = { 1: 4, 2: 12, 3: 30, 4: 8 };
export const COOP = new Set(["2", "4"]);

export interface ConsumerA {
  readonly heard: string[];
  shelves: readonly PublicShelf[];
  smartShelves: readonly PublicSmartShelf[];
  api?: DeckShelvesPublicAPI;
  stop?: () => void;
  /** Says its picks moved, then that a source it never registered did. */
  sourcesMoved(): void;
}

export function startConsumerA(window: Window): ConsumerA {
  const seen: ConsumerA = {
    heard: [],
    shelves: [],
    smartShelves: [],
    // A core of an earlier contract has no source refresh, so the plugin looks for it first.
    sourcesMoved() {
      seen.api?.refreshShelfSource?.("refa.picks");
      seen.api?.refreshShelfSource?.("refb.trending");
    },
  };
  // Registered once: the runtime keeps the registration across its own restarts.
  const join = () => {
    if (!seen.stop && window.deckShelves) seen.stop = window.deckShelves.register(integration);
  };
  window.addEventListener?.("deck-shelves:ready", () => {
    seen.heard.push("ready");
    join();
  });
  window.addEventListener?.("deck-shelves:teardown", () => seen.heard.push("teardown"));
  const integration: DeckShelvesIntegration = {
    name: "reference-a",
    version: "2.0.0",
    apiRange: ">=5.0.0-0 <6.0.0",
    onMount(api) {
      seen.api = api;
      api.registerShelfSource({ id: "refa.picks", displayName: "Picks", resolve: () => [3, 1] });
      api.registerSmartShelfSource({
        id: "refa.short",
        displayName: "Short games",
        defaultParams: { maxHours: 10 },
        resolve: (limit, params) =>
          Object.entries(LENGTHS)
            .filter(([, hours]) => hours <= (params?.maxHours ?? 10))
            .map(([id]) => Number(id))
            .slice(0, limit),
      });
      api.registerContextAwareShelfSource({
        id: "refa.near",
        displayName: "Near the focus",
        resolve: (_limit, _params, context) =>
          context?.focusedAppid ? [context.focusedAppid, 4] : [4],
      });
      api.registerDataProvider({
        id: "refalen",
        displayName: "Lengths",
        fields: [
          {
            id: "refalen.hours",
            scope: "game",
            type: "duration",
            unit: "hours",
            displayName: "Length",
            uses: ["filter", "sort"],
            dependsOnAccount: false,
          },
        ],
        aliases: [
          {
            filterType: "refa.longGames",
            displayName: "Long games",
            condition: {
              field: "refalen.hours",
              operator: "greaterThanOrEqual",
              value: { option: "hours" },
            },
          },
          {
            sortKey: "refa.longestFirst",
            displayName: "Longest first",
            parts: [{ field: "refalen.hours", descending: true, unknownAs: 0 }],
          },
        ],
        async resolve(query) {
          const cells = Object.fromEntries(
            query.entities.map((e) => [
              e,
              {
                "refalen.hours":
                  e in LENGTHS
                    ? { known: true as const, value: LENGTHS[e] as number }
                    : { known: false as const },
              },
            ]),
          );
          return { cells, complete: true };
        },
      });
      api.registerDataProvider({
        id: "refacoop",
        displayName: "Co-op",
        fields: [
          {
            id: "refacoop.coop",
            scope: "game",
            type: "boolean",
            displayName: "Co-op",
            uses: ["filter"],
            dependsOnAccount: false,
          },
        ],
        aliases: [
          {
            filterType: "refa.coopOnly",
            condition: { field: "refacoop.coop", operator: "equals", value: true },
          },
        ],
        async resolve(query) {
          const cells = Object.fromEntries(
            query.entities.map((e) => [
              e,
              { "refacoop.coop": { known: true as const, value: COOP.has(e) } },
            ]),
          );
          return { cells, complete: true };
        },
      });
      api.registerOrderProvider({
        id: "refa.byLength",
        displayName: "By length",
        order: async (ids) => [...ids].sort((a, b) => (LENGTHS[b] ?? 0) - (LENGTHS[a] ?? 0)),
      });
      seen.shelves = api.getShelves();
      seen.smartShelves = api.getSmartShelves();
      api.refreshShelf("s-picks");
    },
  };
  join();
  return seen;
}
