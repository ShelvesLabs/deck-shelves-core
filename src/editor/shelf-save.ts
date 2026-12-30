// What a shelf editor's save writes: the shelf's fields with the defaults left out, and its
// source, alone or as a composite of every source the editor holds.
import type { Condition } from "../conditions";
import { type ParametersOf, withChangedParams, withParams } from "./source-params";
import {
  type DecorationDraft,
  hasConditions,
  isManualDraft,
  onOrUnset,
  primarySortKey,
  type Reverse,
  savedHold,
  type ShelfDraft,
  shownSort,
  type Sort,
  type SourceOrder,
} from "./shelf-draft";

type Doc = Record<string, unknown>;

const EMPTY_TEXT = ["text", "image", "heroImage"] as const;

function urlLink(link: Doc): Doc | undefined {
  const raw = String(link.value ?? "").trim();
  const url = /^https?:\/\//i.test(raw) ? raw : raw ? `https://${raw}` : "";
  try {
    if (!url) return undefined;
    new URL(url);
    return link;
  } catch {
    return undefined;
  }
}

/** A decoration card as saved: empty texts gone, the link only with something to show. */
export function cleanDecoration(card: DecorationDraft | Doc): Doc {
  const out: Doc = { ...card };
  for (const key of EMPTY_TEXT) if (out[key] === "") out[key] = undefined;
  if (out.text !== undefined && out.image !== undefined) out.text = undefined;
  if (out.link) {
    if (out.text === undefined && out.image === undefined) out.link = undefined;
    else if ((out.link as Doc).type === "url") out.link = urlLink(out.link as Doc);
  }
  if ((!out.link && out.shadowMode) || out.shadowMode === "never") delete out.shadowMode;
  return out;
}

/** The base order a manual sort keeps, left out at its alphabetical default. */
export function baseOrderFields(draft: ShelfDraft, manual: boolean) {
  if (!manual) return { baseSort: undefined, baseReverse: undefined };
  const sort = draft.manualBaseSort;
  const baseSort = Array.isArray(sort)
    ? sort.length > 0
      ? sort
      : undefined
    : sort !== "alphabetical"
      ? sort
      : undefined;
  const reverse = draft.manualBaseSortReverse;
  const baseReverse = Array.isArray(reverse)
    ? reverse.some((b) => b)
      ? reverse
      : undefined
    : reverse
      ? true
      : undefined;
  return { baseSort, baseReverse };
}

// Keys after manual mean nothing and would show again when the editor reopens.
const plainManual = (sort: Sort | undefined): Sort | undefined =>
  Array.isArray(sort) && sort[0] === "manual" ? "manual" : sort;

const withTree = (source: Doc, key: string, tree: Condition | undefined): Doc =>
  tree ? { ...source, [key]: tree } : source;

function filterSource(draft: ShelfDraft): Doc {
  const { sortReverse } = draft.filter;
  const reverse =
    sortReverse !== undefined &&
    sortReverse !== false &&
    !(Array.isArray(sortReverse) && sortReverse.every((b) => !b));
  return {
    type: "filter",
    filter: {
      sort: plainManual(draft.filter.sort) ?? "alphabetical",
      ...(hasConditions(draft.condition) ? { condition: draft.condition } : {}),
      ...(reverse ? { sortReverse } : {}),
    },
  };
}

function onlineSource(type: "wishlist" | "store", draft: ShelfDraft, childFilter?: Condition) {
  return {
    ...withTree({ type }, "childFilter", childFilter),
    ...(draft.excludeOwned ? { excludeOwned: true } : {}),
    ...(draft.excludeOwned && draft.excludeOwnedNonSteam ? { excludeOwnedNonSteam: true } : {}),
    ...(draft.excludeOwned && draft.excludeOwnedNonSteam && draft.hideOwnedNonSteamCloud
      ? { hideOwnedNonSteamCloud: true }
      : {}),
  };
}

