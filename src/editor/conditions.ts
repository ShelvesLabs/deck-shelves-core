// The condition editor's rules: the official filter types in the reference's order, what each starts
// with and when it is complete, the types a list offers, and a condition moved to another type. A
// group nests conditions with its own way; the composites keep their conditions in their options.
import {
  type Definitions,
  type Diagnostic,
  type Request,
  type Schema,
  validateRequest,
} from "@santojon/resolver";
import {
  type Condition,
  type ConditionGroup,
  type FieldCondition,
  type FilterCondition,
  isBounded,
} from "../conditions";
import { CURRENT_LANGUAGE } from "../shelves/client-language";
import { LANGUAGE_TYPE } from "../shelves/language-asks";

type Doc = Record<string, unknown>;

export const FILTER_TYPES = [
  "installed",
  "favorites",
  "nonSteam",
  "hidden",
  "updatePending",
  "deckCompatibility",
  "deviceCompatibility",
  "shortcutType",
  "playedWithinDays",
  "playtimeRange",
  "recentlyActive",
  "neglected",
  "nameIncludes",
  "nameRegex",
  "developer",
  "publisher",
  "appIdList",
  "cloudAvailable",
  "controllerSupport",
  "systemCompatibility",
  "steamosCompatibility",
  "machineCompatibility",
  "frameCompatibility",
  "remotePlayLocation",
  "libraryLocation",
  "friendsPlayingNow",
  "friendsPlayedRecently",
  "friends",
  "collection",
  "group",
  "weightedFilter",
  "priorityFilter",
  "exclusionGroup",
  "appStatus",
  "discount",
  "priceRange",
  "reviewScore",
  "releaseDate",
  "purchaseDate",
  "comingSoon",
  "vrSupport",
  "genres",
  "categories",
  "franchise",
  "multiplayerType",
  "playedOnce",
  "installedSizeRange",
  "customTags",
  "parserCategories",
  "storeTag",
  "storeCategory",
  "familySharing",
  "achievements",
  "achievementPercentRange",
  "neverCompleted",
  "gameLanguage",
] as const;

export const COMPAT_LEVELS = ["verified", "playable", "unsupported", "unknown"] as const;
export const VR_LEVELS = ["only", "supported", "none"] as const;
// The client's own app types.
export const SHORTCUT_KINDS = [
  "game",
  "software",
  "tool",
  "demo",
  "dlc",
  "music",
  "video",
  "comic",
  "guide",
  "driver",
  "config",
  "hardware",
  "beta",
  "link",
] as const;
/** The Steam features a condition picks from, by the store's ids. */
export const STEAM_FEATURES = ["1", "2", "9", "18", "22", "23", "28", "30", "31", "44", "61"];
/** The types a composite's joined result can read: games outside the library carry them too. */
export const JOINED_TYPES = [
  "multiplayerType",
  "categories",
  "genres",
  "vrSupport",
  "discount",
  "priceRange",
  "gameLanguage",
] as const;
/** The kinds of support a game language condition asks for, each an option of its own. */
export const LANGUAGE_KINDS = ["interface", "subtitles", "audio"] as const;

const GROUPING = ["group", "weightedFilter", "priorityFilter", "exclusionGroup"] as const;
const COMPOSITES = new Set<string>(["weightedFilter", "priorityFilter", "exclusionGroup"]);
const ONLINE = new Set(["discount", "priceRange"]);
const ONLINE_FEATURE = new Set([
  "genres",
  "categories",
  "franchise",
  "friends",
  "reviewScore",
  "releaseDate",
  "comingSoon",
]);

const levels = (): Doc => ({ levels: ["verified", "playable"] });

