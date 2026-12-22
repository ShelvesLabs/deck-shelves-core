// The focused card's badge drawn again in the layer the Home gives over the client's focus ring,
// which the card's own badge lies under.
import { useEffect, useRef } from "react";
import type { Reading } from "../facade";

// What the badge's look reads from the Home's root, carried to the layer outside it.
const LOOK = [
  "--ds-new-badge-bg",
  "--ds-new-badge-color",
  "--ds-new-badge-radius",
  "--ds-discount-badge-bg",
  "--sh-new-badge-bg",
  "--sh-accent",
  "--sh-corner",
  "--sh-font",
];
const LIFTED = "data-ds-badge-lifted";
const RISEN = "data-ds-badge-risen";

const cardOf = (target: EventTarget | null): HTMLElement | null =>
  (target as Element | null)?.closest?.<HTMLElement>(".ds-card") ?? null;
const bandOf = (card: HTMLElement) => card.querySelector(":scope > .ds-new-badge-band");
// The card's badge as it shows: its text, or none.
const shownIn = (card: HTMLElement | undefined) =>
  card ? (bandOf(card)?.textContent ?? null) : null;

function carryLook(badge: HTMLElement, card: HTMLElement) {
  const style = card.ownerDocument.defaultView?.getComputedStyle(card);
  for (const name of LOOK) {
    const value = style?.getPropertyValue(name).trim();
    if (value) badge.style.setProperty(name, value);
  }
}

// The card's place without the focus transform it is taking: its layout offset in the box it is
// placed in, less what the boxes between them have scrolled.
function restOf(card: HTMLElement) {
  const base = card.offsetParent;
  const at = base?.getBoundingClientRect() ?? { left: 0, top: 0 };
  let left = at.left + card.offsetLeft;
  let top = at.top + card.offsetTop;
  for (let box = card.parentElement; box && box !== base; box = box.parentElement) {
    left -= box.scrollLeft;
    top -= box.scrollTop;
  }
  return { left, top };
}

// Over the card at rest, its own size, so the badge rises from where the card's own sits.
function place(layer: HTMLElement, badge: HTMLElement, card: HTMLElement) {
  const at = restOf(card);
  const origin = layer.getBoundingClientRect();
  badge.style.left = `${at.left - origin.left}px`;
  badge.style.top = `${at.top - origin.top}px`;
  badge.style.width = `${card.offsetWidth}px`;
  badge.style.height = `${card.offsetHeight}px`;
}

// Drawn at rest first, so the rise is a transition; reading a size makes the browser take the
// rest state before the change.
function rise(badge: HTMLElement) {
  void badge.offsetWidth;
  badge.setAttribute(RISEN, "true");
}

// Where the focused card's badge changes: a discount coming in, the new badge going.
const CHANGES: MutationObserverInit = { childList: true, subtree: true, characterData: true };

/** Draws, in `layer`, the badge of the card of the Home's root that has the focus, where the card
 *  is on screen and nothing lies over the Home, and hides the card's own while it does; the answer
 *  stops it. */
export function liftBadges(
  layer: HTMLElement,
  root: () => HTMLElement | undefined,
  covered?: Reading<boolean>,
): () => void {
  const page = layer.ownerDocument;
  const view = page.defaultView;
  const badge = page.createElement("div");
  badge.className = "ds-badge-lifted";
  let focused: HTMLElement | undefined;
  let card: HTMLElement | undefined;
  let seen: string | null = null;
  const follow = () => {
    if (card) place(layer, badge, card);
  };

  const drop = () => {
    card?.removeAttribute(LIFTED);
    card = undefined;
    badge.removeAttribute(RISEN);
    badge.remove();
    view?.removeEventListener("scroll", follow, { capture: true });
    view?.removeEventListener("resize", follow);
  };
  const lift = (next: HTMLElement) => {
    const band = bandOf(next);
    if (!band) return;
    card = next;
    badge.replaceChildren(band.cloneNode(true));
    carryLook(badge, next);
    next.setAttribute(LIFTED, "true");
    view?.addEventListener("scroll", follow, { capture: true, passive: true });
    view?.addEventListener("resize", follow);
    layer.append(badge);
    follow();
    rise(badge);
  };
  // Drawn again from the card's own badge each time it, the focus or the cover changes.
  const sync = () => {
    seen = shownIn(focused);
    drop();
    if (focused && covered?.current() !== true) lift(focused);
  };
  // The rest of the card changes too, as its art and label load; only the badge's own text or
  // presence draws it again.
  const changed = () => {
    if (shownIn(focused) !== seen) sync();
  };
  const changes = view ? new view.MutationObserver(changed) : undefined;
  const focus = (next: HTMLElement | undefined) => {
    if (next === focused) return;
    changes?.disconnect();
    focused = next;
    if (next) changes?.observe(next, CHANGES);
    sync();
  };
  const into = (e: Event) => {
    const next = cardOf(e.target);
    focus(next && root()?.contains(next) ? next : undefined);
  };
  const out = (e: Event) => {
    if (!cardOf((e as FocusEvent).relatedTarget)) focus(undefined);
  };

  page.addEventListener("focusin", into);
  page.addEventListener("focusout", out);
  const unhear = covered?.subscribe(sync);
  return () => {
    page.removeEventListener("focusin", into);
    page.removeEventListener("focusout", out);
    unhear?.();
    changes?.disconnect();
    drop();
  };
}

/** The layer's content: a box over the whole layer where the focused card's badge goes. */
export function LiftedBadge({
  root,
  covered,
}: {
  root: () => HTMLElement | undefined;
  covered?: Reading<boolean>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    return el ? liftBadges(el, root, covered) : undefined;
  }, [root, covered]);
  return <div ref={layer} className="ds-badge-layer" aria-hidden="true" />;
}
