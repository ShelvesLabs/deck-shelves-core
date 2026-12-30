// A Home row the focus moves into comes to the middle of the Home's list; the client alone scrolls
// only as far as the focused card shows. The first row under plain hiding stays at the top. Where
// the user asked for less motion, the list goes there at once.
import { type RefObject, useEffect, useRef } from "react";
import type { EnvironmentPort } from "../../ports";
import { lessMotion } from "../motion";
import { useScreen } from "../screen-context";

type Timers = EnvironmentPort["timers"];

// Closer than this to the middle, a row stays where it is.
const TOLERANCE = 32;
// A smooth scroll the client cuts short is caught by a second look.
const CHECK_MS = 300;
const SCROLLS = new Set(["auto", "scroll", "overlay"]);

interface Scrolled {
  readonly list: HTMLElement;
  readonly top: number;
}

function scrollingList(row: HTMLElement): HTMLElement | undefined {
  const view = row.ownerDocument.defaultView;
  for (let at = row.parentElement; at && view; at = at.parentElement)
    if (SCROLLS.has(view.getComputedStyle(at).overflowY)) return at;
  return undefined;
}

// How far the list moves to bring the row to its middle; a row taller than the list, as a
// full-page one, to its end instead, where its cards sit, so focusing a card there scrolls nothing
// more.
function offsetOf(list: HTMLElement, box: DOMRect, view: DOMRect): number {
  const height = list.clientHeight;
  if (box.height > height) return box.top + box.height - (view.top + height);
  return box.top - view.top - (height - box.height) / 2;
}

// From the row's own box, never the focused card's, so its art and margins weigh the same on
// every card.
function centeredTop(list: HTMLElement, row: HTMLElement): number | undefined {
  const off = offsetOf(list, row.getBoundingClientRect(), list.getBoundingClientRect());
  if (Math.abs(off) <= TOLERANCE) return undefined;
  const wanted = list.scrollTop + off;
  const top = Math.round(Math.max(0, Math.min(list.scrollHeight - list.clientHeight, wanted)));
  return top === Math.round(list.scrollTop) ? undefined : top;
}

function targetOf(list: HTMLElement, row: HTMLElement, pinned: boolean): number | undefined {
  if (!pinned) return centeredTop(list, row);
  return list.scrollTop > 0 ? 0 : undefined;
}

function scroll(list: HTMLElement, top: number, still: boolean) {
  const behavior = still ? "instant" : "smooth";
  if (typeof list.scrollTo === "function") list.scrollTo({ top, behavior });
  else list.scrollTop = top;
}

/** What the row's place asks at each move. */
interface Ways {
  /** Whether the row stays at the top. */
  pinned(): boolean;
  /** Whether nothing may move on the way. */
  still(): boolean;
}

// Scrolls once to the row's place, never twice to the same one.
function place(row: HTMLElement, ways: Ways, last?: Scrolled): Scrolled | undefined {
  const list = scrollingList(row);
  const top = list && targetOf(list, row, ways.pinned());
  if (!list || top === undefined) return last;
  if (last?.list === list && Math.abs(last.top - top) < 2) return last;
  scroll(list, top, ways.still());
  return { list, top };
}

/** Brings the row to the middle each time the focus comes into it from elsewhere. A move between
 *  its own cards scrolls nothing. */
export function centerRow(row: HTMLElement, ways: Ways, timers: Timers): () => void {
  let inside = false;
  let last: Scrolled | undefined;
  let pending: (() => void)[] = [];
  const look = (again: boolean) => {
    if (inside) last = place(row, ways, again ? undefined : last);
  };
  const into = () => {
    if (inside) return;
    inside = true;
    for (const stop of pending) stop();
    pending = [timers.set(0, () => look(false)), timers.set(CHECK_MS, () => look(true))];
  };
  const out = (e: FocusEvent) => {
    if (!row.contains(e.relatedTarget as Node | null)) inside = false;
  };
  row.addEventListener("focusin", into);
  row.addEventListener("focusout", out);
  return () => {
    row.removeEventListener("focusin", into);
    row.removeEventListener("focusout", out);
    for (const stop of pending) stop();
  };
}

/** Centers a Home row as the focus comes into it, while `on`. */
export function useCentering(
  row: RefObject<HTMLElement | null>,
  on: boolean,
  pinned: boolean,
  timers: Timers | undefined,
): void {
  const { appearance } = useScreen().facade.ports;
  const now = useRef({ pinned, appearance });
  now.current = { pinned, appearance };
  useEffect(() => {
    const el = row.current;
    if (!on || !el || !timers) return;
    const still = () => {
      const view = el.ownerDocument.defaultView;
      return view !== null && lessMotion(view, now.current.appearance);
    };
    return centerRow(el, { pinned: () => now.current.pinned, still }, timers);
  }, [row, on, timers]);
}
