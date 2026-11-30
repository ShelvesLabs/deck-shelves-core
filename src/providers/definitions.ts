// The official filter types and sort keys, as the `game` provider's aliases: each one data over
// the official fields, read with the stored options. Where the 3.x line read a value the place
// does not give as zero, false or a failing test, the alias says so with `unknownAs` or
// `ifUnknown`.
import type {
  AliasCondition,
  AliasFieldCondition,
  FilterAlias,
  SortAlias,
} from "@deck-shelves/api";

type Field = AliasFieldCondition;

const DAY = 86_400;
// A bound stored as something other than a number sets no bound, as the 3.x line read it.
const NO_BOUND = Number.MAX_VALUE;
const PASSES: AliasCondition = { match: "all", conditions: [] };
const FAILS: AliasCondition = { match: "any", conditions: [] };

const all = (...conditions: AliasCondition[]): AliasCondition => ({ match: "all", conditions });
const not = (c: Field): Field => ({ ...c, negate: true });
const flag = (field: string): Field => ({
  field,
  operator: "equals",
  value: true,
  unknownAs: false,
});
// A missing or empty option keeps every app, as an editor left blank does.
const unlessBlank = (option: string, then: AliasCondition): AliasCondition => ({
  option,
  ifMissing: PASSES,
  ifEmpty: PASSES,
  otherwise: then,
});
const ifStored = (option: string, then: AliasCondition): AliasCondition => ({
  option,
  ifMissing: PASSES,
  otherwise: then,
});
const anyOf = (field: string, option: string): AliasCondition =>
  unlessBlank(option, {
    field,
    operator: "hasAnyOf",
    value: { option },
    ifUnknown: false,
  });
const rating = (field: string): AliasCondition =>
  unlessBlank("levels", {
    field,
    operator: "isAnyOf",
    value: { option: "levels" },
    ifUnknown: false,
  });
const storeSet = (field: string, option: string): AliasCondition =>
  unlessBlank(option, {
    option: "mode",
    cases: { all: { field, operator: "hasAllOf", value: { option }, ifUnknown: false } },
    otherwise: { field, operator: "hasAnyOf", value: { option }, ifUnknown: false },
  });
const sinceDays = (field: string, days: number): Field => ({
  field,
  operator: "greaterThan",
  value: { secondsAgo: days * DAY },
  ifUnknown: false,
});

function dated(field: string): AliasCondition {
  const at = (operator: "lessThanOrEqual" | "greaterThanOrEqual"): AliasCondition => ({
    option: "ts",
    ifMissing: PASSES,
    cases: { "0": PASSES },
    otherwise: { field, operator, value: { option: "ts", times: 1000 }, ifUnknown: false },
  });
  return {
    option: "op",
    cases: { unknown: { field, operator: "isUnknown" }, before: at("lessThanOrEqual") },
    otherwise: at("greaterThanOrEqual"),
  };
}

function review(field: string): AliasCondition {
  const value = { option: "value", default: 0 };
  return {
    option: "op",
    cases: { "<=": { field, operator: "lessThanOrEqual", value, ifUnknown: false } },
    otherwise: { field, operator: "greaterThanOrEqual", value, ifUnknown: false },
  };
}

// Without levels, any VR support.
const VR: Field = {
  field: "game.vr",
  operator: "isAnyOf",
  value: ["supported", "only"],
  unknownAs: "none",
};
const HERE = "game.installed";
const THERE = "game.installedElsewhere";
const REMOTE_ONLY = all(flag(THERE), not(flag(HERE)));

