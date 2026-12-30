// A shelf as the editor holds it while open: read from the stored shelf, changed one field at a
// time, and written back by `shelf-save`. Trees are conditions as the document stores them.
import type { Condition } from "../conditions";
import { isUnlimited } from "../settings/shelves";
import { DEFAULT_HOLD_HOURS, holdOf } from "../shelves/draws";
import { BUILT_IN_LISTS, type EditorChoices, type SourceType } from "./choices";
import { asList } from "./conditions";

type Doc = Record<string, unknown>;
type Position = "left" | "center" | "right";

export type Sort = string | string[];
export type Reverse = boolean | boolean[];

/** A flag as a save writes it: only while on. */
export const onOrUnset = (on: boolean) => on || undefined;

/** A source's own pick inside a composite. */
export interface SourceOrder {
  readonly sort?: Sort;
  readonly sortReverse?: Reverse;
  readonly limit?: number;
  readonly manualOrder?: readonly number[];
}

export interface DecorationDraft {
  readonly position: number;
  readonly image?: string;
  readonly text?: string;
  readonly link?: { readonly type: "app" | "url"; readonly value: string };
  readonly size: "normal" | "featured";
  readonly alpha?: number;
  readonly placeholder?: boolean;
  readonly heroImage?: string;
  readonly shadowMode?: "never" | "onFocus" | "always";
}

export interface ShelfDraft {
  readonly title: string;
  readonly sourceType: SourceType;
  readonly collectionId: string;
  readonly tab: string;
  readonly externalSourceId: string;
  /** The values set for the parameters of a plugin's source, as stored. */
  readonly externalParams?: Doc;
  readonly builtinSourceId: string;
  readonly smartMode: string;
  /** A filter source's sort, and the fields it keeps beside its condition. */
  readonly filter: { readonly sort?: Sort; readonly sortReverse?: Reverse };
  readonly condition?: Condition;
  readonly sort: Sort;
  readonly sortReverse: Reverse;
  readonly primaryOrder?: SourceOrder;
  readonly manualBaseSort: Sort;
  readonly manualBaseSortReverse: Reverse;
  /** How long a random order's draw holds, in hours; 0 is each start. */
  readonly randomHoldHours: number;
  readonly limit: number;
  /** Whether the shelf shows every game, the limit kept beside it. */
  readonly unlimited: boolean;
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
  readonly discountBadgeMode: string;
  readonly discountBadgeFocusMode: string | null;
  readonly shelfTitlePosition: Position;
  readonly gameNamePosition: Position;
  readonly playtimePosition: Position;
  readonly descriptionHeight: number;
  readonly descriptionLogoGap: number;
  readonly fullPageShelf: boolean;
  readonly highlightedAppIds: readonly number[];
  readonly manualOrder: readonly number[];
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
  readonly autoPin?: unknown;
  readonly autoCollapse?: unknown;
  readonly autoCollapseWhenEmpty: boolean;
  readonly childFilter?: Condition;
  /** The filter on a composite's joined result. */
  readonly postFilter?: Condition;
  /** Kept as saved: earlier composites shared one filter among their online sources. */
  readonly sharedChildFilter?: Condition;
  readonly excludeOwned: boolean;
  readonly excludeOwnedNonSteam: boolean;
  readonly hideOwnedNonSteamCloud: boolean;
  readonly compositeCombine: "union" | "intersection";
  readonly additionalSources: readonly Doc[];
  readonly syntheticCards: readonly DecorationDraft[];
}

/** Whether a tree holds a condition to test. */
export function hasConditions(tree: unknown): tree is Condition {
  if (!tree || typeof tree !== "object") return false;
  const conditions = (tree as { conditions?: unknown }).conditions;
  return !Array.isArray(conditions) || conditions.length > 0;
}

export function primarySortKey(sort: unknown): string | undefined {
  if (Array.isArray(sort)) return typeof sort[0] === "string" ? sort[0] : undefined;
  return typeof sort === "string" ? sort : undefined;
}

/** The times a random order's draw can hold, in hours; 0 is each start. */
export const RANDOM_HOLDS = [0, 1, 6, 12, 24, 72, 168] as const;

/** A stored hold as one of the offered times: the next one up, 24 hours when unset. */
export function shownHold(value: unknown): number {
  const hours = holdOf(value);
  return RANDOM_HOLDS.find((h) => h >= hours) ?? RANDOM_HOLDS[RANDOM_HOLDS.length - 1];
}

