// What the shelf editors offer to pick: the source types, the built-in lists, the sort keys and the
// smart recipes with their parameters. The official ones are named by text key; a plugin's come
// from its registration, by its own name.
import type { ShelfSourceParameter } from "@deck-shelves/api";
import type { Diagnostic } from "@santojon/resolver";
import type { Condition } from "../conditions";
import type { Descriptor, Entry, Kind } from "../registry/registry";
import { CORE } from "../registry/official";
import { definitionsOf } from "../shelves/aliases";
import { inLanguage } from "../shelves/client-language";
import { prepared } from "../shelves/prepared";
import { schemaOf } from "../shelves/schema";
import { type ConditionField, holdsOnly, type ProviderName, rowFindings } from "./conditions";

export type SourceType =
  "collection" | "tab" | "filter" | "external" | "wishlist" | "store" | "builtin" | "smart";

export const SHELF_LIMIT_MAX = 50;
export const DEFAULT_SHELF_LIMIT = 20;
export const DEFAULT_REFRESH_MINUTES = 60;
export const REFRESH_MINUTES_MAX = 43_200;

/** The composite source's own sort that follows the shelf: an editor choice, never saved. */
export const FOLLOW_SHELF = "shelf";

/** A choice named by a text key, or by the name a plugin registered. */
export type Named = { readonly text: string } | { readonly name: string };

export interface Choice {
  readonly id: string;
  readonly label: Named;
}

/** A plugin's choice, with the data provider it comes from when it is a field. */
export interface PluginChoice extends Choice {
  readonly provider?: ProviderName;
  /** The options a plugin's filter type declares, which the editor draws under its row. */
  readonly options?: readonly ShelfSourceParameter[];
  /** False on one a list offers only while it is in use. */
  readonly listed?: false;
}

export interface SortChoice extends Choice {
  /** Needs the online features: an online sort, or a price one that only online sources fill. */
  readonly online?: "any" | "price";
}

export const BUILT_IN_LISTS: readonly Choice[] = [
  { id: "dynamic_collections", label: { text: "source_v3_dynamic_collections" } },
  { id: "pinned_games", label: { text: "source_v3_pinned" } },
  { id: "history_source", label: { text: "source_v3_history" } },
  { id: "session_queue_source", label: { text: "source_v3_session_queue" } },
  { id: "temporary_queue_source", label: { text: "source_v3_temporary_queue" } },
  { id: "recommended", label: { text: "source_v3_recommended" } },
];

const sort = (id: string, text: string, online?: SortChoice["online"]): SortChoice =>
  online ? { id, label: { text }, online } : { id, label: { text } };

/** The official sort keys in the order the lists show them. */
export const SORT_KEYS: readonly SortChoice[] = [
  sort("alphabetical", "sort_alpha"),
  sort("recent", "sort_recent"),
  sort("playtime", "sort_playtime"),
  sort("release_date", "sort_release_date"),
  sort("size_on_disk", "sort_size_on_disk"),
  sort("metacritic", "sort_metacritic"),
  sort("review_score", "sort_review_score"),
  sort("added", "sort_added"),
  sort("app_status", "sort_app_status"),
  sort("deck_compat", "sort_deck_compat"),
  sort("controller_support", "sort_controller_support"),
  sort("price_low", "sort_price_low", "price"),
  sort("discount_high", "sort_discount_high", "price"),
  sort("original_price_high", "sort_original_price_high", "price"),
  sort("random", "sort_random"),
  sort("friends_playing_now", "sort_friends_playing_now"),
  sort("owned_games", "sort_owned_games"),
  sort("completion_percent", "sort_completion_percent"),
  sort("closest_to_completion", "sort_closest_to_completion"),
  sort("family_shared_games", "sort_family_shared_games"),
  sort("most_friends_owning", "sort_most_friends_owning", "any"),
  sort("trending_among_friends", "sort_trending_among_friends", "any"),
  sort("source_order", "sort_source_order"),
  sort("manual", "sort_manual"),
];