const STARTING: Readonly<Record<string, () => Doc>> = {
  hidden: () => ({ mode: "exclude" }),
  deckCompatibility: levels,
  deviceCompatibility: levels,
  steamosCompatibility: levels,
  machineCompatibility: levels,
  frameCompatibility: levels,
  vrSupport: () => ({ levels: ["only", "supported"] }),
  reviewScore: () => ({ op: ">=", value: 75, source: "metacritic" }),
  releaseDate: () => ({ op: "after", ts: 0 }),
  purchaseDate: () => ({ op: "after", ts: 0 }),
  storeCategory: () => ({ ids: [], mode: "any" }),
  playedWithinDays: () => ({ days: 30 }),
  recentlyActive: () => ({ minMinutes: 1 }),
  neglected: () => ({ days: 30 }),
  nameIncludes: () => ({ text: "" }),
  nameRegex: () => ({ pattern: "" }),
  friendsPlayedRecently: () => ({ days: 14 }),
  collection: () => ({ collectionId: "" }),
  developer: () => ({ developers: [] }),
  publisher: () => ({ publishers: [] }),
  appIdList: () => ({ appIds: [] }),
  controllerSupport: () => ({ min: 1 }),
  remotePlayLocation: () => ({ mode: "remote-only" }),
  libraryLocation: () => ({ libraryIds: [] }),
  shortcutType: () => ({ kinds: ["game"] }),
  appStatus: () => ({ groups: ["downloading", "queued"] }),
  discount: () => ({ minDiscount: 10, maxDiscount: 100 }),
  genres: () => ({ genres: [] }),
  categories: () => ({ categories: [] }),
  franchise: () => ({ franchise: "" }),
  multiplayerType: () => ({ kind: "any" }),
  playedOnce: () => ({ maxMinutes: 60 }),
  installedSizeRange: () => ({ minMB: 0 }),
  customTags: () => ({ tags: [] }),
  parserCategories: () => ({ tags: [] }),
  storeTag: () => ({ tags: [], mode: "any" }),
  friends: () => ({ min: 1 }),
  achievements: () => ({ min: 1 }),
  achievementPercentRange: () => ({ min: 0, max: 100 }),
  gameLanguage: () => ({ language: CURRENT_LANGUAGE, subtitles: true, audio: true, match: "any" }),
  weightedFilter: () => ({ conditions: [], weights: [], threshold: 1 }),
  priorityFilter: () => ({ conditions: [] }),
  exclusionGroup: () => ({ conditions: [] }),
};

/** The options a new condition of an official type starts with; a copy. */
export const startingOptions = (type: string): Doc => STARTING[type]?.() ?? {};

const listed = (v: unknown) => Array.isArray(v) && v.length > 0;
const num = (v: unknown, fallback: number) => Number(v ?? fallback);

const COMPLETE_WHEN: Readonly<Record<string, (o: Doc) => boolean>> = {
  hidden: (o) => !!o.mode,
  deckCompatibility: (o) => listed(o.levels),
  deviceCompatibility: (o) => listed(o.levels),
  steamosCompatibility: (o) => listed(o.levels),
  machineCompatibility: (o) => listed(o.levels),
  frameCompatibility: (o) => listed(o.levels),
  vrSupport: (o) => listed(o.levels),
  reviewScore: (o) => num(o.value, -1) >= 0 && num(o.value, 101) <= 100,
  releaseDate: (o) => o.op === "unknown" || num(o.ts, 0) > 0,
  purchaseDate: (o) => o.op === "unknown" || num(o.ts, 0) > 0,
  storeCategory: (o) => listed(o.ids),
  playedWithinDays: (o) => num(o.days, 0) > 0,
  nameIncludes: (o) => String(o.text ?? "").length > 0,
  nameRegex: (o) => String(o.pattern ?? "").length > 0,
  friendsPlayedRecently: (o) => num(o.days, 0) > 0,
  collection: (o) => Boolean(o.collectionId),
  developer: (o) => listed(o.developers),
  publisher: (o) => listed(o.publishers),
  appIdList: (o) => listed(o.appIds),
  shortcutType: (o) => listed(o.kinds),
  appStatus: (o) => listed(o.groups),
  discount: (o) => num(o.minDiscount, 0) >= 0 && num(o.minDiscount, 0) <= 100,
  genres: (o) => listed(o.genres),
  categories: (o) => listed(o.categories),
  franchise: (o) => String(o.franchise ?? "").trim().length > 0,
  customTags: (o) => listed(o.tags),
  parserCategories: (o) => listed(o.tags),
  storeTag: (o) => listed(o.tags),
  friends: (o) => num(o.min, 0) >= 1,
  gameLanguage: (o) => Boolean(o.language) && LANGUAGE_KINDS.some((kind) => o[kind] === true),
  weightedFilter: (o) => listed(o.conditions),
  priorityFilter: (o) => listed(o.conditions),
  exclusionGroup: (o) => listed(o.conditions),
};