const DEFINITIONS: Readonly<Record<string, AliasCondition>> = {
  installed: flag("game.installed"),
  favorites: flag("game.favorite"),
  nonSteam: flag("game.nonSteam"),
  updatePending: flag("game.updatePending"),
  cloudAvailable: flag("game.cloudSaves"),
  familySharing: flag("game.familyShared"),
  hidden: {
    option: "mode",
    ifMissing: { field: "game.hidden", operator: "equals", value: false, unknownAs: false },
    cases: {
      exclude: { field: "game.hidden", operator: "equals", value: false, unknownAs: false },
      only: flag("game.hidden"),
    },
  },
  // The purchase time, else when the game was added.
  isNew: sinceDays("game.added", 14),
  deckCompatibility: rating("game.deckCompatibility"),
  steamosCompatibility: rating("game.steamosCompatibility"),
  machineCompatibility: rating("game.machineCompatibility"),
  frameCompatibility: rating("game.frameCompatibility"),
  deviceCompatibility: rating("game.deviceCompatibility"),
  // The place says what this device cannot run; without the flag, it can.
  systemCompatibility: {
    field: "game.availableHere",
    operator: "equals",
    value: true,
    ifUnknown: true,
  },
  playedWithinDays: {
    field: "game.lastPlayed",
    operator: "greaterThanOrEqual",
    value: { secondsAgo: { option: "days", default: 7, times: DAY } },
    unknownAs: 0,
  },
  neglected: {
    field: "game.lastPlayed",
    operator: "lessThan",
    value: { secondsAgo: { option: "days", default: 30, times: DAY } },
    ifUnknown: false,
  },
  playtimeRange: all(
    ifStored("minHours", {
      field: "game.playtime",
      operator: "greaterThanOrEqual",
      value: { option: "minHours", default: 0, times: 60 },
      unknownAs: 0,
    }),
    ifStored("maxHours", {
      field: "game.playtime",
      operator: "lessThanOrEqual",
      value: { option: "maxHours", default: NO_BOUND, times: 60 },
      unknownAs: 0,
    }),
  ),
  recentlyActive: {
    field: "game.playtimeTwoWeeks",
    operator: "greaterThanOrEqual",
    value: { option: "minMinutes", default: 1 },
    unknownAs: 0,
  },
  playedOnce: all(
    { field: "game.playtime", operator: "greaterThan", value: 0, unknownAs: 0 },
    {
      field: "game.playtime",
      operator: "lessThanOrEqual",
      value: { option: "maxMinutes", default: 60 },
      unknownAs: 0,
    },
  ),
  nameIncludes: {
    field: "game.name",
    operator: "contains",
    value: { option: "text", default: "" },
    unknownAs: "",
  },
  nameRegex: {
    field: "game.name",
    operator: "matches",
    value: { option: "pattern", default: "" },
    unknownAs: "",
  },
  collection: unlessBlank("collectionId", {
    field: "game.collections",
    operator: "has",
    value: { option: "collectionId" },
    matchCase: true,
    unknownAs: [],
  }),
  developer: anyOf("game.developers", "developers"),
  publisher: anyOf("game.publishers", "publishers"),
  appIdList: unlessBlank("appIds", {
    field: "game.appId",
    operator: "isAnyOf",
    value: { option: "appIds" },
  }),
  controllerSupport: {
    field: "game.controllerSupport",
    operator: "isAnyOf",
    value: {
      option: "min",
      default: 1,
      map: { "0": ["none", "partial", "full"], "1": ["partial", "full"], "2": ["full"] },
    },
    unknownAs: "none",
  },
  remotePlayLocation: {
    option: "mode",
    cases: {
      local: flag(HERE),
      "local-only": all(flag(HERE), not(flag(THERE))),
      remote: flag(THERE),
      "remote-only": REMOTE_ONLY,
      both: all(flag(HERE), flag(THERE)),
    },
    otherwise: REMOTE_ONLY,
  },
  libraryLocation: {
    option: "libraryIds",
    ifMissing: {
      field: "game.storage",
      operator: "isAnyOf",
      value: { option: "category", default: "internal" },
      ifUnknown: false,
    },
    ifEmpty: PASSES,
    otherwise: {
      field: "game.libraryFolder",
      operator: "isAnyOf",
      value: { option: "libraryIds" },
      matchCase: true,
      ifUnknown: false,
    },
  },
  shortcutType: {
    field: "game.kind",
    operator: "isAnyOf",
    value: {
      option: "kinds",
      default: ["game"],
      map: {
        game: "game",
        software: "software",
        application: "software",
        tool: "tool",
        demo: "demo",
        dlc: "dlc",
        video: "video",
        soundtrack: "soundtrack",
        music: "soundtrack",
        config: "config",
        beta: "beta",
        other: "other",
        shortcut: "shortcut",
        link: "shortcut",
      },
    },
    ifUnknown: false,
  },
  appStatus: {
    field: "game.statusGroups",
    operator: "hasAnyOf",
    value: { option: "groups", default: [] },
    unknownAs: [],
  },
  // A game without a price never passes, prices known or not.
  discount: all(
    {
      field: "game.discount",
      operator: "greaterThanOrEqual",
      value: { option: "minDiscount", default: 0 },
      ifUnknown: false,
    },
    {
      field: "game.discount",
      operator: "lessThanOrEqual",
      value: { option: "maxDiscount", default: 100 },
      ifUnknown: false,
    },
  ),
  // Prices are never negative, so the default lower bound only asks for a price.
  priceRange: all(
    {
      field: "game.price",
      operator: "greaterThanOrEqual",
      value: { option: "minPrice", default: 0 },
      ifUnknown: false,
    },
    ifStored("maxPrice", {
      field: "game.price",
      operator: "lessThanOrEqual",
      value: { option: "maxPrice", default: NO_BOUND },
      ifUnknown: false,
    }),
  ),
  friendsPlayingNow: {
    field: "game.friendsPlayingNow",
    operator: "greaterThan",
    value: 0,
    unknownAs: 0,
  },
  friendsPlayedRecently: {
    option: "days",
    cases: { "0": FAILS },
    otherwise: flag("game.friendsPlayedRecently"),
  },
  friends: {
    option: "friends",
    ifMissing: { option: "min", cases: { "0": owning(1) }, otherwise: owning() },
    ifEmpty: { option: "min", cases: { "0": owning(1) }, otherwise: owning() },
    otherwise: { option: "min", cases: { "0": ownedBy(1) }, otherwise: ownedBy() },
  },
  vrSupport: {
    option: "levels",
    ifMissing: VR,
    ifEmpty: VR,
    otherwise: {
      field: "game.vr",
      operator: "isAnyOf",
      value: { option: "levels" },
      unknownAs: "none",
    },
  },
  genres: anyOf("game.genres", "genres"),
  categories: anyOf("game.storeCategories", "categories"),
  franchise: unlessBlank("franchise", {
    field: "game.franchise",
    operator: "contains",
    value: { option: "franchise" },
    ifUnknown: false,
  }),
  multiplayerType: {
    field: "game.playModes",
    operator: "has",
    value: { option: "kind", default: "any" },
    unknownAs: [],
  },
  installedSizeRange: all(
    { field: "game.sizeOnDisk", operator: "greaterThan", value: 0, ifUnknown: false },
    {
      field: "game.sizeOnDisk",
      operator: "greaterThanOrEqual",
      value: { option: "minMB", default: 0 },
      ifUnknown: false,
    },
    ifStored("maxMB", {
      field: "game.sizeOnDisk",
      operator: "lessThanOrEqual",
      value: { option: "maxMB", default: NO_BOUND },
      ifUnknown: false,
    }),
  ),
  customTags: anyOf("game.customTags", "tags"),
  parserCategories: anyOf("game.launcherTags", "tags"),
  storeTag: storeSet("game.storeTags", "tags"),
  storeCategory: storeSet("game.storeCategoryIds", "ids"),
  reviewScore: {
    option: "source",
    cases: { steam: review("game.reviewPercent") },
    otherwise: review("game.metacritic"),
  },
  releaseDate: dated("game.releaseDate"),
  purchaseDate: dated("game.purchaseDate"),
  comingSoon: {
    field: "game.releaseDate",
    operator: "greaterThan",
    value: { secondsAgo: 0 },
    ifUnknown: false,
  },
  achievements: all(
    {
      field: "game.achievementsUnlocked",
      operator: "greaterThanOrEqual",
      value: { option: "min", default: 1 },
      ifUnknown: false,
    },
    {
      option: "max",
      ifMissing: PASSES,
      cases: { "0": PASSES },
      otherwise: {
        field: "game.achievementsUnlocked",
        operator: "lessThanOrEqual",
        value: { option: "max", default: NO_BOUND },
        ifUnknown: false,
      },
    },
  ),
  achievementPercentRange: all(
    {
      field: "game.achievementPercent",
      operator: "greaterThanOrEqual",
      value: { option: "min", default: 0 },
      ifUnknown: false,
    },
    {
      field: "game.achievementPercent",
      operator: "lessThanOrEqual",
      value: { option: "max", default: 100 },
      ifUnknown: false,
    },
  ),
  neverCompleted: {
    field: "game.achievementPercent",
    operator: "lessThan",
    value: 100,
    ifUnknown: false,
  },
  weightedFilter: {
    match: "weighted",
    conditions: { option: "conditions" },
    weights: { option: "weights" },
    threshold: { option: "threshold", default: 1 },
  },
  priorityFilter: { match: "any", conditions: { option: "conditions" } },
  exclusionGroup: { match: "any", conditions: { option: "conditions" }, negate: true },
};

