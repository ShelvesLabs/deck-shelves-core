// The discoveries: named sets of the library's games, each an official recipe with fixed
// parameters, a condition and a sort, as a smart shelf stores them.
import type { Condition } from "@santojon/resolver";

/** The part of a game's reason each discovery shows, in order. */
export type ReasonPart =
  | "played"
  | "added"
  | "hours"
  | "compatibility"
  | "like"
  | "session"
  | "battery"
  | "offline";

export interface Discovery {
  readonly id: string;
  readonly mode: string;
  readonly smartParams?: Readonly<Record<string, number>>;
  readonly condition: Condition;
  /** A sort key, or the recipe's own order. */
  readonly sort: string;
  readonly reason: readonly ReasonPart[];
}

export const AVERAGE_SESSION = "quicklayer.averageSession";
export const BATTERY_PER_HOUR = "quicklayer.batteryPerHour";
export const PLAYED_OFFLINE = "game.playedOffline";

const NOT_HIDDEN: Condition = { filter: "hidden", options: { mode: "exclude" } };
const INSTALLED: Condition = { filter: "installed" };
const all = (...conditions: Condition[]): Condition => ({ match: "all", conditions });
const atMost = (field: string, value: number): Condition => ({
  field,
  operator: "lessThanOrEqual",
  value,
});

const official = (
  id: string,
  mode: string,
  reason: readonly ReasonPart[],
  smartParams?: Record<string, number>,
): Discovery => ({
  id,
  mode,
  ...(smartParams ? { smartParams } : {}),
  condition: all(NOT_HIDDEN),
  sort: "source_order",
  reason,
});

const measured = (
  id: string,
  condition: Condition,
  sort: string,
  reason: ReasonPart,
): Discovery => ({
  id,
  mode: "custom",
  condition: all(NOT_HIDDEN, INSTALLED, condition),
  sort,
  reason: [reason],
});

export const DISCOVERIES: readonly Discovery[] = [
  official("continue", "recently_played", ["played"], { daysAgo: 14 }),
  official("added", "recent_hidden_installs", ["added"], { daysAgo: 30 }),
  // Three months are the 90 days after which the history counts a launch as a return.
  official("return", "rediscover", ["played", "hours"], {
    monthsAgo: 3,
    minPlaytimeMinutes: 60,
    minDeckLevel: 0,
  }),
  official("unplayed", "best_unplayed", ["compatibility"]),
  official("like", "most_played_like", ["like"]),
  measured("short", atMost(AVERAGE_SESSION, 30), AVERAGE_SESSION, "session"),
  measured(
    "offline",
    { field: PLAYED_OFFLINE, operator: "equals", value: true },
    "recent",
    "offline",
  ),
  measured("battery", atMost(BATTERY_PER_HOUR, 20), BATTERY_PER_HOUR, "battery"),
  official("today", "daily_pick", []),
];

export const labelOf = (d: Discovery) => `discovery_${d.id}`;

/** The fields a smart shelf or a saved smart filter takes from a discovery. */
export function smartFieldsOf(d: Discovery): Record<string, unknown> {
  return {
    mode: d.mode,
    smartParams: { ...d.smartParams },
    condition: d.condition,
    sort: d.sort,
    sortReverse: false,
  };
}
