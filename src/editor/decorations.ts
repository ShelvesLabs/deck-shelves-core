// The decoration cards as the Decoration tab edits them: a card's mode, its link, and the manual
// order the first card brings to a shelf that was not sorted by hand.
import type { DecorationDraft, ShelfDraft } from "./shelf-draft";

export type DecorationMode = "none" | "text" | "image";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
export const MAX_TEXT = 64;
export const MAX_LINK = 512;

export function modeOf(card: DecorationDraft): DecorationMode {
  if (typeof card.image === "string") return "image";
  return typeof card.text === "string" ? "text" : "none";
}

export const hasContent = (card: DecorationDraft) =>
  (typeof card.image === "string" && card.image.length > 0) ||
  (typeof card.text === "string" && card.text.length > 0);

/** Text and image keep the other one's value out; none clears both and the link. */
export function withMode(card: DecorationDraft, mode: DecorationMode): DecorationDraft {
  if (mode === "image") return { ...card, text: undefined, image: card.image ?? "" };
  if (mode === "text") return { ...card, image: undefined, text: card.text ?? "" };
  return { ...card, image: undefined, text: undefined, link: undefined };
}

export const linkUrl = (card: DecorationDraft) =>
  card.link?.type === "url" ? card.link.value : "";

export const withLinkUrl = (card: DecorationDraft, url: string): DecorationDraft => ({
  ...card,
  link: url ? { type: "url", value: url.slice(0, MAX_LINK) } : undefined,
});

/** The draft with a new normal card at `position`; the first card of a shelf not sorted by hand
 *  sorts it by hand, its earlier key as the base order and the games shown as the order. */
export function withNewCard(
  draft: ShelfDraft,
  position: number,
  shown: readonly number[],
): ShelfDraft {
  const cards = [...draft.syntheticCards, { position, size: "normal" as const }];
  const byHand =
    draft.sort === "manual" || (draft.sourceType === "filter" && draft.filter.sort === "manual");
  if (draft.syntheticCards.length > 0 || byHand) return { ...draft, syntheticCards: cards };
  // A lone filter source orders by its own sort, so that is the one that turns manual.
  const filter = draft.sourceType === "filter" && draft.additionalSources.length === 0;
  const sort = filter ? (draft.filter.sort ?? "alphabetical") : draft.sort;
  const base = typeof sort === "string" ? sort : (sort[0] ?? "alphabetical");
  const order = { manualBaseSort: base, manualOrder: [...shown] };
  return filter
    ? {
        ...draft,
        ...order,
        syntheticCards: cards,
        filter: { ...draft.filter, sort: "manual", sortReverse: false },
      }
    : { ...draft, ...order, syntheticCards: cards, sort: "manual", sortReverse: false };
}