/** Keys that take no direction and start no chain. */
export const SINGLE_KEYS: ReadonlySet<string> = new Set([
  "manual",
  "random",
  "source_order",
  FOLLOW_SHELF,
]);

/** The official recipes the editors offer, the custom one and the retired ones left out. */
export const SMART_RECIPES: readonly string[] = [
  "daily_pick",
  "deck_picks",
  "on_deck",
  "recently_played",
  "long_session",
  "random_pick",
  "not_started",
  "best_unplayed",
  "quick_play",
  "short_battery",
  "low_battery_mode",
  "interrupted",
  "non_steam",
  "spare_time",
  "time_of_day",
  "rediscover",
  "forgotten",
  "backlog_rescue",
  "forgotten_gems",
  "hidden_gems",
  "almost_finished",
  "couch_gaming",
  "coop_ready",
  "party_games",
  "most_played_like",
  "friends_playing",
  "travel_mode",
  "recent_hidden_installs",
  "weekly_rotation",
];

const SORT_OF_RECIPE: Readonly<Record<string, string>> = {
  quick_play: "recent",
  not_started: "alphabetical",
  deck_picks: "recent",
  rediscover: "playtime",
  best_unplayed: "alphabetical",
  interrupted: "recent",
  time_of_day: "recent",
  daily_pick: "random",
  on_deck: "recent",
  recently_played: "recent",
  long_session: "playtime",
  non_steam: "recent",
  random_pick: "random",
  forgotten: "added",
  spare_time: "recent",
  soundtracks: "alphabetical",
  videos: "alphabetical",
  demos: "recent",
  cloud_games: "recent",
  // The heuristic recipes rank their pool themselves; this sort applies after.
  backlog_rescue: "recent",
  forgotten_gems: "review_score",
  hidden_gems: "review_score",
  weekly_rotation: "alphabetical",
  short_battery: "recent",
  travel_mode: "size_on_disk",
  recent_hidden_installs: "added",
  low_battery_mode: "recent",
  friends_playing: "recent",
  almost_finished: "review_score",
  couch_gaming: "recent",
  coop_ready: "recent",
  party_games: "recent",
  // The recipe ranks by the play modes shared, which no sort key reads.
  most_played_like: "source_order",
  custom: "alphabetical",
};

export interface ParamControl {
  readonly label: Named;
  readonly unit?: Named;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** A digits field, a list of `options`, or a slider when unset. */
  readonly kind?: "text" | "list";
  readonly options?: readonly { readonly value: number; readonly label: Named }[];
}

type OfficialParam = Omit<ParamControl, "label" | "unit"> & { label: string; unit?: string };