const OFFICIAL = new Set<string>(FILTER_TYPES);
/** The text key naming each official type. */
export const TYPE_TEXTS: Readonly<Record<string, string>> = {
  installed: "filter_type_installed",
  favorites: "filter_type_favorites",
  nonSteam: "filter_type_non_steam",
  hidden: "filter_type_hidden",
  updatePending: "filter_type_update_pending",
  isNew: "filter_type_is_new",
  deckCompatibility: "filter_type_deck_compatibility",
  deviceCompatibility: "filter_type_device_compatibility",
  playedWithinDays: "filter_type_played_within_days",
  playtimeRange: "filter_type_playtime_range",
  recentlyActive: "filter_type_recently_active",
  neglected: "filter_type_neglected",
  nameIncludes: "filter_type_name_includes",
  nameRegex: "filter_type_name_regex",
  friendsPlayingNow: "filter_type_friends_playing_now",
  friendsPlayedRecently: "filter_type_friends_played_recently",
  collection: "filter_type_collection",
  developer: "filter_type_developer",
  publisher: "filter_type_publisher",
  appIdList: "filter_type_app_id_list",
  cloudAvailable: "filter_type_cloud_available",
  controllerSupport: "filter_type_controller_support",
  systemCompatibility: "filter_type_system_compatibility",
  steamosCompatibility: "filter_type_steamos_compatibility",
  machineCompatibility: "filter_type_machine_compatibility",
  frameCompatibility: "filter_type_frame_compatibility",
  remotePlayLocation: "filter_type_remote_play",
  libraryLocation: "filter_type_library_location",
  group: "filter_type_group",
  shortcutType: "filter_type_shortcut_type",
  appStatus: "filter_type_app_status",
  discount: "filter_type_discount",
  priceRange: "filter_type_price_range",
  reviewScore: "filter_type_review_score",
  releaseDate: "filter_type_release_date",
  comingSoon: "filter_type_coming_soon",
  vrSupport: "filter_type_vr_support",
  genres: "filter_type_genres",
  categories: "filter_type_categories",
  franchise: "filter_type_franchise",
  multiplayerType: "filter_type_multiplayer_type",
  playedOnce: "filter_type_played_once",
  installedSizeRange: "filter_type_installed_size",
  customTags: "filter_type_custom_tags",
  parserCategories: "filter_type_parser_categories",
  storeTag: "filter_type_store_tag",
  storeCategory: "filter_type_store_category",
  purchaseDate: "filter_type_purchase_date",
  friends: "filter_type_friends",
  achievements: "filter_type_achievements",
  achievementPercentRange: "filter_type_achievement_percent",
  neverCompleted: "filter_type_never_completed",
  familySharing: "filter_type_family_sharing",
  gameLanguage: "filter_type_game_language",
  weightedFilter: "filter_type_weighted",
  priorityFilter: "filter_type_priority",
  exclusionGroup: "filter_type_exclusion",
};

export const isGroup = (c: Condition): c is ConditionGroup =>
  "match" in c && Array.isArray((c as ConditionGroup).conditions);
export const isField = (c: Condition): c is FieldCondition =>
  typeof (c as FieldCondition).field === "string";
const isFilter = (c: Condition): c is FilterCondition =>
  typeof (c as FilterCondition).filter === "string";

/** What a row edits: an official or plugin filter type, a group, a plugin field, or neither. */
export type RowType =
  | { readonly kind: "type"; readonly id: string }
  | { readonly kind: "field"; readonly id: string }
  | { readonly kind: "other" };

// A group the editor nests: `all` or `any`; a weighted or a count group is one condition.
const isNested = (c: Condition): c is ConditionGroup => isGroup(c) && !isBounded(c);

export function rowType(c: Condition): RowType {
  if (isNested(c)) return { kind: "type", id: "group" };
  if (isFilter(c)) return { kind: "type", id: c.filter };
  if (isField(c)) return { kind: "field", id: c.field };
  return { kind: "other" };
}

/** The value a type picker holds for a row's type. */
export const typeKey = (t: RowType): string =>
  t.kind === "type" ? `type:${t.id}` : t.kind === "field" ? `field:${t.id}` : "other";