/** The hold a save writes: only under a random order, and never the default. */
export function savedHold(sort: unknown, hours: number): number | undefined {
  return primarySortKey(sort) === "random" && hours !== DEFAULT_HOLD_HOURS ? hours : undefined;
}

export function isManualDraft(draft: Pick<ShelfDraft, "sort" | "filter">): boolean {
  return primarySortKey(draft.sort) === "manual" || primarySortKey(draft.filter?.sort) === "manual";
}

/** The sort the Source tab shows: a filter source's own, else the shelf's. */
export const shownSort = (draft: ShelfDraft): Sort =>
  draft.sourceType === "filter" ? (draft.filter.sort ?? "alphabetical") : draft.sort;

const POSITIONS = ["left", "center", "right"] as const;
const ALIGNS = ["top", "center", "bottom"] as const;
const DISCOUNT_MODES = ["percent", "price", "both", "percent_price"] as const;
const SHADOWS = new Set(["always", "onFocus", "never"]);

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" ? Math.max(min, Math.min(max, value)) : fallback;
const tree = (value: unknown): Condition | undefined => (hasConditions(value) ? value : undefined);

export interface DraftContext {
  readonly mode: "create" | "edit";
  readonly collections: readonly { readonly id: string }[];
  readonly tabs: readonly { readonly id: string }[];
  readonly externalSources: readonly { readonly id: string }[];
}

function decorationOf(raw: unknown): DecorationDraft {
  const c = (raw ?? {}) as Doc;
  return {
    position: Number(c.position ?? 0),
    image: c.image as string | undefined,
    text: c.text as string | undefined,
    link: c.link as DecorationDraft["link"],
    size: c.size === "featured" ? "featured" : "normal",
    alpha: typeof c.alpha === "number" ? c.alpha : undefined,
    placeholder: c.placeholder === true,
    heroImage: typeof c.heroImage === "string" ? c.heroImage : undefined,
    shadowMode: SHADOWS.has(c.shadowMode as string)
      ? (c.shadowMode as DecorationDraft["shadowMode"])
      : undefined,
  };
}

const HIDE_FLAGS = [
  "hideStatusLine",
  "hideNewBadge",
  "hideDiscountBadge",
  "hideCompatIcons",
  "hideNonSteamBadge",
  "hideShelfTitle",
  "hideGameNames",
  "hideInstallIndicator",
  "hideSeeMore",
  "hideRefreshCard",
] as const;

// The sort the editor shows for a filter as first source, as the Home orders the shelf: by hand
// where the shelf says so, a composite by the shelf's sort, and a filter alone by its own, else by
// the shelf's.
function filterOrder(shelf: Doc, own: Doc, composite: boolean): ShelfDraft["filter"] {
  const sort = shelf.sort as Sort | undefined;
  if (sort === undefined) return own;
  if (primarySortKey(sort) === "manual") return { ...own, sort: "manual" };
  if (composite) return { ...own, sort };
  return own.sort === undefined ? { sort, sortReverse: shelf.sortReverse as Reverse } : own;
}

// Where the editor has the shelf's sort: a filter as first source has the one by hand in its own.
function sortsRead(shelf: Doc, first: Doc, own: Doc, composite: boolean) {
  if (first.type !== "filter") return { filter: own, sort: shelf.sort as Sort | undefined };
  const byHand = primarySortKey(shelf.sort) === "manual";
  const sort = byHand ? undefined : (shelf.sort as Sort | undefined);
  return { filter: filterOrder(shelf, own, composite), sort };
}