// The official recipes' parameters as the editor draws them; their ranges are the registered ones.
const OFFICIAL_PARAMS: Readonly<Record<string, OfficialParam>> = {
  maxPlaytimeMinutes: {
    label: "smart_param_max_playtime",
    unit: "smart_unit_min",
    min: 0,
    max: 6000,
    step: 30,
    kind: "text",
  },
  minPlaytimeMinutes: {
    label: "smart_param_min_playtime",
    unit: "smart_unit_min",
    min: 0,
    max: 6000,
    step: 30,
    kind: "text",
  },
  monthsAgo: {
    label: "smart_param_months_ago",
    unit: "smart_unit_months",
    min: 1,
    max: 60,
    step: 1,
  },
  yearsAgo: { label: "smart_param_years_ago", unit: "smart_unit_years", min: 1, max: 10, step: 1 },
  daysAgo: { label: "smart_param_days_ago", unit: "smart_unit_days", min: 1, max: 365, step: 7 },
  // 0 to 3 are the client's compatibility categories.
  minDeckLevel: {
    label: "smart_param_min_deck_level",
    min: 0,
    max: 3,
    step: 1,
    kind: "list",
    options: [
      { value: 0, label: { text: "smart_deck_level_any" } },
      { value: 1, label: { text: "smart_deck_level_unsupported" } },
      { value: 2, label: { text: "smart_deck_level_playable" } },
      { value: 3, label: { text: "smart_deck_level_verified" } },
    ],
  },
  stalenessDays: {
    label: "smart_param_staleness_days",
    unit: "smart_unit_days",
    min: 7,
    max: 365,
    step: 7,
  },
  cooldownDays: {
    label: "smart_param_cooldown_days",
    unit: "smart_unit_days",
    min: 0,
    max: 60,
    step: 1,
  },
  minMetacritic: { label: "smart_param_min_metacritic", min: 0, max: 100, step: 5 },
  minReviewScore: { label: "smart_param_min_review_score", min: 0, max: 100, step: 5 },
  rotateEveryDays: {
    label: "smart_param_rotate_every_days",
    unit: "smart_unit_days",
    min: 1,
    max: 120,
    step: 1,
  },
  maxSizeMb: {
    label: "smart_param_max_size_mb",
    unit: "smart_unit_mb",
    min: 256,
    max: 51_200,
    step: 256,
    kind: "text",
  },
  batteryThresholdPct: {
    label: "smart_param_battery_threshold",
    unit: "smart_unit_pct",
    min: 5,
    max: 100,
    step: 5,
  },
  minAchievementPct: {
    label: "smart_param_min_achievement",
    unit: "smart_unit_pct",
    min: 0,
    max: 100,
    step: 5,
  },
  includeRecentlyPlayed: {
    label: "smart_param_include_recently_played",
    min: 0,
    max: 1,
    step: 1,
    kind: "list",
    options: [
      { value: 0, label: { text: "smart_param_recently_played_no" } },
      { value: 1, label: { text: "smart_param_recently_played_yes" } },
    ],
  },
  topGames: { label: "smart_param_top_games", min: 3, max: 20, step: 1 },
  lookbackDays: {
    label: "smart_param_days_ago",
    unit: "smart_unit_days",
    min: 30,
    max: 730,
    step: 30,
  },
  minShared: { label: "smart_param_min_shared", min: 1, max: 6, step: 1 },
};

/** What the choices read of the public registry. */
export interface ChoiceRegistrations {
  list<T extends Descriptor>(kind: Kind): readonly T[];
  find<T extends Descriptor>(kind: Kind, id: string): Entry<T> | undefined;
}

interface NamedDescriptor extends Descriptor {
  readonly displayName?: string;
  readonly label?: string;
}

interface RecipeDescriptor extends NamedDescriptor {
  readonly defaultParams?: Readonly<Record<string, number>>;
  readonly paramMeta?: Readonly<
    Record<string, { label?: unknown; min: number; max: number; step: number; unit?: string }>
  >;
}

interface SourceDescriptor extends NamedDescriptor {
  readonly parameters?: readonly ShelfSourceParameter[];
  readonly context?: { readonly requiresFocusedApp?: boolean };
}

interface FieldDescriptor {
  readonly id: string;
  readonly displayName?: string;
  readonly scope?: string;
  readonly type: string;
  readonly values?: readonly string[];
  readonly unit?: string;
  readonly uses?: readonly string[];
  readonly renderEditor?: ConditionField["editor"];
}

interface ProviderDescriptor extends NamedDescriptor {
  readonly fields?: readonly FieldDescriptor[];
  readonly aliases?: readonly {
    readonly sortKey?: string;
    readonly filterType?: string;
    readonly displayName?: string;
    readonly joined?: boolean;
    readonly options?: readonly ShelfSourceParameter[];
    readonly listed?: false;
  }[];
}

const DURATION_UNITS: Readonly<Record<string, string>> = {
  seconds: "s",
  minutes: "min",
  hours: "h",
};

const nameOf = (d: NamedDescriptor): Named => ({ name: d.displayName || d.label || d.id });

const providerOf = (p: ProviderDescriptor): ProviderName => ({
  id: p.id,
  name: p.displayName || p.id,
});

/** A provider's fields offered for one use; the game's only, as the editors' lists are. */
const fieldsFor = (p: ProviderDescriptor, use: string) =>
  (p.fields ?? []).filter((f) => f.scope === "game" && f.uses?.includes(use));

