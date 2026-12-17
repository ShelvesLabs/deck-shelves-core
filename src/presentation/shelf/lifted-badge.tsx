// The focused card's badge drawn again in the layer the Home gives over the client's focus ring,
// which the card's own badge lies under.
import { useEffect, useRef } from "react";

// The badge sits this far above the card's top edge, over the ring around it.
const ABOVE = 8;
// What the badge's look reads from the Home's root, carried to the layer outside it.
const LOOK = [
  "--ds-new-badge-bg",
  "--ds-new-badge-color",
  "--ds-new-badge-radius",
  "--ds-discount-badge-bg",
  "--sh-accent",
  "--sh-corner",
  "--sh-font",
];
const LIFTED = "data-ds-badge-lifted";

const cardOf = (target: EventTarget | null): HTMLElement | null =>
  (target as Element | null)?.closest?.<HTMLElement>(".ds-card") ?? null;

function carryLook(badge: HTMLElement, card: HTMLElement) {
  const style = card.ownerDocument.defaultView?.getComputedStyle(card);
  for (const name of LOOK) {
    const value = style?.getPropertyValue(name).trim();
    if (value) badge.style.setProperty(name, value);
  }
}

function place(layer: HTMLElement, badge: HTMLElement, card: HTMLElement) {
  const at = card.getBoundingClientRect();
  const origin = layer.getBoundingClientRect();
  badge.style.left = `${at.left - origin.left}px`;
  badge.style.top = `${at.top - origin.top - ABOVE}px`;
  badge.style.width = `${at.width}px`;
}

/** Draws, in `layer`, the badge of the card of the Home's root that has the focus, where the card
 *  is on screen, and hides the card's own while it does; the answer stops it. */
export function liftBadges(layer: HTMLElement, root: () => HTMLElement | undefined): () => void {
  const page = layer.ownerDocument;
  const view = page.defaultView;
  const badge = page.createElement("div");
  badge.className = "ds-badge-lifted";
  let card: HTMLElement | undefined;
  const follow = () => {
    if (card) place(layer, badge, card);
  };

  const drop = () => {
    card?.removeAttribute(LIFTED);
    card?.removeEventListener("transitionend", follow);
    card = undefined;
    badge.remove();
    view?.removeEventListener("scroll", follow, { capture: true });
    view?.removeEventListener("resize", follow);
  };
  const lift = (next: HTMLElement) => {
    const band = next.querySelector(":scope > .ds-new-badge-band");
    if (!band) return;
    card = next;
    badge.replaceChildren(band.cloneNode(true));
    carryLook(badge, next);
    next.setAttribute(LIFTED, "true");
    next.addEventListener("transitionend", follow);
    view?.addEventListener("scroll", follow, { capture: true, passive: true });
    view?.addEventListener("resize", follow);
    layer.append(badge);
    follow();
  };
  const into = (e: Event) => {
    const next = cardOf(e.target);
    if (next === card) return;
    drop();
    if (next && root()?.contains(next)) lift(next);
  };
  const out = (e: Event) => {
    if (!cardOf((e as FocusEvent).relatedTarget)) drop();
  };

  page.addEventListener("focusin", into);
  page.addEventListener("focusout", out);
  return () => {
    page.removeEventListener("focusin", into);
    page.removeEventListener("focusout", out);
    drop();
  };
}

/** The layer's content: a box over the whole layer where the focused card's badge goes. */
export function LiftedBadge({ root }: { root: () => HTMLElement | undefined }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    return el ? liftBadges(el, root) : undefined;
  }, [root]);
  return <div ref={layer} className="ds-badge-layer" aria-hidden="true" />;
}