/** The editor's draft of a stored shelf, or of a new one in create mode. */
export function shelfDraft(shelf: Doc, ctx: DraftContext): ShelfDraft {
  const source = (shelf.source ?? {}) as Doc;
  const composite = source.type === "composite";
  const children = composite && Array.isArray(source.sources) ? (source.sources as Doc[]) : [];
  const first: Doc = composite ? (children[0] ?? { type: "tab", tab: "all" }) : source;
  const filter = first.type === "filter" ? ((first.filter ?? {}) as Doc) : {};
  const { condition, ...filterRest } = filter;
  const sorts = sortsRead(shelf, first, filterRest, composite);
  // Built-in lists and recipes have an order of their own, which a new pick keeps.
  const ownOrder = source.type === "builtin" || source.type === "smart";
  const childFilter = takesChildFilter(source.type)
    ? tree(source.childFilter)
    : composite
      ? tree(first.childFilter)
      : undefined;
  const primaryOrder =
    composite && (first.sort !== undefined || first.sortReverse !== undefined || first.limit)
      ? {
          sort: first.sort as Sort | undefined,
          sortReverse: first.sortReverse as Reverse | undefined,
          limit: (first.limit as number) || undefined,
          manualOrder: first.manualOrder as number[] | undefined,
        }
      : undefined;
  const hidden = Object.fromEntries(HIDE_FLAGS.map((k) => [k, shelf[k] === true])) as Record<
    (typeof HIDE_FLAGS)[number],
    boolean
  >;
  return {
    title: String(shelf.title ?? ""),
    sourceType: (first.type ?? "tab") as SourceType,
    collectionId:
      first.type === "collection"
        ? String(first.collectionId)
        : String(ctx.collections[0]?.id ?? ""),
    // A new shelf keeps its template's tab; a blank one starts with the tab still to pick.
    tab:
      first.type === "tab"
        ? String(first.tab ?? "")
        : ctx.mode === "create"
          ? ""
          : String(ctx.tabs[0]?.id ?? "all"),
    externalSourceId:
      first.type === "external" ? String(first.sourceId) : (ctx.externalSources[0]?.id ?? ""),
    externalParams: first.params as Doc | undefined,
    builtinSourceId:
      first.type === "builtin"
        ? String(first.sourceId ?? BUILT_IN_LISTS[0]?.id)
        : String(BUILT_IN_LISTS[0]?.id ?? ""),
    smartMode: first.type === "smart" ? String(first.mode ?? "") : "",
    filter: { sort: "alphabetical", ...sorts.filter },
    condition: tree(condition),
    sort: sorts.sort ?? (ownOrder ? "source_order" : "alphabetical"),
    sortReverse: (shelf.sortReverse as Reverse | undefined) ?? false,
    primaryOrder,
    manualBaseSort: (shelf.manualBaseSort as Sort | undefined) ?? "alphabetical",
    manualBaseSortReverse: (shelf.manualBaseSortReverse as Reverse | undefined) ?? false,
    randomHoldHours: shownHold(shelf.randomHoldHours),
    limit: shelf.limit as number,
    unlimited: isUnlimited(shelf),
    matchNativeSize: shelf.matchNativeSize === true,
    highlightFirst: shelf.highlightFirst === true,
    highlightAll: shelf.highlightAll === true,
    highlightRandom: shelf.highlightRandom === true,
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
    discountBadgeMode: pick(shelf.discountBadgeMode, DISCOUNT_MODES, "percent"),
    discountBadgeFocusMode: (DISCOUNT_MODES as readonly unknown[]).includes(
      shelf.discountBadgeFocusMode,
    )
      ? (shelf.discountBadgeFocusMode as string)
      : null,
    shelfTitlePosition: pick(shelf.shelfTitlePosition, POSITIONS, "left"),
    gameNamePosition: pick(shelf.gameNamePosition, POSITIONS, "left"),
    playtimePosition: pick(shelf.playtimePosition, POSITIONS, "left"),
    descriptionHeight: clamp(shelf.descriptionHeight, 1, 3, 2),
    descriptionLogoGap: clamp(shelf.descriptionLogoGap, -40, 80, 10),
    fullPageShelf: shelf.fullPageShelf === true,
    highlightedAppIds: (shelf.highlightedAppIds as number[] | undefined) ?? [],
    manualOrder: (shelf.manualOrder as number[] | undefined) ?? [],
    ...hidden,
    heroEnabled: shelf.heroEnabled === true,
    gameInfoAbove: shelf.gameInfoAbove === true,
    friendsPlayingOverlay: shelf.friendsPlayingOverlay === true,
    friendsPlayingOverlayRecent: shelf.friendsPlayingOverlayRecent === true,
    dedupeByExactName: shelf.dedupeByExactName === true,
    hiddenAppIds: (shelf.hiddenAppIds as number[] | undefined) ?? [],
    autoPin: shelf.autoPin,
    autoCollapse: shelf.autoCollapse,
    autoCollapseWhenEmpty: shelf.autoCollapseWhenEmpty === true,
    excludeOwned: first.excludeOwned === true,
    excludeOwnedNonSteam: first.excludeOwnedNonSteam === true,
    hideOwnedNonSteamCloud: first.hideOwnedNonSteamCloud === true,
    childFilter,
    postFilter: composite ? tree(source.postFilter) : undefined,
    sharedChildFilter: composite ? tree(source.childFilter) : undefined,
    compositeCombine: composite && source.combine === "intersection" ? "intersection" : "union",
    additionalSources: children.slice(1),
    syntheticCards: Array.isArray(shelf.syntheticCards)
      ? shelf.syntheticCards.map(decorationOf)
      : [],
  };
}

