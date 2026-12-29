// What an editor's preview resolves and shows: the draft as a save writes it, resolved without its
// manual order and with room to count, then the games in the order the shelf would show them.
import { placeManually } from "@santojon/resolver";
import { isUnlimited } from "../settings/shelves";
import { isOnlineSource } from "../settings/sources";
import type { ShelfResult } from "../shelves/resolve";

type Doc = Record<string, unknown>;

/** The most games a preview resolves, for its count. */
export const PREVIEW_COUNT = 500;
export const PREVIEW_DELAY_MS = 500;

/** The draft to resolve, up to the count even on an unlimited shelf: the saved fields over the
 *  shelf, the manual order and, unless the hidden games picker is open, the hidden games left to
 *  the resolver. An unlimited smart shelf stays so, to ask its recipes as its row does. */
export function previewShelf(
  saved: Doc,
  limit: number,
  hiddenPickerOpen: boolean,
  smart = false,
): Doc {
  return {
    ...saved,
    manualOrder: [],
    limit: Math.max(limit, PREVIEW_COUNT),
    unlimited: (smart && isUnlimited(saved)) || undefined,
    hiddenAppIds: hiddenPickerOpen ? undefined : saved.hiddenAppIds,
  };
}

/** How many of the source's games the preview of a draft shows: its limit's, or every one read. */
export const previewLimit = (draft: { readonly limit: number; readonly unlimited: boolean }) =>
  draft.unlimited ? PREVIEW_COUNT : draft.limit;

/** How many of the resolved games the preview keeps: the placed ones count past the limit. */
export const shownCount = (limit: number, manual: boolean, manualOrder: readonly number[]) =>
  manual ? limit + manualOrder.length : limit;

/** The count line's text key and its number. */
export interface FoundLine {
  readonly key: "preview_count" | "preview_count_loaded" | "preview_count_more" | "preview_empty";
  readonly count: number;
}

const ofSeveral = (source: unknown) => (source as Doc | undefined)?.type === "composite";

// One source or recipe that gave every game the preview asked for has at least those.
const filled = (result: ShelfResult, source: unknown) =>
  result.ids.length >= PREVIEW_COUNT && !ofSeveral(source) && !isOnlineSource(source);

// The store gave nothing to match: it was not reached, or it failed an online source.
const unanswered = (result: ShelfResult, source: unknown) =>
  result.state === "offline" || (result.state === "error" && isOnlineSource(source));

/** Games may be missing from the count; without any, none is known not to match. */
export const mayMiss = (result: ShelfResult, source: unknown) =>
  (result.partial === true && !filled(result, source)) ||
  (result.ids.length === 0 && unanswered(result, source));

/** What the preview knows of how many games the draft matches. */
export function foundLine(result: ShelfResult, source: unknown): FoundLine {
  const read = result.ids.length;
  if (mayMiss(result, source)) return { key: "preview_count_loaded", count: read };
  if (read === 0) return { key: "preview_empty", count: 0 };
  if (result.total !== undefined) return { key: "preview_count", count: result.total };
  return read < PREVIEW_COUNT
    ? { key: "preview_count", count: read }
    : { key: "preview_count_more", count: PREVIEW_COUNT };
}

/** Whether the draft lacks store data: the store gave none, or an online source without games
 *  answered from an outdated record or from none. */
export const lacksStoreData = (result: ShelfResult, source: unknown) =>
  unanswered(result, source) ||
  (result.partial === true && result.ids.length === 0 && isOnlineSource(source));

/** Decoration cards ride in the manual order as negative ids: -(index + 1). */
export const decorationId = (index: number) => -(index + 1);
const decorationIndex = (id: number) => (id < 0 ? -id - 1 : -1);

/**
 * The games in the shelf's order: under a manual sort the placed games the source holds first,
 * then the others, then the placed games it does not hold (added from the game menu); the
 * decoration cards at their positions.
 */
export function effectiveOrder(
  resolved: readonly number[],
  manual: boolean,
  manualOrder: readonly number[],
  decorations: readonly { readonly position: number }[] = [],
): number[] {
  if (!manual) return [...resolved];
  const games = placeManually(
    resolved,
    manualOrder.filter((id) => id >= 0),
  );
  const placed = decorations
    .map((c, i) => ({ at: Math.max(0, Number(c.position) || 0), id: decorationId(i) }))
    .sort((a, b) => a.at - b.at);
  for (const { at, id } of placed) games.splice(Math.min(at, games.length), 0, id);
  return games;
}

/** A new order from the preview back into the draft: the games' manual order, the decorations'
 *  positions. */
export function reordered<C extends { readonly position: number }>(
  order: readonly number[],
  decorations: readonly C[],
): { manualOrder: number[]; decorations: C[] } {
  const manualOrder: number[] = [];
  const next = [...decorations];
  order.forEach((id, i) => {
    const at = decorationIndex(id);
    if (id >= 0) manualOrder.push(id);
    else if (at < next.length) next[at] = { ...(next[at] as C), position: i };
  });
  return { manualOrder, decorations: next };
}

/** The placed games the source does not hold, which the preview can take out. */
export function addedGames(manualOrder: readonly number[], resolved: readonly number[]) {
  const inSource = new Set(resolved);
  return new Set(manualOrder.filter((id) => !inSource.has(id)));
}

/** Every other card of the order, from the first or the second. */
export function patternPicks(order: readonly number[], from: "odd" | "even"): number[] {
  const picks: number[] = [];
  for (let i = from === "odd" ? 0 : 1; i < order.length; i += 2) picks.push(order[i] as number);
  return picks;
}

/** The games of the order with the limit applied to the source's, the added ones always kept. */
export function cappedGames(
  order: readonly number[],
  limit: number,
  added: ReadonlySet<number>,
): number[] {
  const games = order.filter((id) => id >= 0);
  if (added.size === 0) return games.slice(0, limit);
  const fromSource = games.filter((id) => !added.has(id));
  return [...fromSource.slice(0, limit), ...games.filter((id) => added.has(id))];
}

/** One card moved one place in the order. */
export function moved(order: readonly number[], id: number, step: -1 | 1): number[] | undefined {
  const from = order.indexOf(id);
  const to = Math.max(0, Math.min(order.length - 1, from + step));
  if (from < 0 || to === from) return undefined;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** The most games the preview shows of one source sorted by hand. */
export const ORDER_VIEW_COUNT = 100;

/** One source of a composite in its placed order: the placed games it still has first. */
export function placedFirst(
  ids: readonly number[],
  placed: readonly number[] | undefined,
): number[] {
  const present = new Set(ids);
  return placeManually(
    ids,
    placed?.filter((id) => present.has(id)),
  );
}

/** A source of a composite alone, read as the shelf reads it, without its limit or placed games. */
export function orderingShelf(child: Doc, id: string, hidden: readonly number[]): Doc {
  const { manualOrder: _m, limit: _l, ...rest } = child;
  return {
    id,
    source: { type: "composite", combine: "union", sources: [rest] },
    sort: "source_order",
    limit: ORDER_VIEW_COUNT,
    hiddenAppIds: hidden.length ? [...hidden] : undefined,
  };
}
