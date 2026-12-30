// The ids that belong to the core: its built-in lists, its smart recipes, the filter types and sort
// keys its `game` provider defines, the rule kinds its `device` provider defines, and its two data
// providers.
import { OFFICIAL_FILTER_TYPES, OFFICIAL_SORT_KEYS } from "../providers/definitions";
import { OFFICIAL_RULE_KINDS } from "../providers/rules";
import { BUILT_IN_LISTS } from "../settings/retired";

export const CORE = "core";

export const OFFICIAL_RECIPES: readonly string[] = [
  "quick_play",
  "not_started",
  "deck_picks",
  "rediscover",
  "best_unplayed",
  "interrupted",
  "time_of_day",
  "daily_pick",
  "on_deck",
  "recently_played",
  "long_session",
  "non_steam",
  "random_pick",
  "forgotten",
  "spare_time",
  "soundtracks",
  "videos",
  "demos",
  "cloud_games",
  "backlog_rescue",
  "forgotten_gems",
  "hidden_gems",
  "weekly_rotation",
  "short_battery",
  "travel_mode",
  "recent_hidden_installs",
  "low_battery_mode",
  "friends_playing",
  "almost_finished",
  "couch_gaming",
  "coop_ready",
  "party_games",
  "most_played_like",
  "custom",
];

export const OFFICIAL_LISTS: readonly string[] = [...BUILT_IN_LISTS];
/** The source that joins the recommendation providers' games. */
export const RECOMMENDED_SOURCE = "recommended";
/** The wishlist and the store, the sources of the online feature. */
export const OFFICIAL_ONLINE: readonly string[] = ["wishlist", "store"];
export const OFFICIAL_DATA_PROVIDERS: readonly string[] = ["game", "device", "history"];
export const OFFICIAL_FILTERS: ReadonlySet<string> = new Set(OFFICIAL_FILTER_TYPES);
export const OFFICIAL_SORTS: ReadonlySet<string> = new Set(OFFICIAL_SORT_KEYS);
export const OFFICIAL_RULES: ReadonlySet<string> = new Set(OFFICIAL_RULE_KINDS);