export interface TypeChoices {
  /** Each with the name the title takes from it. */
  readonly collections: readonly { readonly id: string; readonly title: string }[];
  readonly tabs: readonly { readonly id: string; readonly title: string }[];
  readonly externals: readonly { readonly id: string; readonly title: string }[];
  readonly recipes: readonly string[];
  /** "New shelf" in the user's language. */
  readonly newShelf: string;
}

/** The draft on another source type, started at the type's first choice. */
export function withSourceType(draft: ShelfDraft, type: SourceType, c: TypeChoices): ShelfDraft {
  const filter = { sort: "alphabetical", ...draft.filter };
  switch (type) {
    case "collection":
      return {
        ...draft,
        sourceType: type,
        title: c.collections[0]?.title ?? c.newShelf,
        collectionId: c.collections[0]?.id ?? "",
        filter,
      };
    case "tab":
      return {
        ...draft,
        sourceType: type,
        title: c.tabs[0]?.title ?? c.newShelf,
        tab: c.tabs[0]?.id ?? "all",
      };
    case "external":
      return {
        ...draft,
        sourceType: type,
        title: c.externals[0]?.title ?? c.newShelf,
        externalSourceId: c.externals[0]?.id ?? "",
        externalParams: undefined,
      };
    case "wishlist":
      return { ...draft, sourceType: type, childFilter: undefined };
    case "store":
      return { ...draft, sourceType: type };
    case "builtin":
      return {
        ...draft,
        sourceType: type,
        builtinSourceId: draft.builtinSourceId || (BUILT_IN_LISTS[0]?.id ?? ""),
      };
    case "smart": {
      const smartMode = draft.smartMode || (c.recipes[0] ?? "");
      // A recipe starts in its own order; games placed by hand stay placed.
      if (draft.sourceType === "smart" || primarySortKey(draft.sort) === "manual")
        return { ...draft, sourceType: type, smartMode };
      return { ...draft, sourceType: type, smartMode, sort: "source_order", sortReverse: false };
    }
    default:
      return { ...draft, sourceType: type, filter };
  }
}

// The shared filter only ever narrowed wishlist and store sources, joined to their own filter as
// the resolver joins them.
function keptChildFilter(draft: ShelfDraft): Condition | undefined {
  const own = draft.childFilter;
  const shared = draft.sharedChildFilter;
  if (!shared || (draft.sourceType !== "wishlist" && draft.sourceType !== "store")) return own;
  const itemsOf = (c: Condition | undefined): Condition[] => [...asList(c).conditions];
  const any = own && "match" in own && own.match === "any" && itemsOf(own).length > 0;
  return { match: any ? "any" : "all", conditions: [...itemsOf(own), ...itemsOf(shared)] };
}

/** The draft without its extra source at `index`; with one source left nothing is combined. */
export function withoutSource(draft: ShelfDraft, index: number): ShelfDraft {
  const additionalSources = draft.additionalSources.filter((_, i) => i !== index);
  if (additionalSources.length > 0) return { ...draft, additionalSources };
  return {
    ...draft,
    additionalSources,
    postFilter: undefined,
    childFilter: keptChildFilter(draft),
    sharedChildFilter: undefined,
  };
}

/** Removing this source drops the filter on the joined result, which the user is asked about. */
export const removalAsks = (draft: ShelfDraft) =>
  draft.additionalSources.length === 1 && draft.postFilter !== undefined;

export type ChildType = SourceType;

const CHILD_TYPES: ReadonlySet<string> = new Set([
  "collection",
  "wishlist",
  "store",
  "filter",
  "external",
  "builtin",
  "smart",
]);
const VALUE_KEY: Partial<Record<ChildType, string>> = {
  collection: "collectionId",
  tab: "tab",
  external: "sourceId",
  builtin: "sourceId",
  smart: "mode",
};

