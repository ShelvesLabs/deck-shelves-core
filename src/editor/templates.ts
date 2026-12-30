// The shelves and smart shelves a user can start from and the drafts they open.
import type { Condition } from "../conditions";
import { CURRENT_LANGUAGE } from "../shelves/client-language";
import { DEFAULT_SHELF_LIMIT } from "./choices";
import { LANGUAGE_KINDS } from "./conditions";

type Doc = Record<string, unknown>;

export type TemplateCategory = "status" | "time" | "platform" | "together" | "online";
export type SmartCategory = "time" | "status" | "compat" | "platform" | "other";
export type TemplateOrigin = "library" | "store" | "both";

export interface ShelfTemplate {
  readonly id: string;
  /** The text key of its title. */
  readonly title: string;
  readonly category: TemplateCategory;
  readonly source: Doc;
  readonly sort?: string;
  /** Its condition also reads Store games, so the user picks where the games come from. */
  readonly chooseOrigin?: boolean;
  /** Offered only while the online features are on: without them it starts with no game. */
  readonly needsOnline?: true;
}

export interface SmartTemplate {
  readonly recipe: string;
  readonly category: SmartCategory;
}

export const TEMPLATE_CATEGORIES: readonly TemplateCategory[] = [
  "status",
  "time",
  "platform",
  "together",
  "online",
];
export const SMART_CATEGORIES: readonly SmartCategory[] = [
  "time",
  "status",
  "compat",
  "platform",
  "other",
];

const all = (...conditions: Condition[]): Condition => ({ match: "all", conditions });

function filter(sort: string, ...conditions: Condition[]): Doc {
  return {
    type: "filter",
    filter: conditions.length ? { sort, condition: all(...conditions) } : { sort },
  };
}

function template(
  id: string,
  category: TemplateCategory,
  source: Doc,
  more: Partial<ShelfTemplate> = {},
): ShelfTemplate {
  return { id, title: `template_${id}`, category, source, ...more };
}

const playTogether = (id: string, kind: string) =>
  template(
    id,
    "together",
    filter("alphabetical", { filter: "multiplayerType", options: { kind } }),
    {
      chooseOrigin: true,
    },
  );

export const SHELF_TEMPLATES: readonly ShelfTemplate[] = [
  template("favorites", "status", { type: "tab", tab: "favorites" }),
  // No library tab holds the recently played, so a sorted filter stands in for one.
  template("recent", "time", filter("recent")),
  // The client's tab of installed games can fill late, so the installed field is read instead.
  template("installed", "status", filter("alphabetical", { filter: "installed" })),
  template("most_played", "time", filter("playtime")),
  template("recently_added", "time", filter("added")),
  template(
    "awaiting_update",
    "status",
    filter("alphabetical", { filter: "installed" }, { filter: "updatePending" }),
  ),
  template("non_steam", "platform", filter("recent", { filter: "nonSteam" })),
  template(
    "long_session",
    "time",
    filter(
      "playtime",
      { filter: "installed" },
      { filter: "playtimeRange", options: { minHours: 3 } },
    ),
  ),
  template(
    "steam_cloud",
    "platform",
    filter("alphabetical", { filter: "cloudAvailable", options: {} }),
  ),
  template(
    "deck_verified",
    "platform",
    filter("alphabetical", { filter: "deviceCompatibility", options: { levels: ["verified"] } }),
  ),
  template(
    "vr_games",
    "platform",
    filter("recent", { filter: "vrSupport", options: { levels: ["only", "supported"] } }),
  ),
  template(
    "vr_only",
    "platform",
    filter("alphabetical", { filter: "vrSupport", options: { levels: ["only"] } }),
  ),
  template("top_reviewed", "status", filter("review_score")),
  template(
    "never_played",
    "status",
    filter("alphabetical", { filter: "playtimeRange", options: { maxHours: 0 } }),
  ),
  template(
    "deck_playable",
    "platform",
    filter("alphabetical", { filter: "deviceCompatibility", options: { levels: ["playable"] } }),
  ),
  playTogether("local_multiplayer", "local"),
  playTogether("local_coop", "local_coop"),
  playTogether("local_versus", "local_versus"),
  template(
    "borrowed_games",
    "together",
    filter("alphabetical", { filter: "familySharing", options: {} }),
  ),
];