const unitOf = (f: FieldDescriptor) =>
  f.type === "duration" ? { unit: DURATION_UNITS[f.unit ?? ""] } : f.unit ? { unit: f.unit } : {};

function conditionField(f: FieldDescriptor, provider?: ProviderName): ConditionField {
  return {
    id: f.id,
    name: f.displayName || f.id,
    ...(provider ? { provider } : {}),
    type: f.type,
    ...(f.values ? { values: f.values } : {}),
    ...unitOf(f),
    ...(typeof f.renderEditor === "function" ? { editor: f.renderEditor } : {}),
  };
}

// The game and device catalogs are reached through the official types; the core's other
// providers offer their fields as fields, named by text key.
const CATALOGS = new Set(["game", "device"]);

function ownFields(registrations: ChoiceRegistrations): ConditionField[] {
  return registrations
    .list<ProviderDescriptor>("dataProvider")
    .filter((p) => !CATALOGS.has(p.id) && registrations.find("dataProvider", p.id)?.owner === CORE)
    .flatMap((p) => fieldsFor(p, "filter").map((f) => conditionField(f)));
}

/** An alias's filter type or sort key, by the alias's name, else by itself. */
const aliasChoice = (
  id: string,
  { displayName, listed }: { readonly displayName?: string; readonly listed?: false },
): PluginChoice => ({
  id,
  label: { name: displayName || id },
  ...(listed === false && { listed }),
});

/** A provider's sorts: its sort keys, then its fields declared for sorting. */
function providerSorts(p: ProviderDescriptor): PluginChoice[] {
  const provider = providerOf(p);
  return [
    ...(p.aliases ?? []).flatMap((a) => (a.sortKey ? [aliasChoice(a.sortKey, a)] : [])),
    ...fieldsFor(p, "sort").map((f) => ({
      id: f.id,
      label: { name: f.displayName || f.id },
      provider,
    })),
  ];
}

export interface RecipeChoice extends Choice {
  readonly official: boolean;
}

export interface SourceChoice extends Choice {
  readonly needsFocus: boolean;
  /** What the user sets on each shelf over the source, in the order its rows show. */
  readonly parameters?: readonly ShelfSourceParameter[];
}

export interface EditorChoices {
  /** The plugins' shelf sources, plain and context-aware. */
  sources(): readonly SourceChoice[];
  /** The official recipes the editors offer, then the plugins', in their order of registration. */
  recipes(): readonly RecipeChoice[];
  /** The plugins' sorts: their order providers, then their providers' sort keys and the fields
   *  they declare for sorting. */
  pluginSorts(): readonly PluginChoice[];
  isOfficialRecipe(id: string): boolean;
  /** The recipe's parameters as it starts; a copy. */
  recipeDefaults(id: string): Record<string, number>;
  /** The keys the recipe takes; for a recipe nothing registers, the keys it was saved with. */
  recipeParams(id: string, saved?: Readonly<Record<string, number>>): string[];
  paramControl(recipe: string, key: string): ParamControl | undefined;
  /** The sort a recipe starts with: its own for an official one, source order for a plugin's. */
  recipeSort(id: string): string;
  /** Whether a composite's joined result can hold every filter type of the tree. */
  readsJoined(tree: unknown): boolean;
  /** Whether a provider's alias holds the filter type, an official one included. */
  knowsFilter(type: string): boolean;
  /** The filter types the plugins' providers hold. */
  pluginFilters(): readonly PluginChoice[];
  /** The game fields a condition can test, offered for filters: the core's own providers' first,
   *  then the plugins'. */
  conditionFields(): readonly ConditionField[];
  /** What leaves a condition's row incomplete, read against every provider's aliases and fields. */
  rowFindings(condition: Condition): readonly Diagnostic[];
}

