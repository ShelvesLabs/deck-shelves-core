// A Home row the focus moves into comes to the middle of the Home's list; the client alone scrolls
// only as far as the focused card shows. The first row under plain hiding stays at the top.
import { type RefObject, useEffect, useRef } from "react";
import type { EnvironmentPort } from "../../ports";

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

// From the row's own box, never the focused card's, so its art and margins weigh the same on
// every card.
function centeredTop(list: HTMLElement, row: HTMLElement): number | undefined {
  const box = row.getBoundingClientRect();
  const view = list.getBoundingClientRect();
  const off = box.top + box.height / 2 - (view.top + view.height / 2);
  if (Math.abs(off) <= TOLERANCE) return undefined;
  const wanted = list.scrollTop + box.top - view.top - (list.clientHeight - box.height) / 2;
  const top = Math.round(Math.max(0, Math.min(list.scrollHeight - list.clientHeight, wanted)));
  return top === Math.round(list.scrollTop) ? undefined : top;
}

function targetOf(list: HTMLElement, row: HTMLElement, pinned: boolean): number | undefined {
  if (!pinned) return centeredTop(list, row);
  return list.scrollTop > 0 ? 0 : undefined;
}

function scrollSmoothly(list: HTMLElement, top: number) {
  if (typeof list.scrollTo === "function") list.scrollTo({ top, behavior: "smooth" });
  else list.scrollTop = top;
}

// Scrolls once to the row's place, never twice to the same one.
function place(row: HTMLElement, pinned: boolean, last?: Scrolled): Scrolled | undefined {
  const list = scrollingList(row);
  const top = list && targetOf(list, row, pinned);
  if (!list || top === undefined) return last;
  if (last?.list === list && Math.abs(last.top - top) < 2) return last;
  scrollSmoothly(list, top);
  return { list, top };
}

/** Brings the row to the middle each time the focus comes into it from elsewhere. A move between
 *  its own cards scrolls nothing. */
export function centerRow(row: HTMLElement, pinned: () => boolean, timers: Timers): () => void {
  let inside = false;
  let last: Scrolled | undefined;
  let pending: (() => void)[] = [];
  const look = (again: boolean) => {
    if (inside) last = place(row, pinned(), again ? undefined : last);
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
  const pinnedNow = useRef(pinned);
  pinnedNow.current = pinned;
  useEffect(() => {
    const el = row.current;
    if (!on || !el || !timers) return;
    return centerRow(el, () => pinnedNow.current, timers);
  }, [row, on, timers]);
}
