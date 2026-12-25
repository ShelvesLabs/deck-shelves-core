// A row's card window as state: the window of where the row's box is scrolled, read again once a
// frame while it scrolls.
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CardWindow,
  type CardWindowInput,
  cardWindow,
  sameWindow,
} from "../../shelves/card-window";

// A box with no width yet counts as a view this wide.
const VIEW_WIDTH = 1280;

/** A row's cards as its window counts them, apart from where the row is scrolled. */
export interface RowCards
  extends Omit<CardWindowInput, "scrollLeft" | "viewportWidth" | "count" | "anchor"> {
  /** Each card's key, in the row's order. */
  readonly keys: readonly string[];
}

export interface ShownCards {
  readonly shown: CardWindow;
  /** Takes the window of a place in the row at once, ahead of the scroll that leads there. */
  show(scrollLeft: number, width: number): void;
  /** Holds the card of a key from the next window on, wherever the row scrolls; none lets go. */
  hold(key: string | undefined): void;
}

// Hears the box's scroll at most once a frame.
function onScrollFrames(box: HTMLElement, heard: () => void): () => void {
  let frame: number | undefined;
  const onScroll = () => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      heard();
    });
  };
  box.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    box.removeEventListener("scroll", onScroll);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

/** The card window of a row's box. `drawn` holds what puts the box on the page or takes it off, so
 *  the box of each draw is the one heard. */
export function useCardWindow(
  scroller: RefObject<HTMLElement | null>,
  cards: RowCards,
  drawn: readonly unknown[],
): ShownCards {
  const held = useRef<string | undefined>(undefined);
  // A held card is found by its key, so it stays the same card when the row's cards change.
  const places = useMemo(() => new Map(cards.keys.map((key, at) => [key, at])), [cards.keys]);
  const windowAt = useCallback(
    (scrollLeft: number, width: number) => {
      const { keys, ...sizes } = cards;
      return cardWindow({
        ...sizes,
        count: keys.length,
        scrollLeft,
        viewportWidth: width || VIEW_WIDTH,
        anchor: held.current === undefined ? undefined : places.get(held.current),
      });
    },
    [cards, places],
  );
  const [shown, setShown] = useState(() => windowAt(0, 0));
  const shownRef = useRef(shown);
  const show = useCallback(
    (scrollLeft: number, width: number) => {
      const next = windowAt(scrollLeft, width);
      shownRef.current = next;
      setShown(next);
    },
    [windowAt],
  );
  const hold = useCallback((key: string | undefined) => {
    held.current = key;
  }, []);
  useEffect(() => {
    const box = scroller.current;
    const follow = () => {
      const next = windowAt(box?.scrollLeft ?? 0, box?.clientWidth ?? 0);
      if (sameWindow(shownRef.current, next)) return;
      shownRef.current = next;
      setShown(next);
    };
    follow();
    return box ? onScrollFrames(box, follow) : undefined;
  }, [scroller, windowAt, ...drawn]);
  return { shown, show, hold };
}
