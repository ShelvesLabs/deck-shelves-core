// How a row's focus moves along its cards, for the window to hold more of them on the side it goes
// to: a move that comes right after another widens that side, and a stay takes it back.

export const FOCUS_SPEED = {
  /** A move this soon after the one before widens the side it goes to. */
  againMs: 150,
  /** The widest a side gets, in times its base. */
  most: 3,
  /** A stay this long takes the side back to its base. */
  restMs: 1_000,
} as const;

export interface FocusSpeed {
  /** Where the last move went: toward the row's end, its start, or nowhere yet. */
  readonly side: 1 | -1 | 0;
  /** The cards ahead, in times the base. */
  readonly bases: number;
  /** When the last move was. */
  readonly at: number;
}

export const AT_REST: FocusSpeed = { side: 0, bases: 1, at: Number.NEGATIVE_INFINITY };

function moved(last: FocusSpeed, side: 1 | -1, now: number): FocusSpeed {
  const since = now - last.at;
  const kept = side === last.side && since < FOCUS_SPEED.restMs ? last.bases : 1;
  const bases = since <= FOCUS_SPEED.againMs ? Math.min(FOCUS_SPEED.most, kept + 1) : kept;
  return { side, bases, at: now };
}

/** The speed once the focus goes from one of the row's cards to another; at rest when it comes from
 *  outside the row. */
export function nextSpeed(
  last: FocusSpeed,
  from: number | undefined,
  to: number | undefined,
  now: number,
): FocusSpeed {
  if (from === undefined || to === undefined) return AT_REST;
  return from === to ? last : moved(last, to > from ? 1 : -1, now);
}

/** The cards the window holds beyond its base, after the view or, below zero, before it. */
export const cardsAhead = (speed: FocusSpeed, base: number) =>
  speed.side * (speed.bases - 1) * base;
