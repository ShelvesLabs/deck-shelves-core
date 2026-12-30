// A row's card window as state: the window of where the row's box is scrolled, read again once a
// frame while it scrolls and, for a row that follows the focus, as each card takes it, with more
// cards ahead of a focus that goes fast.
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CardWindow,
  type CardWindowInput,
  cardWindow,
  centeredScroll,
  sameWindow,
} from "../../shelves/card-window";
import type { EnvironmentPort } from "../../ports";
import {
  AT_REST,
  cardsAhead,
  FOCUS_SPEED,
  type FocusSpeed,
  nextSpeed,
} from "../../shelves/focus-speed";

// A box with no width yet counts as a view this wide.
const VIEW_WIDTH = 1280;

/** A row's cards as its window counts them, apart from where the row is scrolled. */
export interface RowCards
  extends Omit<CardWindowInput, "scrollLeft" | "viewportWidth" | "count" | "anchors" | "ahead"> {
  /** Each card's key, in the row's order. */
  readonly keys: readonly string[];
  /** The space between two cards. */
  readonly gap: number;
}

/** What a card is held for: it has the focus, the user is moving it, or its menu is open. */
export type Holder = "focus" | "grab" | "menu";

export interface ShownCards {
  readonly shown: CardWindow;
  /** Brings a card to the middle of the box, and takes the window there, at once. */
  bring(index: number): void;
  /** Holds the card of a key from the next window on, wherever the row scrolls, one card for each
   *  holder; none lets go. */
  hold(holder: Holder, key: string | undefined): void;
  /** Holds the card that took the focus, once the box stands at it. A row that follows the focus
   *  takes the window there at once, wider ahead of a focus that goes fast. */
  focused(key: string | undefined): void;
}

// The row's moves, the focused card to the middle and a card brought back, are there at once, so
// the focus ring lands where the card stays and never gets ahead of the row.
export function jumpTo(el: HTMLElement, left: number) {
  if (typeof el.scrollTo === "function") el.scrollTo({ left, behavior: "instant" });
  else el.scrollLeft = left;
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

type Timing = Pick<EnvironmentPort, "clock" | "timers">;

// Only a side wider than its base has something to take back.
const onceRested = (environment: Timing, speed: FocusSpeed, heard: () => void) =>
  speed.bases > 1 ? environment.timers.set(FOCUS_SPEED.restMs, heard) : undefined;

// The cards ahead of the focus: none while the row does not follow it.
function useFocusSpeed(environment: Timing | undefined) {
  const speed = useRef(AT_REST);
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const move = useCallback(
    (from: number | undefined, to: number | undefined, rested: () => void) => {
      const next = nextSpeed(speed.current, from, to, environment?.clock.now() ?? 0);
      if (!environment || next === speed.current) return;
      speed.current = next;
      stop.current?.();
      stop.current = onceRested(environment, next, () => {
        speed.current = AT_REST;
        rested();
      });
    },
    [environment],
  );
  return { speed, move };
}

/** The card window of a row's box. `drawn` holds what puts the box on the page or takes it off, so
 *  the box of each draw is the one heard. The window follows the focus with an `environment`. */
export function useCardWindow(
  scroller: RefObject<HTMLElement | null>,
  cards: RowCards,
  drawn: readonly unknown[],
  environment?: Timing,
): ShownCards {
  const held = useRef(new Map<Holder, string>());
  const { speed, move } = useFocusSpeed(environment);
  // A held card is found by its key, so it stays the same card when the row's cards change.
  const places = useMemo(() => new Map(cards.keys.map((key, at) => [key, at])), [cards.keys]);
  const windowAt = useCallback(
    (scrollLeft: number, width: number) =>
      cardWindow({
        ...cards,
        count: cards.keys.length,
        scrollLeft,
        viewportWidth: width || VIEW_WIDTH,
        anchors: [...held.current.values()].map((key) => places.get(key) ?? -1),
        ahead: cardsAhead(speed.current, cards.overscan),
      }),
    [cards, places, speed],
  );
  const [shown, setShown] = useState(() => windowAt(0, 0));
  const shownRef = useRef(shown);
  const bring = useCallback(
    (index: number) => {
      const box = scroller.current;
      const width = box?.clientWidth || VIEW_WIDTH;
      const left = centeredScroll({ ...cards, viewportWidth: width }, index);
      if (box) jumpTo(box, left);
      const next = windowAt(left, width);
      shownRef.current = next;
      setShown(next);
    },
    [scroller, cards, windowAt],
  );
  const hold = useCallback((holder: Holder, key: string | undefined) => {
    if (key === undefined) held.current.delete(holder);
    else held.current.set(holder, key);
  }, []);
  const follow = useCallback(() => {
    const box = scroller.current;
    const next = windowAt(box?.scrollLeft ?? 0, box?.clientWidth ?? 0);
    if (sameWindow(shownRef.current, next)) return;
    shownRef.current = next;
    setShown(next);
  }, [scroller, windowAt]);
  const latest = useRef(follow);
  latest.current = follow;
  const focused = useCallback(
    (key: string | undefined) => {
      const placeOf = (of: string | undefined) => (of === undefined ? undefined : places.get(of));
      move(placeOf(held.current.get("focus")), placeOf(key), () => latest.current());
      hold("focus", key);
      if (environment) follow();
    },
    [hold, follow, environment, places, move],
  );
  useEffect(() => {
    follow();
    return scroller.current ? onScrollFrames(scroller.current, follow) : undefined;
  }, [scroller, follow, ...drawn]);
  return { shown, bring, hold, focused };
}
