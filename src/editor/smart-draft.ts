// A smart shelf as its editor holds it, what a save writes back, and the saved smart filter it
// can save and apply.
import type { Condition } from "../conditions";
import { isUnlimited } from "../settings/shelves";
import { DEFAULT_REFRESH_MINUTES, type EditorChoices } from "./choices";
import {
  hasConditions,
  onOrUnset,
  type Reverse,
  savedHold,
  shownHold,
  type Sort,
} from "./shelf-draft";

type Doc = Record<string, unknown>;
type Position = "left" | "center" | "right";

export interface HourRange {
  readonly start: number;
  readonly end: number;
}

export interface SmartDraft {
  readonly title: string;
  readonly mode: string;
  readonly compositeModes: readonly string[];
  readonly compositeCombine: "union" | "intersection";
  readonly limit: number;
  /** Whether the shelf shows every game, the limit kept beside it. */
  readonly unlimited: boolean;
  readonly sort: Sort;
  readonly sortReverse: Reverse;
  /** How long a random order's draw holds, in hours; 0 is each start. */
  readonly randomHoldHours: number;
  readonly manualBaseSort: string;
  readonly manualBaseSortReverse: boolean;
  readonly manualOrder: readonly number[];
  readonly condition?: Condition;
  readonly matchNativeSize: boolean;
  readonly highlightFirst: boolean;
  readonly highlightAll: boolean;
  readonly highlightRandom: boolean;
  readonly enableLogo: boolean;
  readonly enableIcon: boolean;
  readonly enableDescription: boolean;
  readonly descriptionScale: number;
  readonly descriptionBelowLogo: boolean;
  readonly logoPosition: Position;
  readonly descriptionPosition: Position;
  readonly logoSize: number;
  readonly logoTopOffset: number;
  readonly iconVerticalAlign: "top" | "center" | "bottom";
  readonly shelfTitlePosition: Position;
  readonly gameNamePosition: Position;
  readonly playtimePosition: Position;
  readonly descriptionHeight: number;
  readonly descriptionLogoGap: number;
  readonly fullPageShelf: boolean;
  readonly highlightedAppIds: readonly number[];
  readonly hideStatusLine: boolean;
  readonly hideNewBadge: boolean;
  readonly hideDiscountBadge: boolean;
  readonly hideCompatIcons: boolean;
  readonly hideNonSteamBadge: boolean;
  readonly hideShelfTitle: boolean;
  readonly hideGameNames: boolean;
  readonly hideInstallIndicator: boolean;
  readonly hideSeeMore: boolean;
  readonly hideRefreshCard: boolean;
  readonly heroEnabled: boolean;
  readonly gameInfoAbove: boolean;
  readonly friendsPlayingOverlay: boolean;
  readonly friendsPlayingOverlayRecent: boolean;
  readonly dedupeByExactName: boolean;
  readonly hiddenAppIds: readonly number[];
  readonly refreshIntervalMinutes: number;
  readonly smartParams: Readonly<Record<string, number>>;
  readonly visibleHoursEnabled: boolean;
  readonly defaultHours: readonly HourRange[];
  /** Ranges of their own for some weekdays, 0 for Sunday. */
  readonly dayOverrides: Readonly<Record<string, readonly HourRange[]>>;
  readonly visibleDaysOfWeek: readonly number[];
  readonly allowDayOverrides: boolean;
  readonly visibility?: unknown;
  readonly autoPin?: unknown;
  readonly autoCollapse?: unknown;
  readonly autoCollapseWhenEmpty: boolean;
}

/** The spare time recipe's hours when the shelf sets none. */
export const SPARE_TIME_HOURS: readonly HourRange[] = [
  { start: 6, end: 9 },
  { start: 12, end: 14 },
  { start: 19, end: 22 },
];
export const NEW_RANGE: HourRange = { start: 9, end: 17 };
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

const POSITIONS = ["left", "center", "right"] as const;
const ALIGNS = ["top", "center", "bottom"] as const;
const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" ? Math.max(min, Math.min(max, value)) : fallback;
const flag = (value: unknown) => (value ?? false) === true;

const rangeOf = (r: Doc): HourRange => ({ start: Number(r.start) || 0, end: Number(r.end) || 0 });
const named = (r: Doc) => Array.isArray(r.days) && r.days.length > 0;

/** The ranges without days, and per weekday the ranges that name it. */
export function splitHours(hours: unknown): {
  defaults: HourRange[];
  overrides: Record<string, HourRange[]>;
} {
  const list = Array.isArray(hours) ? (hours as Doc[]) : [];
  const overrides: Record<string, HourRange[]> = {};
  for (const r of list.filter(named))
    for (const day of r.days as unknown[]) {
      const key = String(day);
      overrides[key] = [...(overrides[key] ?? []), rangeOf(r)];
    }
  return { defaults: list.filter((r) => !named(r)).map(rangeOf), overrides };
}