const spoken = (id: string, options: Doc, more: Partial<ShelfTemplate> = {}) =>
  template(
    id,
    "status",
    filter("alphabetical", {
      filter: "gameLanguage",
      options: { language: CURRENT_LANGUAGE, ...options },
    }),
    more,
  );

/** The templates on the user's language: one condition each, on the language Steam is in. A single
 *  kind of support is known only from the store's lists. */
export const LANGUAGE_TEMPLATES: readonly ShelfTemplate[] = [
  spoken("my_language", { interface: true, subtitles: true, audio: true, match: "any" }),
  spoken("my_language_audio", { audio: true }, { needsOnline: true }),
  spoken("my_language_subtitles", { subtitles: true }, { needsOnline: true }),
];

const discount = (min: number, max: number): Condition =>
  all({ filter: "discount", options: { minDiscount: min, maxDiscount: max } });

export const ONLINE_TEMPLATES: readonly ShelfTemplate[] = [
  template("wishlist", "online", { type: "wishlist" }),
  template(
    "wishlist_on_sale",
    "online",
    { type: "wishlist", childFilter: discount(1, 99) },
    {
      sort: "discount_high",
    },
  ),
  template(
    "free_wishlist",
    "online",
    { type: "wishlist", childFilter: discount(100, 100) },
    {
      sort: "original_price_high",
    },
  ),
  template(
    "free_now",
    "online",
    { type: "store", childFilter: discount(100, 100) },
    {
      sort: "original_price_high",
    },
  ),
];

const EVERY_TEMPLATE = [...SHELF_TEMPLATES, ...LANGUAGE_TEMPLATES, ...ONLINE_TEMPLATES];
const BY_ID = new Map(EVERY_TEMPLATE.map((t) => [t.id, t] as const));
export const templateById = (id: string) => BY_ID.get(id);

export const DEFAULT_TEMPLATES: readonly ShelfTemplate[] = [
  "favorites",
  "recent",
  "recently_added",
].map((id) => BY_ID.get(id) as ShelfTemplate);

/** The templates the creation dialog offers: the online ones, last, and those that need the
 *  online features only while they are on. */
export const offeredTemplates = (online: boolean) =>
  online ? [...EVERY_TEMPLATE] : EVERY_TEMPLATE.filter((t) => !isOnline(t));

const isOnline = (t: ShelfTemplate) => t.category === "online" || t.needsOnline === true;

const smart = (recipe: string, category: SmartCategory): SmartTemplate => ({ recipe, category });

// In the order most likely to give games, highest first.
export const SMART_TEMPLATES: readonly SmartTemplate[] = [
  smart("daily_pick", "time"),
  smart("deck_picks", "compat"),
  smart("on_deck", "status"),
  smart("recently_played", "time"),
  smart("long_session", "time"),
  smart("random_pick", "other"),
  smart("not_started", "status"),
  smart("best_unplayed", "status"),
  smart("quick_play", "time"),
  smart("short_battery", "time"),
  smart("interrupted", "status"),
  smart("non_steam", "platform"),
  smart("spare_time", "time"),
  smart("time_of_day", "time"),
  smart("rediscover", "time"),
  smart("forgotten", "time"),
  smart("backlog_rescue", "status"),
  smart("forgotten_gems", "status"),
  smart("hidden_gems", "status"),
  smart("travel_mode", "status"),
  smart("recent_hidden_installs", "time"),
  smart("weekly_rotation", "other"),
  smart("low_battery_mode", "status"),
  smart("almost_finished", "status"),
  smart("couch_gaming", "status"),
  smart("coop_ready", "status"),
  smart("party_games", "status"),
  smart("most_played_like", "other"),
  smart("friends_playing", "status"),
];

const ONLINE_RECIPES: ReadonlySet<string> = new Set(["friends_playing"]);

export const offeredSmartTemplates = (online: boolean) =>
  online ? [...SMART_TEMPLATES] : SMART_TEMPLATES.filter((t) => !ONLINE_RECIPES.has(t.recipe));

const BORROWED: Condition = { filter: "familySharing", options: {} };

/** The source of a play-together template for the origin picked. "Only borrowed" narrows the
 *  library part alone: Store games are never borrowed. */
