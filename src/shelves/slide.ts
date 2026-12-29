// A row's slide from one card to the next, at the pace of the client's own rows: the row gets
// there first and the focus lands a moment later. It takes the same time whatever the distance.

export const SLIDE = {
  /** How long the row moves. */
  moveMs: 118,
  /** When the focus lands on the card, counted from the press. */
  landMs: 123,
  /** A press this soon after the one before is the same button, held. */
  heldMs: 90,
  /** A held button goes on no sooner than this after the one before. */
  nextMs: 160,
} as const;

// Slow at both ends.
const eased = (part: number) => part * part * (3 - 2 * part);

/** Where the row is scrolled this long after the press. */
export function slideAt(from: number, to: number, elapsedMs: number): number {
  const part = Math.min(1, Math.max(0, elapsedMs / SLIDE.moveMs));
  return part === 1 ? to : from + (to - from) * eased(part);
}
