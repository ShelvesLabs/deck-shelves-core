// The official smart recipes: each picks a pool of games from the library's official fields and
// orders it, with numeric parameters the user tunes. They read one snapshot and fetch nothing.
import { type ItemId, type Clock, type Snapshot, sortIds } from "@santojon/resolver";
import type { FriendsActivity } from "../ports";
import { LIKE_DEFAULTS, mostPlayedLike } from "./most-played-like";

export type Params = Readonly<Record<string, number>>;

export interface RecipeContext {
  readonly snapshot: Snapshot;
  /** The library's apps, in library order. */
  readonly apps: readonly ItemId[];
  readonly clock: Clock;
  readonly seed: number;
  readonly shelfId: string;
  /** How many games the shelf asks for. */
  readonly limit: number;
  /** Whether the online features are on: friends' activity follows them. */
  readonly online: boolean;
  readonly battery?: { readonly level?: number; readonly charging?: boolean };
  /** Per shelf, the games a cooling-down recipe showed and when; kept for the activation. */
  readonly shown: Map<string, Map<ItemId, number>>;
  /** Friends' activity as the place gives it, the games outside the library included. */
  readonly friends?: () => FriendsActivity | undefined;
}

export interface Recipe {
  readonly defaults: Params;
  /** The fields it reads besides those every recipe may read. */
  readonly reads?: readonly string[];
  /** The device's fields it reads, which the resolve context carries. */
  readonly deviceReads?: readonly string[];
  /** Whether it reads the online switches, which the settings hold. */
  readonly online?: true;
  /** The hours its smart shelves show at when they set none. */
  readonly windows?: readonly { readonly start: number; readonly end: number }[];
  /** The pool in the recipe's order; `params` as the shelf stores them. */
  pick(ctx: RecipeContext, params: Params): ItemId[];
}

type Param = (key: string) => number;

// A finite number the shelf stores, else the recipe's default.
const paramsOf =
  (defaults: Params, params: Params): Param =>
  (key) => {
    const given = params[key];
    return typeof given === "number" && Number.isFinite(given) ? given : (defaults[key] ?? 0);
  };

const DAY_S = 86_400;
const RATINGS = ["unknown", "unsupported", "playable", "verified"];
// The store's category ids for shared screen, its versus and co-op forms, co-op, online and LAN.
const SHARED_SCREEN = "24";
const SHARED_SCREEN_PVP = "37";
const SHARED_SCREEN_COOP = "39";
const COOP = "9";
const ONLINE_COOP = "38";
const LAN_COOP = "48";

type Compare = (a: ItemId, b: ItemId) => number;

// Every recipe reads through the same reader, so each may read these.
const READ_BY_ALL = [
  "game.playtime",
  "game.lastPlayed",
  "game.added",
  "game.purchaseDate",
  "game.deviceCompatibility",
  "game.installed",
  "game.nonSteam",
  "game.kind",
  "game.sizeOnDisk",
  "game.sortName",
  "game.name",
];
const FRIENDS_FIELDS = ["game.friendsPlayingNow", "game.friendsPlayedRecently"];
const CATEGORY_FIELDS = ["game.storeCategoryIds"];

