// Tells a row that it came within three quarters of the view's height, so a long Home mounts its
// far rows only as they come close. The view that counts is the box the rows scroll in: the place
// may draw the area before it puts it in that box, so a row found outside one looks for it again
// once it is laid out. Observers come from the row's own window, one per box, shared by every row.

const MARGIN = "75% 0px";
const byRoot = new Map<Element | Document, IntersectionObserver>();
const waiting = new WeakMap<Element, () => void>();
const sizedBy = new WeakMap<object, ResizeObserver>();
const laidOut = new WeakMap<Element, () => void>();

type View = {
  IntersectionObserver: typeof IntersectionObserver;
  ResizeObserver?: typeof ResizeObserver;
};

// The row's own window: the global one belongs to whichever document runs the script.
function viewOf(el: Element): View | undefined {
  const own = el.ownerDocument.defaultView as View | null;
  if (own?.IntersectionObserver) return own;
  return typeof IntersectionObserver === "undefined" ? undefined : { IntersectionObserver };
}

// An observer kept for a box that left the page would keep that box alive.
function dropDetached() {
  for (const [root, observer] of byRoot) {
    if (root.isConnected) continue;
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

function heardNear(entries: IntersectionObserverEntry[]) {
  for (const entry of entries) if (entry.isIntersecting) waiting.get(entry.target)?.();
}

function observerFor(view: View, root: Element | null, key: Element | Document) {
  const kept = byRoot.get(key);
  if (kept) return kept;
  dropDetached();
  const made = new view.IntersectionObserver(heardNear, { root, rootMargin: MARGIN });
  byRoot.set(key, made);
  return made;
}

function heardSize(entries: ResizeObserverEntry[]) {
  for (const entry of entries) if (entry.contentRect.height > 0) laidOut.get(entry.target)?.();
}

// Calls `heard` each time the row gets a size; nothing where the window cannot tell.
function onLaidOut(view: View, el: Element, heard: () => void): () => void {
  if (!view.ResizeObserver) return () => {};
  let observer = sizedBy.get(view);
  if (!observer) {
    observer = new view.ResizeObserver(heardSize);
    sizedBy.set(view, observer);
  }
  const sized = observer;
  laidOut.set(el, heard);
  sized.observe(el);
  return () => {
    laidOut.delete(el);
    sized.unobserve(el);
  };
}

/** Calls `near` once, when `el` comes near the view; at once where nothing can be observed. The
 *  answer stops observing. */
export function observeNear(el: Element | null, near: () => void): () => void {
  const view = el ? viewOf(el) : undefined;
  if (!el || !view) {
    near();
    return () => {};
  }
  const observing = new Set<IntersectionObserver>();
  const observeBy = (observer: IntersectionObserver) => {
    if (!observing.has(observer)) observer.observe(el);
    observing.add(observer);
  };
  let unsized = () => {};
  const stop = () => {
    waiting.delete(el);
    unsized();
    for (const observer of observing) observer.unobserve(el);
  };
  const lookForBox = () => {
    const box = scrollingBox(el);
    if (!box) return;
    unsized();
    observeBy(observerFor(view, box, box));
  };
  waiting.set(el, () => {
    stop();
    near();
  });
  observeBy(observerFor(view, null, el.ownerDocument));
  if (scrollingBox(el)) lookForBox();
  else unsized = onLaidOut(view, el, lookForBox);
  return stop;
}