export function editorChoices(
  registrations: ChoiceRegistrations,
  clientLanguage: () => string | undefined = () => undefined,
): EditorChoices {
  const foreign = <T extends Descriptor>(kind: Kind): T[] =>
    registrations.list<T>(kind).filter((d) => registrations.find(kind, d.id)?.owner !== CORE);
  const recipe = (id: string) => registrations.find<RecipeDescriptor>("smartSource", id);
  const isOfficialRecipe = (id: string) => recipe(id)?.owner === CORE;

  return {
    sources: () =>
      [
        ...foreign<SourceDescriptor>("source").map((d) => ({ d, needsFocus: false })),
        ...foreign<SourceDescriptor>("contextSource").map((d) => ({
          d,
          needsFocus: d.context?.requiresFocusedApp === true,
        })),
      ].map(({ d, needsFocus }) => ({
        id: d.id,
        label: nameOf(d),
        needsFocus,
        parameters: d.parameters,
      })),
    recipes: () => [
      ...SMART_RECIPES.filter(isOfficialRecipe).map((id) => ({
        id,
        label: { text: `smart_template_${id}` },
        official: true,
      })),
      ...foreign<RecipeDescriptor>("smartSource").map((d) => ({
        id: d.id,
        label: nameOf(d),
        official: false,
      })),
    ],
    pluginSorts: () => [
      ...foreign<NamedDescriptor>("orderProvider").map((d) => ({ id: d.id, label: nameOf(d) })),
      ...foreign<ProviderDescriptor>("dataProvider").flatMap(providerSorts),
    ],
    isOfficialRecipe,
    recipeDefaults: (id) => ({ ...(recipe(id)?.descriptor.defaultParams ?? {}) }),
    recipeParams(id, saved) {
      const found = recipe(id)?.descriptor;
      if (!found) return Object.keys(saved ?? {});
      const keys = Object.keys(found.defaultParams ?? {});
      return isOfficialRecipe(id)
        ? keys
        : [...new Set([...keys, ...Object.keys(found.paramMeta ?? {})])];
    },
    paramControl(id, key) {
      const found = recipe(id);
      if (!found) return undefined;
      if (found.owner === CORE) {
        const meta = OFFICIAL_PARAMS[key];
        if (!meta) return undefined;
        const { label, unit, ...rest } = meta;
        return { ...rest, label: { text: label }, ...(unit ? { unit: { text: unit } } : {}) };
      }
      const meta = found.descriptor.paramMeta?.[key];
      if (!meta || ![meta.min, meta.max, meta.step].every(Number.isFinite)) return undefined;
      return {
        label: { name: String(meta.label ?? key) },
        ...(meta.unit ? { unit: { name: meta.unit } } : {}),
        min: meta.min,
        max: meta.max,
        step: meta.step,
      };
    },
    readsJoined(tree) {
      const joined = new Set(
        registrations
          .list<ProviderDescriptor>("dataProvider")
          .flatMap((p) =>
            (p.aliases ?? []).flatMap((a) => (a.joined && a.filterType ? [a.filterType] : [])),
          ),
      );
      return holdsOnly(tree, [...joined]);
    },
    knowsFilter: (type) =>
      registrations
        .list<ProviderDescriptor>("dataProvider")
        .some((p) => (p.aliases ?? []).some((a) => a.filterType === type)),
    pluginFilters: () =>
      foreign<ProviderDescriptor>("dataProvider").flatMap((p) =>
        (p.aliases ?? []).flatMap((a) =>
          a.filterType ? [{ ...aliasChoice(a.filterType, a), options: a.options }] : [],
        ),
      ),
    conditionFields: () => [
      ...ownFields(registrations),
      ...foreign<ProviderDescriptor>("dataProvider").flatMap((p) =>
        fieldsFor(p, "filter").map((f) => conditionField(f, providerOf(p))),
      ),
    ],
    recipeSort: (id) =>
      isOfficialRecipe(id) ? (SORT_OF_RECIPE[id] ?? "alphabetical") : "source_order",
    // A condition on the client's language is read in it, and cannot be read while none is known;
    // a type's options read as a shelf reads them.
    rowFindings: (condition) => {
      const ready = prepared(definitionsOf(registrations));
      const read = ready.condition(inLanguage(condition, clientLanguage())) ?? condition;
      return rowFindings(read, { definitions: ready.definitions, schema: schemaOf(registrations) });
    },
  };
}