// The fields as the recipes read them: a value the snapshot lacks counts as none, 0 or false.
function reader(ctx: RecipeContext) {
  const value = (app: ItemId, field: string) => {
    const cell = ctx.snapshot.cells.get(field)?.get(app);
    return cell && (cell.state === "known" || cell.state === "stale") ? cell.value : undefined;
  };
  const num = (app: ItemId, field: string) => {
    const v = value(app, field);
    return typeof v === "number" ? v : 0;
  };
  const text = (app: ItemId, field: string) => {
    const v = value(app, field);
    return typeof v === "string" ? v : undefined;
  };
  const seconds = (app: ItemId, field: string) => Math.floor(num(app, field) / 1000);
  const r = {
    playtime: (app: ItemId) => num(app, "game.playtime"),
    lastPlayed: (app: ItemId) => seconds(app, "game.lastPlayed"),
    acquired: (app: ItemId) => seconds(app, "game.added"),
    purchased: (app: ItemId) => seconds(app, "game.purchaseDate"),
    deck: (app: ItemId) =>
      Math.max(0, RATINGS.indexOf(text(app, "game.deviceCompatibility") ?? "")),
    installed: (app: ItemId) => value(app, "game.installed") === true,
    nonSteam: (app: ItemId) => value(app, "game.nonSteam") === true,
    kind: (app: ItemId) => text(app, "game.kind"),
    sizeMiB: (app: ItemId) => num(app, "game.sizeOnDisk"),
    review: (app: ItemId) => num(app, "game.reviewPercent"),
    metacritic: (app: ItemId) => num(app, "game.metacritic"),
    achievements: (app: ItemId) => {
      const v = value(app, "game.achievementPercent");
      return typeof v === "number" ? v : -1;
    },
    name: (app: ItemId) => text(app, "game.sortName") ?? text(app, "game.name") ?? "",
    friendsNow: (app: ItemId) => num(app, "game.friendsPlayingNow") > 0,
    friendsRecently: (app: ItemId) => value(app, "game.friendsPlayedRecently") === true,
    friendsKnown: (app: ItemId) => value(app, "game.friendsPlayingNow") !== undefined,
    categories: (app: ItemId) => {
      const v = value(app, "game.storeCategoryIds");
      return Array.isArray(v) ? v : [];
    },
    streamed: (app: ItemId) => value(app, "game.streamed") === true,
  };
  // A game the client lists as one, or a kind it does not say.
  const typed = (app: ItemId) => {
    const kind = r.kind(app);
    return kind === undefined || kind === "game";
  };
  return {
    ...r,
    typed,
    steamGame: (app: ItemId) => !r.nonSteam(app) && typed(app),
    candidate: (app: ItemId) => r.nonSteam(app) || typed(app),
  };
}

type Reader = ReturnType<typeof reader>;

// The games friends play now, then, with recent play, those played recently, that the library
// does not list: each once, in the order the place gives them.
function friendsOutside(ctx: RecipeContext, recent: boolean): ItemId[] {
  const activity = ctx.friends?.();
  if (!activity) return [];
  const now = Object.entries(activity.playingNow)
    .filter(([, count]) => count > 0)
    .map(([id]) => Number(id));
  const listed = new Set(ctx.apps);
  const ids = new Set([...now, ...(recent ? activity.playedRecently : [])]);
  return [...ids].filter((id) => !listed.has(id));
}

const nowS = (ctx: RecipeContext) => Math.floor(ctx.clock.now / 1000);
const desc =
  (get: (app: ItemId) => number): Compare =>
  (a, b) =>
    get(b) - get(a);
const asc =
  (get: (app: ItemId) => number): Compare =>
  (a, b) =>
    get(a) - get(b);
const byName =
  (r: Reader): Compare =>
  (a, b) =>
    r.name(a).localeCompare(r.name(b));
const chain =
  (...compares: Compare[]): Compare =>
  (a, b) => {
    for (const compare of compares) {
      const d = compare(a, b);
      if (d !== 0) return d;
    }
    return 0;
  };

// Days since the epoch at local midnight, so a daily pick turns over with the local day.
const localDay = (clock: Clock) =>
  Math.floor((clock.now + clock.offsetMinutes * 60_000) / (DAY_S * 1000));
const localHour = (clock: Clock) =>
  new Date(clock.now + clock.offsetMinutes * 60_000).getUTCHours();

function recipe(
  defaults: Params,
  pool: (r: Reader, p: Param, ctx: RecipeContext) => (app: ItemId) => boolean,
  order?: (r: Reader, p: Param, ctx: RecipeContext) => Compare,
): Recipe {
  return {
    defaults,
    pick(ctx, params) {
      const r = reader(ctx);
      const p = paramsOf(defaults, params);
      const passes = pool(r, p, ctx);
      const picked = ctx.apps.filter(passes);
      return order ? picked.sort(order(r, p, ctx)) : picked;
    },
  };
}

