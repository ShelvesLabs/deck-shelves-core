// The cards of a row that stay mounted: those in view and a few on each side, so a long row costs
// what its visible part does. The others keep their width as empty slots.

export interface CardWindow {
  readonly start: number;
  /** One past the last mounted card. */
  readonly end: number;
}

export interface CardWindowInput {
  readonly scrollLeft: number;
  readonly viewportWidth: number;
  /** A card's width with the gap after it. */
  readonly slotWidth: number;
  readonly count: number;
  /** Cards mounted on each side of the view. */
  readonly overscan: number;
  /** A card that stays mounted, such as the one the focus goes back to. */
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

export function cardWindow(p: CardWindowInput): CardWindow {
  const count = Math.max(0, Math.trunc(p.count));
  if (count === 0) return { start: 0, end: 0 };
  const slot = Math.max(1, p.slotWidth);
  const input = { ...p, count };
  const { first, past } =
    p.isWide && p.wideSlotWidth ? walkedSpan(input, slot) : evenSpan(input, slot);
  let start = Math.max(0, first - p.overscan);
  let end = Math.min(count, past + p.overscan);
  const anchor = p.anchor;
  if (anchor !== undefined && anchor >= 0 && anchor < count) {
    start = Math.min(start, Math.max(0, anchor - p.overscan));
    end = Math.max(end, Math.min(count, anchor + p.overscan + 1));
  }
  return { start, end };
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

export const sameWindow = (a: CardWindow | undefined, b: CardWindow) =>
  a !== undefined && a.start === b.start && a.end === b.end;
