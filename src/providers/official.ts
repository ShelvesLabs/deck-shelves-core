// The core's official providers, registered through the same public calls a plugin makes: the
// `game`, `device` and `history` data providers, the built-in lists and the smart recipes.
import type { DeckShelvesPublicAPI, ShelfResolveContext } from "@deck-shelves/api";
import type { ItemId, Clock } from "@santojon/resolver";
import { localNow } from "../local-time";
import type { EnvironmentPort, LibraryPort } from "../ports";
import { OFFICIAL_LISTS } from "../registry/official";
import type { Gather } from "../shelves/gather";
import { type DeviceSession, deviceProvider } from "./device";
import { type GameSources, gameProvider } from "./game";
import { type PlayedYears, playedProvider } from "./played";
import { type Params, RECIPES, recipeReads } from "./recipes";

export interface OfficialSources extends Omit<GameSources, "library"> {
  readonly library: LibraryPort;
  readonly environment: EnvironmentPort;
  /** A game list's ids in its own order: pinned games, queues and history. */
  readonly lists?: (id: string) => readonly ItemId[] | undefined;
  readonly gather: Gather;
  readonly seed: () => number;
  /** Whether the online features are on. */
  readonly online?: () => boolean;
  /** The device provider's readings beside the Environment port's. */
  readonly session?: DeviceSession;
  readonly playedYears?: PlayedYears;
}

const RECIPE_PARAMS: Readonly<
  Record<string, { min: number; max: number; step: number; unit?: string }>
> = {
  maxPlaytimeMinutes: { min: 0, max: 6000, step: 30, unit: "min" },
  minPlaytimeMinutes: { min: 0, max: 6000, step: 30, unit: "min" },
  monthsAgo: { min: 1, max: 60, step: 1, unit: "months" },
  yearsAgo: { min: 1, max: 10, step: 1, unit: "years" },
  daysAgo: { min: 1, max: 365, step: 7, unit: "days" },
  minDeckLevel: { min: 0, max: 3, step: 1 },
  stalenessDays: { min: 7, max: 365, step: 7, unit: "days" },
  cooldownDays: { min: 0, max: 60, step: 1, unit: "days" },
  minMetacritic: { min: 0, max: 100, step: 5 },
  minReviewScore: { min: 0, max: 100, step: 5 },
  rotateEveryDays: { min: 1, max: 120, step: 1, unit: "days" },
  maxSizeMb: { min: 256, max: 51200, step: 256, unit: "MB" },
  batteryThresholdPct: { min: 5, max: 100, step: 5, unit: "%" },
  minAchievementPct: { min: 0, max: 100, step: 5, unit: "%" },
  includeRecentlyPlayed: { min: 0, max: 1, step: 1 },
  topGames: { min: 3, max: 20, step: 1 },
  lookbackDays: { min: 30, max: 730, step: 30, unit: "days" },
  minShared: { min: 1, max: 6, step: 1 },
};

const label = (id: string) => id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// Friends' activity, read as the `game` fields read it.
const friendsOf = (s: OfficialSources) => () =>
  s.friendsAllowed?.() === false ? undefined : s.library.friends?.();

export const clockOf = (environment: EnvironmentPort): Clock => localNow(environment);

export function registerOfficial(api: DeckShelvesPublicAPI, s: OfficialSources): void {
  api.registerDataProvider(gameProvider(s));
  api.registerDataProvider(deviceProvider(s.environment, s.session));
  api.registerDataProvider(playedProvider(s.playedYears));

  for (const id of OFFICIAL_LISTS) {
    api.registerShelfSource({
      id,
      displayName: label(id),
      resolve(limit) {
        const ids =
          id === "dynamic_collections"
            ? s.library
                .collections()
                .filter((c) => c.dynamic)
                .flatMap((c) => c.appIds)
            : (s.lists?.(id) ?? []);
        return [...new Set(ids)].slice(0, Math.max(0, limit));
      },
    });
  }

  const shown = new Map<string, Map<ItemId, number>>();
  for (const [id, recipe] of Object.entries(RECIPES)) {
    const keys = Object.keys(recipe.defaults);
    const reads = new Set(recipeReads(id));
    api.registerSmartShelfSource({
      id,
      displayName: label(id),
      defaultParams: recipe.defaults,
      ...(recipe.windows ? { defaultWindows: recipe.windows } : {}),
      paramMeta: Object.fromEntries(
        keys.flatMap((key) => {
          const meta = RECIPE_PARAMS[key];
          return meta ? [[key, { label: label(key), ...meta }]] : [];
        }),
      ),
      // The resolve context is the shelf's, so a rotating recipe differs between two shelves.
      async resolve(limit: number, params?: Params, context?: ShelfResolveContext) {
        const apps = s.library.apps().map((a) => a.appId);
        const { snapshot, device } = await s.gather(apps, undefined, reads);
        const level = device.get("device.batteryLevel");
        const charging = device.get("device.charging");
        const picked = recipe.pick(
          {
            snapshot,
            apps: snapshot.items,
            clock: clockOf(s.environment),
            seed: s.seed(),
            shelfId: context?.shelfId ?? "",
            limit,
            online: s.online?.() === true,
            shown,
            friends: friendsOf(s),
            battery: {
              level: level?.state === "known" ? (level.value as number) : undefined,
              charging: charging?.state === "known" ? (charging.value as boolean) : undefined,
            },
          },
          params ?? {},
        );
        return picked.slice(0, Math.max(0, limit));
      },
    });
  }
}
