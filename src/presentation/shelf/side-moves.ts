// Left and right along a Home row: the row slides to the next card and the focus lands there, as
// on the client's own rows. The places are read once, before the slide, and each frame only
// scrolls. A press to a side while the row slides does nothing, as there.
import { focusElement, type HostUiPort, useSh } from "@shelveslabs/ui";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { AppearancePort, NavigationPort } from "../../ports";
import { SLIDE, slideAt } from "../../shelves/slide";
import { lessMotion } from "../motion";
import { useScreen } from "../screen-context";
import { jumpTo } from "./card-window";

// A decoration without a link is no focus stop, and has no role.
const STOP = '.ds-card[role="listitem"]';
// The user's own hand on the row.
const TAKEN = ["pointerdown", "touchstart", "wheel"];
// A scroll this far from the slide's own is someone else's.
const OWN_PX = 2;

// The scroll that puts a card's box in the middle of the row.
function middleOf(row: HTMLElement, box: HTMLElement): number {
  const left = box.offsetLeft - (row.clientWidth - box.offsetWidth) / 2;
  const most = Math.max(0, row.scrollWidth - row.clientWidth);
  return Math.round(Math.max(0, Math.min(most, left)));
}

// The next box with a card to stop at, over the decorations that are no stop; none past a card not
// mounted yet.
function nextBox(box: Element, right: boolean): HTMLElement | undefined {
  const next = right ? box.nextElementSibling : box.previousElementSibling;
  if (!next?.querySelector(".ds-card")) return undefined;
  return next.querySelector(STOP) ? (next as HTMLElement) : nextBox(next, right);
}

interface Place {
  readonly row: HTMLElement;
  readonly view: Window;
}

// The row in its own window, unless the user asked for less motion.
function movingIn(row: HTMLElement | null, place?: AppearancePort): Place | undefined {
  const view = row?.ownerDocument.defaultView;
  return row && view && !lessMotion(view, place) ? { row, view } : undefined;
}

/** How the focus goes to a card of a row, and whether the row may slide there. */
export interface FocusWays {
  readonly ui: HostUiPort;
  readonly navigation?: NavigationPort;
  readonly appearance?: AppearancePort;
  readonly shelfId: string;
}

// The place's own request for any element, or the document's focus where the place draws no focus
// targets; else the Navigation port's, which knows only the games' cards.
function wayTo({ ui, navigation, shelfId }: FocusWays, box: HTMLElement) {
  const card = box.querySelector<HTMLElement>(STOP);
  if (ui.focus?.moveTo || !ui.focus?.FocusTarget) return () => focusElement(ui, card);
  const appId = Number(card?.dataset.appid);
  return navigation && appId > 0 ? () => navigation.focusApp(shelfId, appId) !== false : undefined;
}

interface Slide {
  /** The box the row leaves, and the one it goes to. */
  readonly base: HTMLElement;
  readonly box: HTMLElement;
  readonly from: number;
  readonly to: number;
  readonly since: number;
  readonly focus: () => boolean;
  readonly over: AbortController;
  written: number;
}

export interface SideMoves {
  /** The focus came to this box's card, which goes to the middle of the row at once; or it left
   *  the row. */
  at(box: HTMLElement | undefined): void;
  /** Goes to the card at one side; false leaves the move to the place. */
  aside(right: boolean): boolean;
  /** Ends a slide at once, with the focus on its card; true when there was one. */
  settle(): boolean;
  /** Ends a slide where it is. */
  stop(): void;
}

export function sideMoves(rowNow: () => HTMLElement | null, ways: () => FocusWays): SideMoves {
  let current: HTMLElement | undefined;
  let going: Slide | undefined;
  let pressed = { at: Number.NEGATIVE_INFINITY, right: false };
  let started = Number.NEGATIVE_INFINITY;
  let landing = false;

  const center = (row: HTMLElement | null) => {
    if (row && current?.isConnected) jumpTo(row, middleOf(row, current));
  };
  function stop() {
    going?.over.abort();
    going = undefined;
  }
  // The card becomes the current one, unless the focus did not go there.
  function land(slide: Slide): boolean {
    current = slide.box;
    landing = true;
    const landed = slide.box.isConnected && slide.focus();
    landing = false;
    if (!landed) current = slide.base;
    return landed;
  }
  function finish(slide: Slide) {
    stop();
    const row = rowNow();
    if (row) jumpTo(row, slide.to);
    if (!land(slide)) center(row);
  }
  function settle(): boolean {
    const slide = going;
    if (slide) finish(slide);
    return slide !== undefined;
  }
  function advance(place: Place, slide: Slide) {
    const elapsed = place.view.performance.now() - slide.since;
    if (elapsed >= SLIDE.landMs) return finish(slide);
    slide.written = slideAt(slide.from, slide.to, elapsed);
    jumpTo(place.row, slide.written);
    const frame = place.view.requestAnimationFrame(() => advance(place, slide));
    slide.over.signal.onabort = () => place.view.cancelAnimationFrame(frame);
  }
  // Someone else's scroll ends the slide where it is.
  function listen(row: HTMLElement, slide: Slide) {
    const options = { passive: true, signal: slide.over.signal };
    for (const type of TAKEN) row.addEventListener(type, stop, options);
    const scrolled = () => {
      if (Math.abs(row.scrollLeft - slide.written) > OWN_PX) stop();
    };
    row.addEventListener("scroll", scrolled, options);
  }
  function start(place: Place, base: HTMLElement, right: boolean): boolean {
    const { row, view } = place;
    const box = nextBox(base, right);
    const focus = box && wayTo(ways(), box);
    if (!focus) return false;
    const from = row.scrollLeft;
    const over = new AbortController();
    started = view.performance.now();
    going = { base, box, from, to: middleOf(row, box), since: started, focus, over, written: from };
    listen(row, going);
    advance(place, going);
    return true;
  }
  // A held button's press that comes before its next move is due.
  function tooSoon(now: number, right: boolean): boolean {
    const held = pressed.right === right && now - pressed.at < SLIDE.heldMs;
    pressed = { at: now, right };
    return held && now - started < SLIDE.nextMs;
  }
  function next(place: Place, right: boolean): boolean {
    if (tooSoon(place.view.performance.now(), right) || going) return true;
    return current?.isConnected === true && start(place, current, right);
  }
  function aside(right: boolean): boolean {
    const place = movingIn(rowNow(), ways().appearance);
    return place !== undefined && next(place, right);
  }
  return {
    at(box) {
      // Between two cards the focus is on none.
      if (!box && landing) return;
      stop();
      current = box;
      center(rowNow());
    },
    aside,
    settle,
    stop,
  };
}

/** The moves along a row's cards, ended with the row. */
export function useSideMoves(
  scroller: RefObject<HTMLElement | null>,
  shelfId: string,
  navigation: NavigationPort | undefined,
): SideMoves {
  const { ui } = useSh();
  const { appearance } = useScreen().facade.ports;
  // The place may hand its members anew on each draw; they keep where the focus is.
  const now: FocusWays = { ui, navigation, appearance, shelfId };
  const ways = useRef(now);
  ways.current = now;
  const [moves] = useState(() =>
    sideMoves(
      () => scroller.current,
      () => ways.current,
    ),
  );
  useEffect(() => moves.stop, [moves]);
  return moves;
}