export const optionsOf = (c: Condition): Doc =>
  isFilter(c) ? { ...((c.options as Doc | undefined) ?? {}) } : {};

/** The conditions a group or a composite holds; none for any other condition. */
export function innerConditions(c: Condition): readonly Condition[] {
  if (isNested(c)) return c.conditions;
  if (isFilter(c) && COMPOSITES.has(c.filter)) {
    const inner = (c.options as Doc | undefined)?.conditions;
    return Array.isArray(inner) ? (inner as Condition[]) : [];
  }
  return [];
}

export const isGrouping = (id: string) => (GROUPING as readonly string[]).includes(id);
export const GROUPING_TYPES: readonly string[] = GROUPING;

/** A new condition of an official or plugin filter type, or a group for `group`. */
export function conditionOf(
  type: string,
  inner: readonly Condition[] = [],
  negate = false,
): Condition {
  const flag = negate ? { negate: true as const } : {};
  if (type === "group") return { match: "all", conditions: [...inner], ...flag };
  const options = startingOptions(type);
  if (COMPOSITES.has(type) && inner.length > 0) {
    options.conditions = [...inner];
    if (type === "weightedFilter") options.weights = inner.map(() => 1);
  }
  return { filter: type, options, ...flag };
}

/** The row moved to another filter type: its own options, the negation kept, and between grouping
 *  types the conditions inside. The same type answers the same condition. */
export function withType(c: Condition, type: string): Condition {
  const now = rowType(c);
  if (now.kind === "type" && now.id === type) return c;
  const inner = isGrouping(type) ? innerConditions(c) : [];
  return conditionOf(type, inner, c.negate === true);
}

/** Replaces a group's or a composite's conditions; a weighted composite keeps its weights aligned
 *  by what the change did. */
export function withInner(
  c: Condition,
  next: readonly Condition[],
  change?: ListChange,
): Condition {
  if (isGroup(c)) return { ...c, conditions: [...next] };
  if (!isFilter(c)) return c;
  const options = optionsOf(c);
  options.conditions = [...next];
  if (c.filter === "weightedFilter") {
    const weights = Array.isArray(options.weights) ? [...(options.weights as number[])] : [];
    while (weights.length < innerConditions(c).length) weights.push(1);
    if (change?.kind === "add") weights.push(1);
    else if (change?.kind === "remove") weights.splice(change.index, 1);
    options.weights = weights.slice(0, next.length);
  }
  return { ...c, options };
}

/** What one edit of a condition list did. */
export type ListChange =
  | { readonly kind: "add" }
  | { readonly kind: "replace"; readonly index: number }
  | { readonly kind: "remove"; readonly index: number };

/** A tree as a list: a plain group as itself, anything else as the only condition under all. */
export function asList(tree: Condition | undefined): ConditionGroup {
  if (!tree) return { match: "all", conditions: [] };
  if (isNested(tree) && !tree.negate) return tree;
  return { match: "all", conditions: [tree] };
}

export const isOnlineType = (type: string) => ONLINE.has(type) || ONLINE_FEATURE.has(type);

export interface TypeGates {
  readonly allowOnlineFilters: boolean;
  readonly onlineFeaturesOn: boolean;
  readonly only?: readonly string[];
}

function allowed(type: string, gates: TypeGates): boolean {
  if (gates.only && !gates.only.includes(type)) return false;
  if (ONLINE.has(type)) return gates.allowOnlineFilters;
  if (ONLINE_FEATURE.has(type)) return gates.onlineFeaturesOn;
  return true;
}

/** The official types a list offers; the row's own type always among them. */
export function officialOffered(current: string | undefined, gates: TypeGates): string[] {
  return FILTER_TYPES.filter((type) => type === current || allowed(type, gates));
}

/** Whether a type's row holds the values it needs; whether they read is the findings'. */
export function isFilled(c: Condition): boolean {
  const type = rowType(c);
  if (type.kind !== "type") return false;
  if (type.id === "group") return innerConditions(c).length > 0;
  if (!OFFICIAL.has(type.id)) return true;
  return COMPLETE_WHEN[type.id]?.(optionsOf(c)) ?? true;
}

