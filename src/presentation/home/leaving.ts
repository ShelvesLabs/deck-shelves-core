// Where the focus goes when the card a menu opened from leaves the Home: the next card of its row,
// else the one before; when its row goes with it, the next row the area draws, else the one before.
import type { MenuCard } from "./menu";

export interface FocusTarget {
  readonly row: string;
  /** The card in the row; the row's own choice without one. */
  readonly appId?: number;
}

function beside<T>(list: readonly T[], item: T): T | undefined {
  const at = list.indexOf(item);
  return at < 0 ? undefined : (list[at + 1] ?? list[at - 1]);
}

export function focusAfterLeaving(
  card: MenuCard,
  rowGoes: boolean,
  rows: readonly string[],
  cardsOf: (row: string) => readonly number[],
): FocusTarget | undefined {
  const next = rowGoes ? undefined : beside(cardsOf(card.shelfId), card.appId);
  if (next !== undefined) return { row: card.shelfId, appId: next };
  const row = beside(rows, card.shelfId);
  return row === undefined ? undefined : { row };
}
