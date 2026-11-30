// Tells a row that it came within three quarters of the view's height, so a long Home mounts its
// far rows only as they come close. One observer per scrolling box the rows sit in, and one on the
// view itself, shared by every row.

const MARGIN = "75% 0px";
const byRoot = new Map<Element | null, IntersectionObserver>();
const waiting = new WeakMap<Element, () => void>();

// An observer kept for a box that left the page would keep that box alive.
function dropDetached() {
  for (const [root, observer] of byRoot) {
    if (!root || root.isConnected) continue;
    observer.disconnect();
    byRoot.delete(root);
  }
}

// The first box above the row that scrolls up and down, if any.
function scrollingBox(el: Element): Element | null {
  const view = el.ownerDocument.defaultView;
  for (let at = el.parentElement; at && at !== el.ownerDocument.body; at = at.parentElement) {
    const overflow = view?.getComputedStyle(at).overflowY ?? "";
    if (overflow === "auto" || overflow === "scroll") return at;
  }
  return null;
}

function observerFor(root: Element | null): IntersectionObserver {
  let observer = byRoot.get(root);
  if (observer) return observer;
  dropDetached();
  const made = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const heard = waiting.get(entry.target);
        if (heard) heard();
      }
    },
    { root, rootMargin: MARGIN },
  );
  byRoot.set(root, made);
  observer = made;
  return observer;
}

/** Calls `near` once, when `el` comes near the view; at once where nothing can be observed. The
 *  answer stops observing. */
export function observeNear(el: Element | null, near: () => void): () => void {
  if (!el || typeof IntersectionObserver === "undefined") {
    near();
    return () => {};
  }
  const observers = [...new Set([observerFor(scrollingBox(el)), observerFor(null)])];
  const stop = () => {
    waiting.delete(el);
    for (const observer of observers) observer.unobserve(el);
  };
  waiting.set(el, () => {
    stop();
    near();
  });
  for (const observer of observers) observer.observe(el);
  return stop;
}
