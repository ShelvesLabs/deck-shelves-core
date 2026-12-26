// A plugin as its author wrote it for contract 5.0, through the package's lifecycle client. It
// stays as it was: every later 5.x has to run it the same.
import { type DeckShelvesPublicAPI, getApi, isReady, register } from "@deck-shelves/api";

const CLUB_TOP = "club/top";

// In 5.0 a plugin whose list changed finds the shelves on its source and refreshes each.
function refreshClubTop(api: DeckShelvesPublicAPI): void {
  for (const { id, source } of api.getShelves()) {
    if (source.type === "external" && source.sourceId === CLUB_TOP) api.refreshShelf(id);
  }
}

export interface Club {
  /** The contract the plugin read at its mount, and whether it has unmounted since. */
  readonly seen: { contract?: string; unmounted?: boolean };
  setPlace(appid: number, place: number): void;
  cancel(): void;
}

export function startClub(): Club {
  const places = new Map([
    ["2", 4],
    ["6", 2],
  ]);
  const seen: Club["seen"] = {};
  const cancel = register({
    name: "club",
    version: "8.2.0",
    apiRange: ">=5.0.0 <6.0.0",
    onMount(api) {
      seen.contract = api.getEnvironment().contractVersion;
      api.registerShelfSource({
        id: CLUB_TOP,
        label: "Club top",
        resolve: (limit) =>
          [...places]
            .sort(([, a], [, b]) => a - b)
            .map(([id]) => Number(id))
            .slice(0, limit),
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
            filterType: "club.top",
            displayName: "Club top",
            condition: {
              field: "club.place",
              operator: "lessThanOrEqual",
              value: { option: "places", default: 10 },
              ifUnknown: false,
            },
          },
          {
            sortKey: "club.order",
            displayName: "Club order",
            parts: [{ field: "club.place", unknownAs: 0 }],
          },
        ],
        async resolve(query) {
          const cells = query.entities.map((id) => {
            const place = places.get(id);
            const cell =
              place === undefined
                ? { known: false as const }
                : { known: true as const, value: place };
            return [id, { "club.place": cell }] as const;
          });
          return { cells: Object.fromEntries(cells), complete: true };
        },
      });
    },
    onUnmount() {
      seen.unmounted = true;
    },
  });
  return {
    seen,
    cancel,
    setPlace(appid, place) {
      places.set(String(appid), place);
      const api = isReady() ? getApi() : null;
      if (api) refreshClubTop(api);
    },
  };
}