const deckAtLeast = (r: Reader, p: Param) => (app: ItemId) => r.deck(app) >= p("minDeckLevel");
const deckThenRecent = (r: Reader) => chain(desc(r.deck), desc(r.lastPlayed));
const unplayed = (r: Reader) => (app: ItemId) => r.playtime(app) === 0 && r.lastPlayed(app) === 0;

const QUICK_PLAY = recipe(
  { maxPlaytimeMinutes: 120, minDeckLevel: 2 },
  (r, p) => (a) =>
    r.installed(a) && r.typed(a) && deckAtLeast(r, p)(a) && r.playtime(a) < p("maxPlaytimeMinutes"),
  deckThenRecent,
);
const DECK_PICKS = recipe(
  { minDeckLevel: 3 },
  (r, p) => (a) => r.candidate(a) && deckAtLeast(r, p)(a),
  (r) => desc(r.lastPlayed),
);
const REDISCOVER = recipe(
  { monthsAgo: 6, minPlaytimeMinutes: 60, minDeckLevel: 2 },
  (r, p, ctx) => {
    const before = nowS(ctx) - p("monthsAgo") * 30 * DAY_S;
    return (a) =>
      r.candidate(a) &&
      r.lastPlayed(a) > 0 &&
      r.lastPlayed(a) < before &&
      r.playtime(a) > p("minPlaytimeMinutes") &&
      deckAtLeast(r, p)(a);
  },
  (r) => desc(r.playtime),
);

const SMALL_INSTALL = (r: Reader, p: Param) => (a: ItemId) =>
  r.steamGame(a) &&
  r.installed(a) &&
  r.sizeMiB(a) > 0 &&
  r.sizeMiB(a) <= p("maxSizeMb") &&
  deckAtLeast(r, p)(a);

function byCategories(ids: readonly string[]): Recipe {
  return {
    ...recipe(
      { minDeckLevel: 0 },
      (r, p) => (a) =>
        r.candidate(a) && deckAtLeast(r, p)(a) && r.categories(a).some((c) => ids.includes(c)),
      (r) => desc(r.lastPlayed),
    ),
    reads: CATEGORY_FIELDS,
  };
}

// A window of the pool that moves every few days, at an offset of its own per shelf.
function rotate(apps: ItemId[], key: string, days: number, ctx: RecipeContext): ItemId[] {
  if (apps.length === 0) return [];
  const turn = Math.floor(localDay(ctx.clock) / Math.max(1, days));
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  const start = Math.abs(turn + h) % apps.length;
  return [...apps.slice(start), ...apps.slice(0, start)];
}

// Leaves out the games this shelf showed within the cooldown, and remembers the ones it shows now.
function coolDown(apps: ItemId[], key: string, days: number, ctx: RecipeContext, limit: number) {
  if (days <= 0) return apps;
  const shown = ctx.shown.get(key) ?? new Map<ItemId, number>();
  ctx.shown.set(key, shown);
  const now = nowS(ctx);
  for (const [id, at] of shown) if (at < now - days * DAY_S) shown.delete(id);
  const picked = apps.filter((id) => !shown.has(id)).slice(0, limit);
  for (const id of picked) shown.set(id, now);
  return picked;
}

const halfLife = (seconds: number, days: number, now: number) =>
  seconds ? 0.5 ** (Math.max(0, (now - seconds) / DAY_S) / days) : 0;

const BACKLOG = { minPlaytimeMinutes: 60, stalenessDays: 30, cooldownDays: 14, minDeckLevel: 0 };
const ROTATION = { rotateEveryDays: 7, minDeckLevel: 0 };
// Friends in a game right now is the rare case, so recent play counts by default.
const FRIENDS = { minDeckLevel: 0, includeRecentlyPlayed: 1 };
const ALMOST = { minAchievementPct: 70, minDeckLevel: 0 };