export const childType = (raw: unknown): ChildType =>
  typeof raw === "string" && CHILD_TYPES.has(raw) ? (raw as ChildType) : "tab";

export const childNeedsValue = (type: ChildType) => VALUE_KEY[type] !== undefined;

export function childValue(child: Doc, type: ChildType): string {
  const key = VALUE_KEY[type];
  return key ? String(child?.[key] ?? (type === "tab" ? "all" : "")) : "";
}

/** The extra source on another value; the values set for a plugin's source stay behind with it. */
export function withChildValue(child: Doc, type: ChildType, value: string): Doc {
  const key = VALUE_KEY[type];
  if (!key || child[key] === value) return child;
  const { params: _, ...rest } = child;
  return { ...rest, [key]: value };
}

/** The draft on another plugin's source, its parameters at their defaults. */
export const withExternal = (draft: ShelfDraft, id: string): ShelfDraft =>
  id === draft.externalSourceId
    ? draft
    : { ...draft, externalSourceId: id, externalParams: undefined };

interface Usage {
  readonly filters: number;
  readonly stores: number;
  readonly wishlists: number;
  readonly used: Readonly<
    Record<"tab" | "collection" | "external" | "builtin" | "smart", Set<string>>
  >;
}

// What the draft's sources use, leaving out the extra source at `except`.
function usage(draft: ShelfDraft, except?: number): Usage {
  const others = draft.additionalSources.filter((_, i) => i !== except);
  const count = (type: string) =>
    (draft.sourceType === type ? 1 : 0) + others.filter((s) => s?.type === type).length;
  const values = (type: string, key: string, first: string) => {
    const used = new Set(others.filter((s) => s?.type === type).map((s) => String(s[key])));
    if (draft.sourceType === type && first) used.add(first);
    return used;
  };
  return {
    filters: count("filter"),
    stores: count("store"),
    wishlists: count("wishlist"),
    used: {
      tab: values("tab", "tab", draft.tab),
      collection: values("collection", "collectionId", draft.collectionId),
      external: values("external", "sourceId", String(draft.externalSourceId ?? "")),
      builtin: values("builtin", "sourceId", String(draft.builtinSourceId ?? "")),
      smart: values("smart", "mode", String(draft.smartMode ?? "")),
    },
  };
}

export interface SourceOptions {
  readonly collections: readonly string[];
  readonly tabs: readonly string[];
  readonly externals: readonly string[];
  readonly recipes: readonly string[];
  readonly online: boolean;
}

/** The types an extra source at `row` (-1 for a new one) can take. */
export function childTypes(draft: ShelfDraft, o: SourceOptions, row: number): ChildType[] {
  const u = usage(draft, row);
  const out: ChildType[] = [];
  if (o.collections.length === 0 || u.used.collection.size < o.collections.length)
    out.push("collection");
  if (o.tabs.length === 0 || u.used.tab.size < o.tabs.length) out.push("tab");
  if (o.online) {
    if (u.wishlists < 1) out.push("wishlist");
    if (u.stores < 1) out.push("store");
  }
  if (o.externals.length > 0 && u.used.external.size < o.externals.length) out.push("external");
  if (u.used.builtin.size < BUILT_IN_LISTS.length) out.push("builtin");
  if (u.used.smart.size < o.recipes.length) out.push("smart");
  out.push("filter");
  return out;
}

/** The values of `type` the extra source at `row` can take, the ones in use left out. */
export function childValues(
  draft: ShelfDraft,
  o: SourceOptions,
  type: ChildType,
  row: number,
): string[] {
  const u = usage(draft, row);
  switch (type) {
    case "collection":
      return o.collections.filter((id) => !u.used.collection.has(id));
    case "tab":
      return o.tabs.filter((id) => !u.used.tab.has(id));
    case "external":
      return o.externals.filter((id) => !u.used.external.has(id));
    case "builtin":
      return BUILT_IN_LISTS.map((l) => l.id).filter((id) => !u.used.builtin.has(id));
    case "smart":
      return o.recipes.filter((id) => !u.used.smart.has(id));
    default:
      return [];
  }
}