/** What a row is checked against: the definitions of the types it names and the fields. */
export interface RowCheck {
  readonly definitions: Definitions;
  readonly schema: Schema;
}

// Besides the errors, the warnings that say a condition cannot mean what it states.
const UNFIT = new Set(["group.empty", "range.reversed", "day.outOfCalendar", "enum.undeclared"]);

// A row's own findings, under `source.condition`; those of the conditions it holds belong to
// their own rows.
const ownPath = ({ path }: Diagnostic) =>
  path[2] !== "conditions" && !(path[2] === "options" && path[3] === "conditions");

/** The findings that leave a row incomplete. */
export function rowFindings(c: Condition, check: RowCheck): Diagnostic[] {
  const request: Request = {
    source: { kind: "filter", condition: c },
    limit: 1,
    viewId: "",
    seed: 0,
    clock: { now: 0, offsetMinutes: 0 },
    definitions: check.definitions,
  };
  return validateRequest(request, check.schema)
    .filter(ownPath)
    .filter((d) => d.severity === "error" || UNFIT.has(d.code));
}

/** What a game language row's note says, in the order it says it. */
export type LanguageNote = "unavailable" | "offline" | "asking" | "unanswered" | "negated";

export interface LanguagesState {
  /** Whether the place gives the languages of games at all. */
  readonly available: boolean;
  readonly onlineFeaturesOn: boolean;
  /** How many games' lists the store is being asked for. */
  readonly pending: number;
  /** How many it gave no lists for the last time they were asked. */
  readonly unanswered: number;
}

const answeredByLibrary = (o: Doc) =>
  o.match !== "all" && LANGUAGE_KINDS.every((kind) => o[kind] === true);

// What the store's lists still owe the condition: all of them while the online features are off.
function owed(state: LanguagesState): LanguageNote[] {
  if (!state.onlineFeaturesOn) return ["offline"];
  if (state.pending > 0) return ["asking"];
  return state.unanswered > 0 ? ["unanswered"] : [];
}

/** What is missing for a game language condition to answer every game; nothing when the three
 *  kinds are asked with at least one, which the library answers by itself. */
export function languageNotes(c: Condition, state: LanguagesState): LanguageNote[] {
  if (!state.available) return ["unavailable"];
  if (answeredByLibrary(optionsOf(c))) return [];
  return c.negate === true ? [...owed(state), "negated"] : owed(state);
}

/** Whether the row is a game language condition. */
export const isLanguageRow = (c: Condition) => isFilter(c) && c.filter === LANGUAGE_TYPE;

const SHOWN: Readonly<Record<string, string>> = {
  nameIncludes: "text",
  nameRegex: "pattern",
  franchise: "franchise",
  developer: "developers",
  publisher: "publishers",
  genres: "genres",
  categories: "categories",
  customTags: "tags",
  parserCategories: "tags",
  storeTag: "tags",
  appIdList: "appIds",
};

/** The value a closed row shows after its name; a collection by its name. */
export function shownValue(c: Condition, collectionName: (id: string) => string | undefined) {
  const type = rowType(c);
  if (type.kind !== "type") return "";
  const o = optionsOf(c);
  const value =
    type.id === "collection" ? collectionName(String(o.collectionId)) : o[SHOWN[type.id] ?? ""];
  return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}

/** Whether every condition of the tree, at any depth, has a type the list allows; grouping
 *  conditions fit when what they hold does. */
export function holdsOnly(tree: unknown, only: readonly string[]): boolean {
  if (!tree || typeof tree !== "object") return true;
  const c = tree as Condition;
  const type = rowType(c);
  if (type.kind !== "type") return false;
  if (!isGrouping(type.id) && !only.includes(type.id)) return false;
  return innerConditions(c).every((x) => holdsOnly(x, only));
}

/** Text split at commas, trimmed, empty items dropped. */
export const splitList = (raw: string): string[] =>
  raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** A day as the date fields show it, from seconds since the epoch; empty for none. */