/** The first source as the draft holds it, with its child filter. */
export function firstSource(draft: ShelfDraft): Doc {
  const childFilter = hasConditions(draft.childFilter) ? draft.childFilter : undefined;
  switch (draft.sourceType) {
    case "collection":
      return withTree(
        { type: "collection", collectionId: draft.collectionId },
        "childFilter",
        childFilter,
      );
    case "tab":
      return withTree({ type: "tab", tab: draft.tab }, "childFilter", childFilter);
    case "external":
      return withTree(
        withParams({ type: "external", sourceId: draft.externalSourceId }, draft.externalParams),
        "childFilter",
        childFilter,
      );
    case "builtin":
      return withTree(
        { type: "builtin", sourceId: draft.builtinSourceId },
        "childFilter",
        childFilter,
      );
    case "smart":
      return withTree({ type: "smart", mode: draft.smartMode }, "childFilter", childFilter);
    case "wishlist":
    case "store":
      return onlineSource(draft.sourceType, draft, childFilter);
    default:
      return filterSource(draft);
  }
}

/** A source with its own pick in a composite, the empty fields left out. */
export function withSourceOrder(source: Doc, order: SourceOrder | undefined): Doc {
  const { sort: _s, sortReverse: _r, limit: _l, manualOrder: _m, ...rest } = source ?? {};
  return {
    ...rest,
    ...(order?.sort !== undefined ? { sort: order.sort } : {}),
    ...(order?.sortReverse ? { sortReverse: order.sortReverse } : {}),
    ...(order?.limit ? { limit: order.limit } : {}),
    ...(order?.manualOrder?.length ? { manualOrder: order.manualOrder } : {}),
  };
}

/** One field at a time: a sort and its direction sent back to back must not undo each other. */
export function patchSourceOrder(source: Doc, patch: SourceOrder): Doc {
  return withSourceOrder(source, {
    sort: source?.sort as Sort | undefined,
    sortReverse: source?.sortReverse as Reverse | undefined,
    limit: source?.limit as number | undefined,
    manualOrder: source?.manualOrder as number[] | undefined,
    ...patch,
  });
}

export function dropEmptyChildFilter(source: Doc): Doc {
  if (!source?.childFilter || hasConditions(source.childFilter)) return source;
  const { childFilter: _drop, ...rest } = source;
  return rest;
}

// The placed games stay in the editor while the sort changes, and are saved only under manual.
function dropUnusedPlaced(source: Doc): Doc {
  if (!source?.manualOrder || primarySortKey(source.sort) === "manual") return source;
  const { manualOrder: _drop, ...rest } = source;
  return rest;
}

/** The source a save writes: the first one, or a composite of all of them. */
export function savedSource(draft: ShelfDraft, first: Doc = firstSource(draft)): Doc {
  if (draft.additionalSources.length === 0) return first;
  const sources = [withSourceOrder(first, draft.primaryOrder), ...draft.additionalSources]
    .map(dropEmptyChildFilter)
    .map(dropUnusedPlaced);
  return {
    type: "composite",
    combine: draft.compositeCombine,
    sources,
    ...(hasConditions(draft.sharedChildFilter) ? { childFilter: draft.sharedChildFilter } : {}),
    ...(hasConditions(draft.postFilter) ? { postFilter: draft.postFilter } : {}),
  };
}

/** The shelf's own sort: a lone filter source keeps its own, and the default stays out. */
export function shelfSort(draft: ShelfDraft): Sort | undefined {
  // In a composite the filter's sort moves to the shelf, or the order is lost.
  if (draft.sourceType === "filter" && draft.additionalSources.length === 0) return undefined;
  const sort = draft.sourceType === "filter" ? draft.filter.sort : draft.sort;
  const ownOrder =
    draft.sourceType === "builtin" ||
    draft.sourceType === "smart" ||
    draft.additionalSources.length > 0;
  const chosen = Array.isArray(sort)
    ? sort.length > 0
    : sort != null && (sort !== "alphabetical" || ownOrder);
  return chosen ? plainManual(sort) : undefined;
}