export function sourceForOrigin(
  tpl: ShelfTemplate,
  origin: TemplateOrigin,
  borrowedOnly = false,
): Doc {
  if (tpl.source.type !== "filter") return tpl.source;
  const own = (tpl.source.filter ?? {}) as Doc;
  const condition = (own.condition as Condition | undefined) ?? all();
  const conditions = "conditions" in condition ? condition.conditions : [condition];
  const library = borrowedOnly
    ? { ...tpl.source, filter: { ...own, condition: all(...conditions, BORROWED) } }
    : tpl.source;
  if (origin === "library") return library;
  const store = { type: "store", childFilter: condition };
  if (origin === "store") return store;
  return {
    type: "composite",
    combine: "union",
    sources: [library, { ...store, excludeOwned: true }],
  };
}

export const newShelfId = (random: () => number) => `s_${random().toString(16).slice(2, 10)}`;

/** A new shelf on `source`, as the editor's create mode starts it. */
export function shelfDraftOf(title: string, source: Doc, random: () => number, sort?: string): Doc {
  return {
    id: newShelfId(random),
    title,
    enabled: true,
    hidden: false,
    limit: DEFAULT_SHELF_LIMIT,
    matchNativeSize: false,
    highlightFirst: false,
    highlightAll: false,
    hideStatusLine: false,
    hideNewBadge: false,
    hideDiscountBadge: false,
    hideCompatIcons: false,
    hideNonSteamBadge: false,
    hideShelfTitle: false,
    hideGameNames: false,
    hideInstallIndicator: false,
    hideSeeMore: false,
    hideRefreshCard: false,
    source,
    ...(sort ? { sort } : {}),
  };
}

export const blankShelfDraft = (title: string, random: () => number) =>
  shelfDraftOf(title, { type: "tab", tab: "" }, random);

/** A new smart shelf on a recipe: hidden games left out, the recipe's own hours and overlay. */
export function smartDraftOf(recipe: string, title: string, random: () => number): Doc {
  const draft: Doc = {
    id: newShelfId(random),
    title,
    mode: recipe,
    enabled: true,
    hidden: false,
    condition: all({ filter: "hidden", options: { mode: "exclude" } }),
  };
  if (recipe === "spare_time")
    draft.visibleHours = [
      { start: 6, end: 9 },
      { start: 12, end: 14 },
      { start: 19, end: 22 },
    ];
  else if (recipe === "long_session_night") draft.visibleHours = [{ start: 19, end: 23 }];
  else if (recipe === "friends_playing") {
    draft.friendsPlayingOverlay = true;
    draft.friendsPlayingOverlayRecent = true;
  }
  return draft;
}

function conditionParts(tree: unknown): string[] {
  const c = tree as Doc | undefined;
  if (!c || typeof c !== "object") return [];
  if (Array.isArray(c.conditions)) return (c.conditions as unknown[]).flatMap(conditionParts);
  if (typeof c.filter !== "string") return [];
  const o = (c.options ?? {}) as Doc;
  const levels = Array.isArray(o.levels) ? `=${[...(o.levels as string[])].sort().join(",")}` : "";
  const kind = typeof o.kind === "string" ? `:${o.kind}` : "";
  const support = LANGUAGE_KINDS.filter((name) => o[name] === true).map((name) => `+${name}`);
  const hours = (["minHours", "maxHours"] as const)
    .filter((key) => typeof o[key] === "number")
    .map((key) => `@${key}=${o[key]}`)
    .join("");
  return [`${c.filter}${levels}${kind}${hours}${support.join("")}`];
}

/** What tells two sources apart for the templates: the tab, or the filter's conditions. */
export function sourceSignature(source: unknown): string {
  const s = source as Doc | undefined;
  if (!s || typeof s !== "object") return "";
  if (s.type === "tab") return `tab:${s.tab}`;
  if (s.type === "filter") {
    const parts = conditionParts(((s.filter ?? {}) as Doc).condition);
    return `filter:${parts.sort().join("|")}`;
  }
  return String(s.type ?? "");
}

/** The templates a document already has a shelf of, and the recipes its smart shelves use. */
export function coveredTemplates(
  shelves: readonly { readonly source?: unknown }[],
  recipes: readonly string[],
): string[] {
  const existing = new Set(shelves.map((s) => sourceSignature(s.source)));
  const covered = new Set<string>(recipes);
  for (const tpl of EVERY_TEMPLATE)
    if (existing.has(sourceSignature(tpl.source))) covered.add(tpl.id);
  return [...covered];
}
