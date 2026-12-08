// The card of the Home's area that holds the focus, as the public API reads it: the area tells each
// change it already hears, and a listener hears only a different card.
import type { FocusedCardInfo } from "@deck-shelves/api";

export interface FocusedCard {
  current(): FocusedCardInfo | null;
  /** A card of the area took the focus, or none holds it. */
  set(card: FocusedCardInfo | null): void;
  subscribe(listener: (card: FocusedCardInfo | null) => void): () => void;
}

const same = (a: FocusedCardInfo | null, b: FocusedCardInfo | null) =>
  a?.appid === b?.appid && a?.shelfId === b?.shelfId;

function tell(listener: (card: FocusedCardInfo | null) => void, card: FocusedCardInfo | null) {
  try {
    listener(card);
  } catch {
    // A plugin's listener that throws stops only itself, never the area's focus.
  }
}

const copyOf = (card: FocusedCardInfo | null) =>
  card ? { appid: card.appid, shelfId: card.shelfId } : null;

export function focusedCard(): FocusedCard {
  let current: FocusedCardInfo | null = null;
  const listeners = new Set<(card: FocusedCardInfo | null) => void>();
  const notify = () => {
    for (const listener of [...listeners]) tell(listener, current);
  };
  return {
    current: () => current,
    set(card) {
      if (same(current, card)) return;
      current = copyOf(card);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