export function dayOf(seconds: unknown): string {
  const n = Number(seconds ?? 0);
  if (!n) return "";
  try {
    return new Date(n * 1000).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

/** Seconds since the epoch for the typed day; 0 when it reads as no date. */
export function secondsOf(raw: string): number {
  const ms = Date.parse((raw || "").trim());
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

export const MINUTES_A_DAY = 1440;
const DEFAULT_WINDOW = 14 * MINUTES_A_DAY;
// The windows the friends filter offers, in minutes: from a quarter of an hour to 30 days.
const WINDOWS = [15, 60, 360, ...[1, 3, 7, 14, 30].map((days) => days * MINUTES_A_DAY)];

/** The window stored days give, in whole minutes; anything but a number reads as 14 days, as
 *  the filter reads it. */
export function windowMinutes(days: unknown): number {
  if (typeof days !== "number" || !Number.isFinite(days) || days < 0) return DEFAULT_WINDOW;
  return Math.round(days * MINUTES_A_DAY);
}

/** The windows on offer, the stored one among them so it shows and stays as it is. */
export const windowChoices = (minutes: number): number[] =>
  WINDOWS.includes(minutes) ? [...WINDOWS] : [...WINDOWS, minutes].sort((a, b) => a - b);

/** A window in the largest unit that counts it whole. */
export function windowUnit(minutes: number): { unit: "days" | "hours" | "minutes"; value: number } {
  if (minutes > 0 && minutes % MINUTES_A_DAY === 0) {
    return { unit: "days", value: minutes / MINUTES_A_DAY };
  }
  if (minutes > 0 && minutes % 60 === 0) return { unit: "hours", value: minutes / 60 };
  return { unit: "minutes", value: minutes };
}

/** The data provider a plugin's field or sort comes from, by the name it registered. */
export interface ProviderName {
  readonly id: string;
  readonly name: string;
}

/** A plugin's field a condition can test, as the type list offers it. */
export interface ConditionField {
  readonly id: string;
  readonly name: string;
  readonly provider?: ProviderName;
  readonly type: string;
  readonly values?: readonly string[];
  readonly unit?: string;
  /** The field's own editor, for what the generated row does not cover. */
  readonly editor?: (props: {
    condition: FieldCondition;
    onChange: (next: FieldCondition) => void;
  }) => unknown;
}

const NUMBERS = new Set(["number", "percentage", "duration"]);
const DAYS = new Set(["date", "datetime"]);

/** A new condition on a field, as the row its type generates starts it. */
export function fieldCondition(field: ConditionField, negate = false): FieldCondition {
  const flag = negate ? { negate: true as const } : {};
  const start = (operator: string, value?: unknown): FieldCondition =>
    value === undefined
      ? { field: field.id, operator, ...flag }
      : { field: field.id, operator, value, ...flag };
  if (field.type === "boolean") return start("equals", true);
  if (NUMBERS.has(field.type)) return start("greaterThanOrEqual");
  if (field.type === "enum") return start("isAnyOf", []);
  if (field.type === "string") return start("contains", "");
  if (DAYS.has(field.type)) return start("after");
  return start("hasAnyOf", []);
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The bounds a number field condition holds. */
export function boundsOf(c: FieldCondition): { min?: number; max?: number } {
  if (c.operator === "between" && Array.isArray(c.value))
    return { min: c.value[0] as number, max: c.value[1] as number };
  if (c.operator === "greaterThanOrEqual" && finite(c.value)) return { min: c.value };
  if (c.operator === "lessThanOrEqual" && finite(c.value)) return { max: c.value };
  return {};
}

/** The condition for the bounds given, both, one or none. */
export function withBounds(c: FieldCondition, min?: number, max?: number): FieldCondition {
  const { value: _v, ...rest } = c;
  if (finite(min) && finite(max)) return { ...rest, operator: "between", value: [min, max] };
  if (finite(max)) return { ...rest, operator: "lessThanOrEqual", value: max };
  if (finite(min)) return { ...rest, operator: "greaterThanOrEqual", value: min };
  return { ...rest, operator: "greaterThanOrEqual" };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function fieldComplete(c: FieldCondition, field: ConditionField | undefined): boolean {
  if (!field) return false;
  if (field.editor || field.type === "boolean") return true;
  if (NUMBERS.has(field.type)) return Object.keys(boundsOf(c)).length > 0;
  if (field.type === "string") return typeof c.value === "string" && c.value.length > 0;
  if (DAYS.has(field.type))
    return c.operator === "isUnknown" || (typeof c.value === "string" && DAY.test(c.value));
  return listed(c.value);
}
