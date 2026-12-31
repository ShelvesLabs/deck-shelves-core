// How far the first row's art rises when a layer drawn behind the Home reaches past the row's top:
// up to the top of the Home's list, or to the foot of a block drawn above the row, so the layer
// does not show between the window's top and the art. Without such a layer the art rises as it
// always does.
import { type RefObject, useEffect, useState } from "react";

const SCROLLS = new Set(["auto", "scroll"]);

/** The nearest box above `el` that scrolls up and down: the Home's list. */
export function scrollerOf(el: Element): HTMLElement | undefined {
  const view = el.ownerDocument.defaultView;
  for (let at = el.parentElement; at; at = at.parentElement)
    if (SCROLLS.has(view?.getComputedStyle(at).overflowY ?? "")) return at;
  return undefined;
}

// What lies before the shelf in the list, at each level from the shelf up.
function boxesBefore(shelf: Element, list: Element): Element[] {
  const boxes: Element[] = [];
  for (let at: Element | null = shelf; at && at !== list; at = at.parentElement)
    for (let before = at.previousElementSibling; before; before = before.previousElementSibling)
      boxes.push(before);
  return boxes;
}

// The boxes between the shelf and the list, the list's included.
function levels(shelf: Element, list: Element): Element[] {
  const boxes: Element[] = [];
  for (let at = shelf.parentElement; at && at !== list; at = at.parentElement) boxes.push(at);
  return [...boxes, list];
}

/** How far above the shelf's top its art reaches to cover the free room up to the list's top or
 *  to the foot of a block wholly above the shelf; 0 unless a layer before the shelf reaches past
 *  its top. */
export function reachAbove(shelf: HTMLElement): number {
  const list = scrollerOf(shelf);
  if (!list) return 0;
  const line = shelf.getBoundingClientRect().top;
  const boxes = boxesBefore(shelf, list)
    .map((box) => box.getBoundingClientRect())
    .filter((box) => box.height > 0);
  if (!boxes.some((box) => box.top < line && box.bottom > line)) return 0;
  const feet = boxes.filter((box) => box.bottom <= line).map((box) => box.bottom);
  const top = Math.max(list.getBoundingClientRect().top - list.scrollTop, ...feet);
  return Math.max(0, Math.round(line - top));
}

// Measured again when the list, the art, the row or what lies before it changes its size, and
// when a box comes or goes before the row.
function onChanges(shelf: HTMLElement, art: Element, heard: () => void): () => void {
  const view = shelf.ownerDocument.defaultView;
  const list = scrollerOf(shelf);
  if (!view?.ResizeObserver || !view.MutationObserver || !list) return () => {};
  const sizes = new view.ResizeObserver(heard);
  const children = new view.MutationObserver(heard);
  for (const box of [shelf, art, list, ...boxesBefore(shelf, list)]) sizes.observe(box);
  for (const box of levels(shelf, list)) children.observe(box, { childList: true });
  return () => {
    sizes.disconnect();
    children.disconnect();
  };
}

/** Where the art is drawn: its row and its box, whether the row is the Home's first, whether it
 *  has art, and a count that changes when the client builds its Home again. */
export interface ReachOf {
  readonly shelf: RefObject<HTMLElement | null>;
  readonly art: RefObject<HTMLElement | null>;
  readonly first: boolean;
  readonly drawn: boolean;
  readonly again: number;
}

/** How far the first row's art reaches above the row while it draws; 0 otherwise. */
export function useReach({ shelf, art, first, drawn, again }: ReachOf): number {
  const [reach, setReach] = useState(0);
  useEffect(() => {
    const row = shelf.current;
    const box = art.current;
    if (!first || !drawn || !row || !box) return setReach(0);
    const measure = () => setReach(reachAbove(row));
    measure();
    return onChanges(row, box, measure);
  }, [shelf, art, first, drawn, again]);
  return reach;
}