export const RECIPES: Readonly<Record<string, Recipe>> = {
  quick_play: QUICK_PLAY,
  not_started: recipe(
    { minDeckLevel: 0 },
    (r, p) => (a) => r.steamGame(a) && unplayed(r)(a) && deckAtLeast(r, p)(a),
    (r) => desc(r.deck),
  ),
  deck_picks: DECK_PICKS,
  rediscover: REDISCOVER,
  best_unplayed: recipe(
    { minDeckLevel: 0 },
    (r, p) => (a) => r.installed(a) && r.typed(a) && unplayed(r)(a) && deckAtLeast(r, p)(a),
    (r) => desc(r.deck),
  ),
  interrupted: recipe(
    { minPlaytimeMinutes: 30, maxPlaytimeMinutes: 180, minDeckLevel: 0 },
    (r, p) => (a) =>
      r.steamGame(a) &&
      r.playtime(a) >= p("minPlaytimeMinutes") &&
      r.playtime(a) <= p("maxPlaytimeMinutes") &&
      deckAtLeast(r, p)(a),
    (r) => desc(r.lastPlayed),
  ),
  // Mornings quick play, afternoons the device's picks, evenings and nights rediscovery.
  time_of_day: {
    defaults: {},
    pick(ctx, params) {
      const hour = localHour(ctx.clock);
      const by =
        hour >= 5 && hour < 12 ? QUICK_PLAY : hour >= 12 && hour < 18 ? DECK_PICKS : REDISCOVER;
      return by.pick(ctx, params);
    },
  },
  daily_pick: {
    defaults: {},
    pick(ctx) {
      const r = reader(ctx);
      const eligible = ctx.apps.filter(
        (a) => r.candidate(a) && (r.installed(a) || r.playtime(a) > 0),
      );
      if (eligible.length === 0) return [];
      const start = localDay(ctx.clock) % eligible.length;
      return [...eligible.slice(start), ...eligible.slice(0, start)];
    },
  },
  on_deck: recipe(
    { minDeckLevel: 2 },
    (r, p) => (a) => r.installed(a) && r.candidate(a) && deckAtLeast(r, p)(a),
    deckThenRecent,
  ),
  recently_played: recipe(
    { daysAgo: 30 },
    (r, p, ctx) => {
      const after = nowS(ctx) - p("daysAgo") * DAY_S;
      return (a) => r.candidate(a) && r.lastPlayed(a) > after;
    },
    (r) => desc(r.lastPlayed),
  ),
  long_session: recipe(
    { minPlaytimeMinutes: 180, minDeckLevel: 0 },
    (r, p) => (a) =>
      r.candidate(a) &&
      r.installed(a) &&
      r.playtime(a) > p("minPlaytimeMinutes") &&
      deckAtLeast(r, p)(a),
    (r) => desc(r.playtime),
  ),
  non_steam: recipe(
    {},
    (r) => r.nonSteam,
    (r) => desc(r.lastPlayed),
  ),
  random_pick: {
    defaults: {},
    pick(ctx) {
      const r = reader(ctx);
      const pool = ctx.apps.filter(r.candidate);
      return sortIds(
        pool,
        { keys: "random" },
        { snapshot: ctx.snapshot, seed: ctx.seed, viewId: ctx.shelfId },
      );
    },
  },
  forgotten: recipe(
    { yearsAgo: 3 },
    (r, p, ctx) => {
      const before = nowS(ctx) - p("yearsAgo") * 365 * DAY_S;
      return (a) => r.steamGame(a) && unplayed(r)(a) && r.acquired(a) > 0 && r.acquired(a) < before;
    },
    (r) => asc(r.acquired),
  ),
  spare_time: {
    ...recipe(
      { maxPlaytimeMinutes: 120, minDeckLevel: 0 },
      (r, p) => (a) =>
        r.steamGame(a) &&
        r.installed(a) &&
        r.playtime(a) <= p("maxPlaytimeMinutes") &&
        deckAtLeast(r, p)(a),
      deckThenRecent,
    ),
    windows: [
      { start: 6, end: 9 },
      { start: 12, end: 14 },
      { start: 19, end: 22 },
    ],
  },
  soundtracks: recipe({}, (r) => (a) => !r.nonSteam(a) && r.kind(a) === "soundtrack", byName),
  videos: recipe({}, (r) => (a) => !r.nonSteam(a) && r.kind(a) === "video", byName),
  demos: recipe(
    {},
    (r) => (a) => !r.nonSteam(a) && r.kind(a) === "demo",
    (r) => chain(desc(r.lastPlayed), byName(r)),
  ),
  // The shortcuts the place streams from the cloud.
  cloud_games: {
    ...recipe(
      {},
      (r) => (a) => r.nonSteam(a) && r.streamed(a),
      (r) => desc(r.lastPlayed),
    ),
    reads: ["game.streamed"],
  },
  backlog_rescue: {
    defaults: BACKLOG,
    pick(ctx, params) {
      const r = reader(ctx);
      const p = paramsOf(BACKLOG, params);
      const now = nowS(ctx);
      const before = now - p("stalenessDays") * DAY_S;
      const pool = ctx.apps.filter(
        (a) =>
          r.candidate(a) &&
          r.installed(a) &&
          r.playtime(a) >= p("minPlaytimeMinutes") &&
          r.lastPlayed(a) > 0 &&
          r.lastPlayed(a) < before &&
          deckAtLeast(r, p)(a),
      );
      const score = (a: ItemId) =>
        Math.min(r.playtime(a), 6000) +
        200 * (1 - halfLife(r.lastPlayed(a), 60, now)) +
        100 * r.deck(a);
      const ranked = pool.sort(desc(score));
      return coolDown(ranked, `backlog_rescue:${ctx.shelfId}`, p("cooldownDays"), ctx, ctx.limit);
    },
  },
  forgotten_gems: {
    ...recipe(
      { minMetacritic: 80, minReviewScore: 85, minDeckLevel: 0 },
      (r, p) => (a) =>
        r.steamGame(a) &&
        unplayed(r)(a) &&
        (r.review(a) >= p("minReviewScore") || r.metacritic(a) >= p("minMetacritic")) &&
        deckAtLeast(r, p)(a),
      (r) => chain(desc(r.review), desc(r.metacritic), desc(r.purchased)),
    ),
    reads: ["game.reviewPercent", "game.metacritic"],
  },
  hidden_gems: {
    ...recipe(
      { minReviewScore: 85, minDeckLevel: 0 },
      (r, p) => (a) =>
        r.steamGame(a) &&
        unplayed(r)(a) &&
        r.review(a) >= p("minReviewScore") &&
        deckAtLeast(r, p)(a),
      (r) => desc(r.review),
    ),
    reads: ["game.reviewPercent"],
  },
  weekly_rotation: {
    defaults: ROTATION,
    pick(ctx, params) {
      const r = reader(ctx);
      const p = paramsOf(ROTATION, params);
      const pool = ctx.apps.filter((a) => r.candidate(a) && r.installed(a) && deckAtLeast(r, p)(a));
      return rotate(pool, `weekly_rotation:${ctx.shelfId}`, p("rotateEveryDays"), ctx);
    },
  },
  short_battery: recipe(
    { maxPlaytimeMinutes: 120, maxSizeMb: 4096, minDeckLevel: 2 },
    (r, p) => (a) => SMALL_INSTALL(r, p)(a) && r.playtime(a) <= p("maxPlaytimeMinutes"),
    deckThenRecent,
  ),
  travel_mode: recipe({ maxSizeMb: 5120, minDeckLevel: 2 }, SMALL_INSTALL, (r) => asc(r.sizeMiB)),
  recent_hidden_installs: recipe(
    { daysAgo: 30, minDeckLevel: 0 },
    (r, p, ctx) => {
      const since = nowS(ctx) - p("daysAgo") * DAY_S;
      return (a) =>
        r.steamGame(a) &&
        r.installed(a) &&
        unplayed(r)(a) &&
        r.acquired(a) >= since &&
        deckAtLeast(r, p)(a);
    },
    (r) => desc(r.acquired),
  ),
  // On a low, discharging battery the smallest and shortest games come first.
  low_battery_mode: {
    ...recipe(
      { batteryThresholdPct: 30, maxPlaytimeMinutes: 120, maxSizeMb: 4096, minDeckLevel: 2 },
      (r, p) => (a) => SMALL_INSTALL(r, p)(a) && r.playtime(a) <= p("maxPlaytimeMinutes"),
      (r, p, ctx) => {
        const level = ctx.battery?.level;
        const low =
          level !== undefined &&
          ctx.battery?.charging === false &&
          level > 0 &&
          level <= p("batteryThresholdPct");
        return low ? chain(asc(r.sizeMiB), asc(r.playtime)) : deckThenRecent(r);
      },
    ),
    deviceReads: ["device.batteryLevel", "device.charging"],
  },
  // Games friends play now, then those they played recently; ones the user lacks come last.
  friends_playing: {
    defaults: FRIENDS,
    reads: FRIENDS_FIELDS,
    online: true,
    pick(ctx, params) {
      if (!ctx.online) return [];
      const r = reader(ctx);
      const p = paramsOf(FRIENDS, params);
      const recent = p("includeRecentlyPlayed") === 1;
      const among = (a: ItemId) => r.friendsNow(a) || (recent && r.friendsRecently(a));
      const owned = ctx.apps
        .filter((a) => r.friendsKnown(a) && r.steamGame(a) && among(a) && deckAtLeast(r, p)(a))
        .sort(
          chain(
            desc((a) => (r.friendsNow(a) ? 1 : 0)),
            desc(r.lastPlayed),
          ),
        );
      return [...owned, ...friendsOutside(ctx, recent)];
    },
  },
  almost_finished: {
    defaults: ALMOST,
    reads: ["game.achievementPercent"],
    pick(ctx, params) {
      const r = reader(ctx);
      const p = paramsOf(ALMOST, params);
      return ctx.apps
        .filter((a) => r.steamGame(a) && r.playtime(a) > 0 && deckAtLeast(r, p)(a))
        .filter((a) => r.achievements(a) >= p("minAchievementPct") && r.achievements(a) < 100)
        .sort(desc(r.achievements));
    },
  },
  couch_gaming: byCategories([SHARED_SCREEN, SHARED_SCREEN_PVP, SHARED_SCREEN_COOP]),
  coop_ready: byCategories([COOP, ONLINE_COOP, SHARED_SCREEN_COOP, LAN_COOP]),
  party_games: byCategories([SHARED_SCREEN, SHARED_SCREEN_PVP]),
  most_played_like: {
    defaults: LIKE_DEFAULTS,
    reads: CATEGORY_FIELDS,
    pick: (ctx, params) =>
      mostPlayedLike(ctx.snapshot, ctx.apps, ctx.clock, params).map((liked) => liked.id),
  },
  // The whole library, for the smart shelf's own condition and sort.
  custom: { defaults: {}, pick: (ctx) => [...ctx.apps] },
};

/** The fields an official recipe reads; none for a recipe the core does not hold. */
export function recipeReads(mode: string): readonly string[] {
  const recipe = RECIPES[mode];
  return recipe ? [...READ_BY_ALL, ...(recipe.reads ?? [])] : [];
}

/** Whether a recipe reads the online switches. */
export const recipeReadsOnline = (mode: string): boolean => RECIPES[mode]?.online === true;

/** The device's fields a recipe reads. */
export const recipeDeviceReads = (mode: string): readonly string[] =>
  RECIPES[mode]?.deviceReads ?? [];
