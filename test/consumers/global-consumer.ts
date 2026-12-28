// Reference consumer A: a plugin that talks to the runtime global directly, with no client. Its
// two data providers replace two filter types an earlier release of it registered.
import type {
  DeckShelvesGlobal,
  DeckShelvesIntegration,
  DeckShelvesPublicAPI,
  PublicShelf,
  PublicSmartShelf,
  ShelfSourceParameter,
  ShelfSourceParameterValue,
} from "@deck-shelves/api";

interface Window {
  deckShelves?: DeckShelvesGlobal;
  addEventListener?(type: string, listener: () => void): void;
}

/** Places in a game club and co-op support, by app id. */
export const PLACES: Readonly<Record<string, number>> = { 1: 4, 2: 2, 3: 1, 4: 3 };
export const COOP = new Set(["2", "4"]);

const CLUB: readonly ShelfSourceParameter[] = [
  { name: "coop", label: "Co-op only", type: "boolean", default: false },
  { name: "last", label: "Down to place", type: "number", min: 1, max: 4, step: 1, default: 4 },
  { name: "order", label: "Order", type: "enum", values: ["best", "worst"], default: "best" },
  { name: "first", label: "Shown first, by app id", type: "string", maxLength: 10, default: "" },
  {
    name: "skipped",
    label: "Places left out",
    type: "set",
    values: ["1", "2", "3", "4"],
    default: [],
  },
];

// A core of an earlier contract gives no values, which leaves each at its default.
function clubGames(params: Readonly<Record<string, ShelfSourceParameterValue>> = {}): number[] {
  const { coop = false, last = 4, order = "best", first = "", skipped = [] } = params;
  const left = new Set(skipped as readonly string[]);
  const games = Object.entries(PLACES)
    .filter(([id, place]) => place <= Number(last) && (!coop || COOP.has(id)))
    .filter(([, place]) => !left.has(String(place)))
    .sort(([, a], [, b]) => (order === "best" ? a - b : b - a))
    .map(([id]) => id);
  return [...games.filter((id) => id === first), ...games.filter((id) => id !== first)].map(Number);
}

export interface ConsumerA {
  readonly heard: string[];
  shelves: readonly PublicShelf[];
  smartShelves: readonly PublicSmartShelf[];
  api?: DeckShelvesPublicAPI;
  stop?: () => void;
  // Says its picks moved, then that a source it never registered did.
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
      api.registerShelfSource({
        id: "refa.club",
        displayName: "The club's games",
        parameters: CLUB,
        resolve: (limit, params) => clubGames(params).slice(0, limit),
      });
      api.registerSmartShelfSource({
        id: "refa.clubRest",
        displayName: "The rest of the club",
        defaultParams: { from: 2 },
        resolve: (limit, params) =>
          Object.entries(PLACES)
            .filter(([, place]) => place >= (params?.from ?? 2))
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
        id: "club",
        displayName: "Game club",
        fields: [
          {
            id: "club.place",
            scope: "game",
            type: "number",
            displayName: "Club place",
            uses: ["filter", "sort"],
            dependsOnAccount: false,
          },
        ],
        aliases: [
          {
            filterType: "refa.clubTop",
            displayName: "Top of the club",
            condition: {
              field: "club.place",
              operator: "lessThanOrEqual",
              value: { option: "places" },
            },
          },
          {
            sortKey: "refa.lastPlaceFirst",
            displayName: "Last place first",
            parts: [{ field: "club.place", descending: true, unknownAs: 0 }],
          },
        ],
        async resolve(query) {
          const cells = Object.fromEntries(
            query.entities.map((e) => [
              e,
              {
                "club.place":
                  e in PLACES
                    ? { known: true as const, value: PLACES[e] as number }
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
        id: "refa.clubOrder",
        displayName: "Club order",
        order: async (ids) => [...ids].sort((a, b) => (PLACES[a] ?? 99) - (PLACES[b] ?? 99)),
      });
      seen.shelves = api.getShelves();
      seen.smartShelves = api.getSmartShelves();
      api.refreshShelf("s-picks");
    },
  };
  join();
  return seen;
}