/** The extra source a new row starts as, on the first type and value left. */
export function childOf(draft: ShelfDraft, o: SourceOptions, type: ChildType, row = -1): Doc {
  const first = childValues(draft, o, type, row)[0];
  switch (type) {
    case "collection":
      return { type, collectionId: first ?? "" };
    case "tab":
      return { type, tab: first ?? "all" };
    case "external":
      return { type, sourceId: first ?? "" };
    case "builtin":
      return { type, sourceId: first ?? "" };
    case "smart":
      return { type, mode: first ?? "recently_played" };
    case "filter":
      return { type, filter: { sort: "alphabetical" } };
    default:
      return { type };
  }
}

export function nextChild(draft: ShelfDraft, o: SourceOptions): Doc | undefined {
  const [type] = childTypes(draft, o, -1);
  return type ? childOf(draft, o, type) : undefined;
}

export interface FilterTabPlan {
  readonly showTab: boolean;
  readonly firstOnline: boolean;
  readonly firstLocal: boolean;
  readonly allowOnline: boolean;
  readonly label: "edit_tab_online_filters" | "edit_tab_additional_filters" | "edit_tab_filters";
  /** The extra sources that are online. */
  readonly onlineRows: readonly number[];
  readonly showJoined: boolean;
  /** The joined-result area sits in the Filters tab of a filter source. */
  readonly joinedInFilters: boolean;
}

const isOnlineType = (type: unknown) => type === "wishlist" || type === "store";

// Every source takes a child filter, whatever gives its games: a collection, a tab, a built-in
// list, a plugin's source, a recipe and the online ones. A filter source is a condition already.
const CHILD_FILTERED: ReadonlySet<unknown> = new Set([
  "collection",
  "tab",
  "builtin",
  "external",
  "smart",
  "wishlist",
  "store",
]);

/** Whether a source of this type takes a child filter of its own. */
export const takesChildFilter = (type: unknown) => CHILD_FILTERED.has(type);

export const onlineRows = (draft: ShelfDraft): number[] =>
  draft.additionalSources.flatMap((s, i) => (isOnlineType(s?.type) ? [i] : []));

/** Where the child filters and the filter on the joined result go. */
export function filterTabPlan(draft: ShelfDraft): FilterTabPlan {
  const firstOnline = isOnlineType(draft.sourceType);
  const firstLocal = takesChildFilter(draft.sourceType) && !firstOnline;
  const rows = onlineRows(draft);
  const several = draft.additionalSources.length > 0;
  const allowOnline = firstOnline || (several && rows.length > 0);
  // A local shelf with a filter source already has a Filters tab, so the joined area goes there.
  const joinedInFilters =
    !allowOnline &&
    several &&
    (draft.sourceType === "filter" || draft.additionalSources.some((s) => s?.type === "filter"));
  const showJoined = several && !joinedInFilters;
  return {
    showTab: firstLocal || firstOnline || showJoined,
    firstOnline,
    firstLocal,
    allowOnline,
    label: allowOnline
      ? "edit_tab_online_filters"
      : showJoined
        ? "edit_tab_filters"
        : "edit_tab_additional_filters",
    onlineRows: rows,
    showJoined,
    joinedInFilters,
  };
}

/** The source on a row of the editor (-1 the first), while it is sorted by hand. */
export function orderingChild(previewSource: unknown, row: number | null): Doc | undefined {
  const source = previewSource as Doc | undefined;
  if (row === null || source?.type !== "composite") return undefined;
  const child = (source.sources as Doc[] | undefined)?.[row + 1];
  return primarySortKey(child?.sort) === "manual" ? child : undefined;
}

/** Only the run that differs from the base order is kept; the games after it follow it anyway. */
export function placedPrefix(next: readonly number[], base: readonly number[]): number[] {
  let last = -1;
  for (let i = 0; i < next.length; i++) if (next[i] !== base[i]) last = i;
  return next.slice(0, last + 1);
}

/** The source types offered: a shelf saved on a plugin's source keeps that type on offer. */
export function sourceTypes(hasExternal: boolean, online: boolean, current?: SourceType) {
  return [
    "collection",
    "tab",
    "filter",
    ...(hasExternal || current === "external" ? ["external"] : []),
    "builtin",
    "smart",
    ...(online ? ["wishlist", "store"] : []),
  ] as SourceType[];
}

export const recipesOf = (choices: EditorChoices) => choices.recipes().map((r) => r.id);