export function smartDraft(shelf: Doc, choices: EditorChoices): SmartDraft {
  const mode = String(shelf.mode ?? "");
  const hours = shelf.visibleHours;
  const hasHours = Array.isArray(hours) ? hours.length > 0 : !!hours;
  const { defaults, overrides } = splitHours(hours);
  return {
    title: String(shelf.title ?? ""),
    mode,
    compositeModes: Array.isArray(shelf.compositeModes) ? (shelf.compositeModes as string[]) : [],
    compositeCombine: shelf.compositeCombine === "intersection" ? "intersection" : "union",
    limit: (shelf.limit as number | undefined) ?? 20,
    unlimited: isUnlimited(shelf),
    sort: (shelf.sort as Sort | undefined) ?? choices.recipeSort(mode),
    sortReverse: (shelf.sortReverse as Reverse | undefined) ?? false,
    randomHoldHours: shownHold(shelf.randomHoldHours),
    manualBaseSort: (shelf.manualBaseSort as string | undefined) ?? "alphabetical",
    manualBaseSortReverse: (shelf.manualBaseSortReverse as boolean | undefined) ?? false,
    manualOrder: (shelf.manualOrder as number[] | undefined) ?? [],
    condition: hasConditions(shelf.condition) ? shelf.condition : undefined,
    refreshIntervalMinutes:
      (shelf.refreshIntervalMinutes as number | undefined) ?? DEFAULT_REFRESH_MINUTES,
    smartParams: {
      ...choices.recipeDefaults(mode),
      ...((shelf.smartParams as Record<string, number> | undefined) ?? {}),
    },
    visibility: shelf.visibility,
    autoPin: shelf.autoPin,
    autoCollapse: shelf.autoCollapse,
    autoCollapseWhenEmpty: shelf.autoCollapseWhenEmpty === true,
    matchNativeSize: flag(shelf.matchNativeSize),
    highlightFirst: flag(shelf.highlightFirst),
    highlightAll: flag(shelf.highlightAll),
    highlightRandom: flag(shelf.highlightRandom),
    enableLogo: shelf.enableLogo === true,
    enableIcon: shelf.enableIcon === true,
    enableDescription: shelf.enableDescription === true,
    descriptionScale: typeof shelf.descriptionScale === "number" ? shelf.descriptionScale : 100,
    descriptionBelowLogo: shelf.descriptionBelowLogo === true,
    logoPosition: pick(shelf.logoPosition, POSITIONS, "left"),
    descriptionPosition: pick(shelf.descriptionPosition, POSITIONS, "left"),
    logoSize: clamp(shelf.logoSize, 50, 200, 100),
    logoTopOffset: clamp(shelf.logoTopOffset, -50, 100, 20),
    iconVerticalAlign: pick(shelf.iconVerticalAlign, ALIGNS, "top"),
    shelfTitlePosition: pick(shelf.shelfTitlePosition, POSITIONS, "left"),
    gameNamePosition: pick(shelf.gameNamePosition, POSITIONS, "left"),
    playtimePosition: pick(shelf.playtimePosition, POSITIONS, "left"),
    descriptionHeight: clamp(shelf.descriptionHeight, 1, 3, 2),
    descriptionLogoGap: clamp(shelf.descriptionLogoGap, -40, 80, 10),
    fullPageShelf: shelf.fullPageShelf === true,
    highlightedAppIds: (shelf.highlightedAppIds as number[] | undefined) ?? [],
    hideStatusLine: flag(shelf.hideStatusLine),
    hideNewBadge: flag(shelf.hideNewBadge),
    hideDiscountBadge: flag(shelf.hideDiscountBadge),
    hideCompatIcons: flag(shelf.hideCompatIcons),
    hideNonSteamBadge: flag(shelf.hideNonSteamBadge),
    hideShelfTitle: flag(shelf.hideShelfTitle),
    hideGameNames: flag(shelf.hideGameNames),
    hideInstallIndicator: flag(shelf.hideInstallIndicator),
    hideSeeMore: flag(shelf.hideSeeMore),
    hideRefreshCard: flag(shelf.hideRefreshCard),
    heroEnabled: flag(shelf.heroEnabled),
    gameInfoAbove: flag(shelf.gameInfoAbove),
    friendsPlayingOverlay: flag(shelf.friendsPlayingOverlay),
    friendsPlayingOverlayRecent: flag(shelf.friendsPlayingOverlayRecent),
    dedupeByExactName: flag(shelf.dedupeByExactName),
    hiddenAppIds: (shelf.hiddenAppIds as number[] | undefined) ?? [],
    visibleHoursEnabled: hasHours || mode === "spare_time",
    defaultHours: defaults.length
      ? defaults
      : mode === "spare_time"
        ? SPARE_TIME_HOURS.map((r) => ({ ...r }))
        : [{ ...NEW_RANGE }],
    dayOverrides: overrides,
    visibleDaysOfWeek: Array.isArray(shelf.visibleDaysOfWeek)
      ? [...(shelf.visibleDaysOfWeek as number[])]
      : [...ALL_DAYS],
    allowDayOverrides: Array.isArray(hours) && (hours as Doc[]).some(named),
  };
}