/** The percentage is the default and stays out; an unset selected-card mode follows the normal one. */
export const discountFields = (
  draft: Pick<ShelfDraft, "discountBadgeMode" | "discountBadgeFocusMode">,
) => ({
  discountBadgeMode: draft.discountBadgeMode !== "percent" ? draft.discountBadgeMode : undefined,
  discountBadgeFocusMode: draft.discountBadgeFocusMode ?? undefined,
});

const kept = <T>(on: boolean, list: readonly T[]) => (on && list.length ? list : undefined);
const hasRules = (value: unknown) =>
  !!value &&
  Array.isArray((value as { rules?: unknown }).rules) &&
  (value as { rules: unknown[] }).rules.length > 0;

export interface SaveContext {
  readonly highlightPickerOpen: boolean;
  readonly hiddenPickerOpen: boolean;
  /** "New shelf" in the user's language, for an empty title. */
  readonly newShelf: string;
  /** The parameters a plugin's source declares; none while its plugin is away. */
  readonly parametersOf?: ParametersOf;
}

/** Every field a save writes over the stored shelf; unset ones drop from it. */
export function shelfPatch(draft: ShelfDraft, ctx: SaveContext): Doc {
  const manual = isManualDraft(draft);
  const { baseSort, baseReverse } = baseOrderFields(draft, manual);
  const cards = draft.syntheticCards.map(cleanDecoration);
  return {
    title: draft.title.trim() || ctx.newShelf,
    limit: draft.limit,
    unlimited: onOrUnset(draft.unlimited),
    matchNativeSize: draft.matchNativeSize,
    highlightFirst: draft.highlightFirst,
    highlightAll: draft.highlightAll,
    highlightRandom: draft.highlightRandom,
    enableLogo: draft.enableLogo,
    enableIcon: draft.enableIcon,
    enableDescription: draft.enableDescription,
    descriptionBelowLogo: draft.descriptionBelowLogo,
    logoPosition: draft.logoPosition,
    descriptionPosition: draft.descriptionPosition,
    logoSize: draft.logoSize,
    logoTopOffset: draft.logoTopOffset,
    iconVerticalAlign: draft.iconVerticalAlign,
    ...discountFields(draft),
    shelfTitlePosition: draft.shelfTitlePosition,
    gameNamePosition: draft.gameNamePosition,
    playtimePosition: draft.playtimePosition,
    descriptionHeight: draft.descriptionHeight,
    descriptionLogoGap: draft.descriptionLogoGap,
    descriptionScale: draft.descriptionScale !== 100 ? draft.descriptionScale : undefined,
    fullPageShelf: draft.fullPageShelf || undefined,
    highlightedAppIds: kept(ctx.highlightPickerOpen, draft.highlightedAppIds),
    manualOrder: kept(manual, draft.manualOrder),
    manualBaseSort: baseSort,
    sortReverse: draft.sortReverse || undefined,
    manualBaseSortReverse: baseReverse,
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
    heroEnabled: draft.heroEnabled,
    gameInfoAbove: draft.gameInfoAbove || undefined,
    friendsPlayingOverlay: draft.friendsPlayingOverlay || undefined,
    friendsPlayingOverlayRecent: draft.friendsPlayingOverlayRecent || undefined,
    dedupeByExactName: draft.dedupeByExactName || undefined,
    hiddenAppIds: kept(ctx.hiddenPickerOpen, draft.hiddenAppIds),
    syntheticCards: cards.length ? cards : undefined,
    autoPin: hasRules(draft.autoPin) ? draft.autoPin : undefined,
    autoCollapse: hasRules(draft.autoCollapse) ? draft.autoCollapse : undefined,
    autoCollapseWhenEmpty: draft.autoCollapseWhenEmpty ? true : undefined,
    source: withChangedParams(savedSource(draft), ctx.parametersOf),
    sort: shelfSort(draft),
    randomHoldHours: savedHold(shownSort(draft), draft.randomHoldHours),
  };
}