// At least one of the friends, or as many as `min` asks.
function ownedBy(min?: number): AliasCondition {
  return {
    match: "weighted",
    conditions: {
      option: "friends",
      each: { field: "game.friendOwners", operator: "has", matchCase: true, ifUnknown: false },
    },
    threshold: min ?? { option: "min", default: 1 },
  };
}

function owning(min?: number): Field {
  return {
    field: "game.friendsOwning",
    operator: "greaterThanOrEqual",
    value: min ?? { option: "min", default: 1 },
    unknownAs: 0,
  };
}

// Games outside the library, from an online source, carry these too.
const JOINED = new Set([
  "genres",
  "categories",
  "vrSupport",
  "multiplayerType",
  "discount",
  "priceRange",
  "weightedFilter",
  "priorityFilter",
  "exclusionGroup",
]);

const descending = (field: string, unknownAs: number | string | boolean = 0) => ({
  field,
  descending: true,
  unknownAs,
});
const BY_NAME = { field: "game.sortName", unknownAs: "" };

const SORTS: Readonly<Record<string, SortAlias["parts"]>> = {
  alphabetical: [BY_NAME],
  recent: [descending("game.lastPlayed")],
  playtime: [descending("game.playtime")],
  release_date: [descending("game.releaseDate")],
  size_on_disk: [descending("game.sizeOnDisk")],
  metacritic: [descending("game.metacritic")],
  review_score: [descending("game.reviewPercent")],
  added: [descending("game.added"), { field: "game.appId", descending: true }],
  app_status: [{ field: "game.displayStatus", unknownAs: 0 }],
  deck_compat: [descending("game.deckCompatibility", "unknown")],
  controller_support: [descending("game.controllerSupport", "none")],
  price_low: [{ field: "game.price", unknownAs: 999_999 }, BY_NAME],
  discount_high: [descending("game.discount"), BY_NAME],
  original_price_high: [descending("game.originalPrice"), BY_NAME],
  friends_playing_now: [descending("game.friendsPlayingNow")],
  most_friends_owning: [descending("game.friendsOwning")],
  trending_among_friends: [descending("game.friendsTrend")],
  owned_games: [descending("game.owned", false)],
  family_shared_games: [descending("game.familyShared", false)],
  completion_percent: [descending("game.achievementPercent", -1)],
  // Nearest to done first; the complete ones and those without progress after, as equals.
  closest_to_completion: [
    {
      condition: {
        field: "game.achievementPercent",
        operator: "lessThan",
        value: 100,
        ifUnknown: false,
      },
      descending: true,
    },
    descending("game.achievementPercent", 100),
  ],
};

/** The orders every source has, which the Engine knows and no alias defines. */
export const ORDERS = ["manual", "random", "source_order"] as const;

/** The key a source or the manual sort orders by name with. */
export const NAME_SORT = { keys: "alphabetical" } as const;

export const OFFICIAL_ALIASES: readonly (FilterAlias | SortAlias)[] = [
  ...Object.entries(DEFINITIONS).map(([filterType, condition]) =>
    JOINED.has(filterType) ? { filterType, condition, joined: true } : { filterType, condition },
  ),
  ...Object.entries(SORTS).map(([sortKey, parts]) => ({ sortKey, parts })),
];

export const OFFICIAL_FILTER_TYPES: readonly string[] = Object.keys(DEFINITIONS);
export const OFFICIAL_SORT_KEYS: readonly string[] = [...Object.keys(SORTS), ...ORDERS];