/** The draft on another recipe: its parameters start over, and its sort when it was the old one's. */
export function withRecipe(draft: SmartDraft, mode: string, choices: EditorChoices): SmartDraft {
  if (mode === draft.mode) return draft;
  const sort =
    draft.sort === choices.recipeSort(draft.mode) ? choices.recipeSort(mode) : draft.sort;
  return { ...draft, mode, smartParams: { ...choices.recipeDefaults(mode) }, sort };
}

/** The recipe's parameters that differ from its defaults; the defaults may change later. */
export function changedParams(
  draft: SmartDraft,
  keys: readonly string[],
  choices: EditorChoices,
): Record<string, number> {
  const defaults = choices.recipeDefaults(draft.mode);
  const out: Record<string, number> = {};
  for (const key of keys) {
    const value = draft.smartParams[key] as number;
    if (value !== defaults[key]) out[key] = value;
  }
  return out;
}

/** The hours as a smart shelf stores them: the plain ranges, then one per overridden weekday. */
export function storedHours(draft: SmartDraft): Doc[] {
  return [
    ...draft.defaultHours.map((r) => ({ ...r })),
    ...Object.entries(draft.dayOverrides).flatMap(([day, ranges]) =>
      ranges.map((r) => ({ ...r, days: [Number(day)] })),
    ),
  ];
}

const sortedDays = (draft: SmartDraft) => [...draft.visibleDaysOfWeek].sort();
const hasRules = (value: unknown) =>
  !!value &&
  Array.isArray((value as { rules?: unknown }).rules) &&
  (value as { rules: unknown[] }).rules.length > 0;

export interface SmartSaveContext {
  readonly manual: boolean;
  readonly highlightPickerOpen: boolean;
  readonly hiddenPickerOpen: boolean;
  readonly paramKeys: readonly string[];
}

