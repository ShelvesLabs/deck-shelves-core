// The cards of a row that stay mounted: those in view and a few on each side, so a long row costs
// what its visible part does, and a card held wherever the row is scrolled. The others keep their
// width as empty slots.

export interface CardSpan {
  readonly start: number;
  /** One past the last mounted card. */
  readonly end: number;
}

export interface CardWindow extends CardSpan {
  /** The anchor and the card on each side of it, while the anchor is away from the view. */
  readonly anchored?: CardSpan;
}

export interface CardWindowInput {
  readonly scrollLeft: number;
  readonly viewportWidth: number;
  /** A card's width with the gap after it. */
  readonly slotWidth: number;
  readonly count: number;
  /** Cards mounted on each side of the view. */
  readonly overscan: number;
  /** A card that stays mounted wherever the row is scrolled, such as the one holding the focus. */
  readonly anchor?: number;
  readonly wideSlotWidth?: number;
  readonly isWide?: (index: number) => boolean;
}

type Span = { readonly first: number; readonly past: number };

function evenSpan(p: CardWindowInput, slot: number): Span {
  const first = Math.min(p.count - 1, Math.max(0, Math.floor(Math.max(0, p.scrollLeft) / slot)));
  return { first, past: first + Math.ceil(Math.max(0, p.viewportWidth) / slot) + 1 };
}

// With wide cards the slots differ, so the row is walked from its start.
function walkedSpan(p: CardWindowInput, slot: number): Span {
  const left = Math.max(0, p.scrollLeft);
  const right = left + Math.max(0, p.viewportWidth);
  const wide = Math.max(1, p.wideSlotWidth ?? slot);
  let first = -1;
  let x = 0;
  for (let i = 0; i < p.count; i++) {
    const width = p.isWide?.(i) ? wide : slot;
    if (first < 0 && x + width > left) first = i;
    if (x >= right) return { first: first < 0 ? i : first, past: i + 1 };
    x += width;
  }
  return { first: first < 0 ? p.count - 1 : first, past: p.count };
}

const inSpan = (span: CardSpan, index: number) => index >= span.start && index < span.end;

// The cards between stay slots: with the card on each side mounted, a move from the anchor lands
// beside it, and the row's scroll brings the rest.
function anchoredSpan(
  anchor: number | undefined,
  near: CardSpan,
  count: number,
): CardSpan | undefined {
  if (anchor === undefined || anchor < 0 || anchor >= count) return undefined;
  if (inSpan(near, anchor)) return undefined;
  return anchor < near.start
    ? { start: Math.max(0, anchor - 1), end: Math.min(near.start, anchor + 2) }
    : { start: Math.max(near.end, anchor - 1), end: Math.min(count, anchor + 2) };
}

export function cardWindow(p: CardWindowInput): CardWindow {
  const count = Math.max(0, Math.trunc(p.count));
  if (count === 0) return { start: 0, end: 0 };
  const slot = Math.max(1, p.slotWidth);
  const input = { ...p, count };
  const { first, past } =
    p.isWide && p.wideSlotWidth ? walkedSpan(input, slot) : evenSpan(input, slot);
  const near = { start: Math.max(0, first - p.overscan), end: Math.min(count, past + p.overscan) };
  const anchored = anchoredSpan(p.anchor, near, count);
  return anchored ? { ...near, anchored } : near;
}

export interface CenteredInput
  extends Pick<CardWindowInput, "viewportWidth" | "slotWidth" | "wideSlotWidth" | "isWide"> {
  /** The space after a card, which its slot counts. */
  readonly gap: number;
}

// Where a card's slot starts: the widths of the cards before it.
function slotLeft(p: CenteredInput, slot: number, index: number): number {
  if (!p.isWide || !p.wideSlotWidth) return index * slot;
  let left = 0;
  for (let i = 0; i < index; i++) left += p.isWide(i) ? p.wideSlotWidth : slot;
  return left;
}

/** The scroll that puts a card in the middle of the view, a row of wide and plain cards too. */
export function centeredScroll(p: CenteredInput, index: number): number {
  const slot = Math.max(1, p.slotWidth);
  const own = p.isWide?.(index) && p.wideSlotWidth ? p.wideSlotWidth : slot;
  return Math.max(0, slotLeft(p, slot, index) - (p.viewportWidth - (own - p.gap)) / 2);
}

/** Whether the window mounts the card. */
export const inWindow = (shown: CardWindow, index: number) =>
  inSpan(shown, index) || (shown.anchored !== undefined && inSpan(shown.anchored, index));

const sameSpan = (a: CardSpan | undefined, b: CardSpan | undefined) =>
  a?.start === b?.start && a?.end === b?.end;

export const sameWindow = (a: CardWindow | undefined, b: CardWindow) =>
  a !== undefined && sameSpan(a, b) && sameSpan(a.anchored, b.anchored);
