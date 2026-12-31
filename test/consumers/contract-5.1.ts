// A plugin as its author wrote it for contract 5.1, on what that version brought, through the
// package's lifecycle client. It stays as it was: every later 5.x has to treat it the same.
import { type DeckShelvesPublicAPI, type PublicShelfResult, register } from "@deck-shelves/api";

const GUILD_PICKS = "guild/picks";

export interface Guild {
  // The results of the shelf it follows, and the contract its capabilities named.
  readonly seen: { followed: PublicShelfResult[]; contract?: string };
  setRank(appid: number, rank: number): void;
  cancel(): void;
}

export function startGuild(followed: string): Guild {
  const ranks = new Map([
    [1, 3],
    [3, 1],
    [5, 2],
  ]);
  const seen: Guild["seen"] = { followed: [] };
  let mounted: DeckShelvesPublicAPI | undefined;
  const best = (limit: number, last: number) =>
    [...ranks]
      .filter(([, rank]) => rank <= last)
      .sort(([, a], [, b]) => a - b)
      .map(([appid]) => appid)
      .slice(0, limit);
  const cancel = register({
    name: "guild",
    version: "2.1.0",
    apiRange: ">=5.0.0 <6.0.0",
    onMount(api) {
      mounted = api;
      seen.contract = api.getCapabilities().contractVersion;
      api.registerShelfSource({
        id: GUILD_PICKS,
        label: "Guild picks",
        parameters: [
          { name: "last", label: "Down to", type: "number", min: 1, max: 9, step: 1, default: 2 },
        ],
        resolve: (limit, params) => best(limit, Number(params?.last ?? 9)),
      });
      api.registerDataProvider({
        id: "guild",
        displayName: "Guild",
        fields: [
          {
            id: "guild.rank",
            scope: "game",
            type: "number",
            displayName: "Guild rank",
            uses: ["filter", "sort"],
            maxAge: 3600,
            dependsOnAccount: false,
          },
        ],
        aliases: [
          {
            filterType: "guild.top",
            displayName: "Guild top",
            condition: {
              field: "guild.rank",
              operator: "lessThanOrEqual",
              value: { option: "places" },
            },
            options: [
              {
                name: "places",
                label: "Places",
                type: "number",
                min: 1,
                max: 9,
                step: 1,
                default: 1,
              },
            ],
          },
        ],
        async resolve(query) {
          const cells = query.entities.map((id) => {
            const rank = ranks.get(Number(id));
            const cell =
              rank === undefined
                ? { known: false as const }
                : { known: true as const, value: rank };
            return [id, { "guild.rank": cell }] as const;
          });
          return { cells: Object.fromEntries(cells), complete: true };
        },
      });
      api.subscribeShelfResult(followed, (result) => seen.followed.push(result));
    },
  });
  return {
    seen,
    cancel,
    setRank(appid, rank) {
      ranks.set(appid, rank);
      mounted?.refreshShelfSource(GUILD_PICKS);
    },
  };
}