/** Every field a smart save writes over the stored smart shelf; unset ones drop from it. */
export function smartPatch(
  draft: SmartDraft,
  shelf: Doc,
  ctx: SmartSaveContext,
  choices: EditorChoices,
): Doc {
  const params = changedParams(draft, ctx.paramKeys, choices);
  const hours = storedHours(draft);
  const combined = draft.compositeModes.length > 0;
  return {
    title: draft.title.trim() || shelf.title,
    limit: draft.limit,
    unlimited: onOrUnset(draft.unlimited),
    sort: draft.sort || undefined,
    sortReverse: draft.sortReverse || undefined,
    randomHoldHours: savedHold(draft.sort, draft.randomHoldHours),
    condition: draft.condition,
    manualBaseSort:
      ctx.manual && draft.manualBaseSort !== "alphabetical" ? draft.manualBaseSort : undefined,
    manualBaseSortReverse: (ctx.manual && draft.manualBaseSortReverse) || undefined,
    manualOrder: ctx.manual && draft.manualOrder.length ? draft.manualOrder : undefined,
    matchNativeSize: draft.matchNativeSize,
    highlightFirst: draft.highlightFirst,
    highlightAll: draft.highlightAll,
    highlightRandom: draft.highlightRandom,
    enableLogo: draft.enableLogo,
    enableIcon: draft.enableIcon,
    enableDescription: draft.enableDescription,
    descriptionScale: draft.descriptionScale !== 100 ? draft.descriptionScale : undefined,
    descriptionBelowLogo: draft.descriptionBelowLogo,
    logoPosition: draft.logoPosition,
    descriptionPosition: draft.descriptionPosition,
    logoSize: draft.logoSize,
    logoTopOffset: draft.logoTopOffset,
    iconVerticalAlign: draft.iconVerticalAlign,
    shelfTitlePosition: draft.shelfTitlePosition,
    gameNamePosition: draft.gameNamePosition,
    playtimePosition: draft.playtimePosition,
    descriptionHeight: draft.descriptionHeight,
    descriptionLogoGap: draft.descriptionLogoGap,
    fullPageShelf: draft.fullPageShelf || undefined,
    hideStatusLine: draft.hideStatusLine,
    hideNewBadge: draft.hideNewBadge,
    hideDiscountBadge: draft.hideDiscountBadge,
    hideCompatIcons: draft.hideCompatIcons,
    hideNonSteamBadge: draft.hideNonSteamBadge,
    hideShelfTitle: draft.hideShelfTitle,
    hideGameNames: draft.hideGameNames,
    hideInstallIndicator: draft.hideInstallIndicator,
    hideSeeMore: draft.hideSeeMore,
    hideRefreshCard: draft.hideRefreshCard,
    heroEnabled: draft.heroEnabled || undefined,
    gameInfoAbove: draft.gameInfoAbove || undefined,
    friendsPlayingOverlay: draft.friendsPlayingOverlay || undefined,
    friendsPlayingOverlayRecent: draft.friendsPlayingOverlayRecent || undefined,
    dedupeByExactName: draft.dedupeByExactName || undefined,
    highlightedAppIds:
      ctx.highlightPickerOpen && draft.highlightedAppIds.length
        ? draft.highlightedAppIds
        : undefined,
    hiddenAppIds:
      ctx.hiddenPickerOpen && draft.hiddenAppIds.length ? draft.hiddenAppIds : undefined,
    refreshIntervalMinutes:
      draft.refreshIntervalMinutes > 0 && draft.refreshIntervalMinutes !== DEFAULT_REFRESH_MINUTES
        ? draft.refreshIntervalMinutes
        : undefined,
    mode: draft.mode,
    compositeModes: combined ? draft.compositeModes : undefined,
    compositeCombine: combined ? draft.compositeCombine : undefined,
    smartParams: Object.keys(params).length ? params : undefined,
    visibleHours: draft.visibleHoursEnabled && hours.length > 0 ? hours : undefined,
    // All seven days is no restriction; none is never shown.
    visibleDaysOfWeek: draft.visibleDaysOfWeek.length === 7 ? undefined : sortedDays(draft),
    visibility: hasRules(draft.visibility) ? draft.visibility : undefined,
    autoCollapseWhenEmpty: draft.autoCollapseWhenEmpty ? true : undefined,
    autoPin: hasRules(draft.autoPin) ? draft.autoPin : undefined,
    autoCollapse: hasRules(draft.autoCollapse) ? draft.autoCollapse : undefined,
  };
}

/** What "Save current" keeps of the draft as a saved smart filter. */
export function smartFilterPayload(
  draft: SmartDraft,
  keys: readonly string[],
  choices: EditorChoices,
): Doc {
  const params = changedParams(draft, keys, choices);
  const hours = storedHours(draft);
  return {
    mode: draft.mode,
    smartParams: Object.keys(params).length ? params : undefined,
    condition: draft.condition,
    sort: draft.sort || undefined,
    sortReverse: draft.sortReverse || undefined,
    limit: draft.limit,
    visibleHours: draft.visibleHoursEnabled && hours.length ? hours : undefined,
    visibleDaysOfWeek: draft.visibleDaysOfWeek.length === 7 ? undefined : sortedDays(draft),
  };
}

const first = <T>(value: T | readonly T[] | undefined, fallback: T): T =>
  ((Array.isArray(value) ? value[0] : value) ?? fallback) as T;

/** The draft with a saved smart filter's recipe, tree, sort, limit and hours. */
export function withSmartFilter(
  draft: SmartDraft,
  filter: Doc,
  choices: EditorChoices,
): SmartDraft {
  const hours = Array.isArray(filter.visibleHours) ? filter.visibleHours : [];
  const { defaults, overrides } = splitHours(hours);
  const mode = (filter.mode as string) || draft.mode;
  const overridden = Object.keys(overrides).length > 0;
  return {
    ...draft,
    mode,
    smartParams: {
      ...choices.recipeDefaults(mode),
      ...((filter.smartParams as Record<string, number> | undefined) ?? {}),
    },
    condition: hasConditions(filter.condition) ? filter.condition : undefined,
    sort: first(filter.sort as Sort | undefined, draft.sort as string),
    sortReverse: first(filter.sortReverse as Reverse | undefined, false),
    limit: (filter.limit as number | undefined) ?? draft.limit,
    visibleHoursEnabled: hours.length > 0,
    defaultHours: defaults.length ? defaults : draft.defaultHours,
    dayOverrides: overridden ? overrides : draft.dayOverrides,
    allowDayOverrides: overridden,
    visibleDaysOfWeek: (filter.visibleDaysOfWeek as number[] | undefined) ?? [...ALL_DAYS],
  };
}
