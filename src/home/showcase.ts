// The showcase: after a wait without input, the focus walks through the shelves' cards on a timer.
// It only asks for the focus; it never presses a button.
import type { EnvironmentPort } from "../ports";

type Doc = Record<string, unknown>;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const wrap = (count: number, value: number) => (count > 0 ? value % count : 0);
const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

export interface ShowcaseOptions {
  readonly document: () => Doc | undefined;
  readonly timers: EnvironmentPort["timers"];
  readonly random: () => number;
  /** Whether a shelf's rules show it, as stored. */
  readonly shows: (shelf: Doc, smart: boolean) => boolean;
  /** How many of the shelf's cards are on screen. */
  readonly cards: (shelfId: string) => number;
  /** Asks for the focus on the shelf's card at `index`; false when there is no such card. */
  readonly focus: (shelfId: string, index: number) => boolean;
  /** The client's own screensaver shows, or the Home's page has no focus: both can end alone. */
  readonly away: () => boolean;
}

export interface Showcase {
  /** Input heard. */
  activity(): void;
  /** The document changed. */
  changed(): void;
  readonly running: () => boolean;
  stop(): void;
}

/** The shelves it visits: on, not hidden and shown, those listed only when it lists any. */
export function showcaseShelves(doc: Doc, shows: ShowcaseOptions["shows"]): string[] {
  const shelves = ((doc.shelves ?? []) as Doc[]).filter(
    (s) => s?.enabled === true && s.hidden !== true && shows(s, false),
  );
  const smart =
    doc.smartShelvesEnabled === true
      ? ((doc.smartShelves ?? []) as Doc[]).filter(
          (s) => s?.enabled !== false && s.hidden !== true && shows(s, true),
        )
      : [];
  const ids = [...shelves, ...smart].map((s) => String(s.id));
  const listed = Array.isArray(doc.showcaseShelfIds) ? (doc.showcaseShelfIds as string[]) : [];
  return listed.length === 0 ? ids : ids.filter((id) => listed.includes(id));
}

export function showcase(o: ShowcaseOptions): Showcase {
  let stopped = false;
  let running = false;
  let turn = 0;
  // The card within the current visit, from 0.
  let visit = 0;
  let lastShelf: string | undefined;
  const cursor = new Map<string, number>();
  let dwell: (() => void) | undefined;
  let wait: (() => void) | undefined;

  const on = () => o.document()?.showcaseModeEnabled === true;
  const clearDwell = () => {
    dwell?.();
    dwell = undefined;
  };
  const clearWait = () => {
    wait?.();
    wait = undefined;
  };
  const end = () => {
    if (!running) return;
    running = false;
    clearDwell();
  };

  function step() {
    if (stopped || !running) return;
    const doc = o.document();
    if (!doc || !on()) return end();
    if (o.away()) {
      end();
      arm();
      return;
    }
    const ids = showcaseShelves(doc, o.shows);
    if (ids.length === 0) return end();
    const pick =
      doc.showcaseRandomize === true ? Math.floor(o.random() * ids.length) : turn % ids.length;
    const shelfId = ids[pick] as string;
    if (shelfId !== lastShelf) {
      lastShelf = shelfId;
      visit = 0;
    }
    const pan = doc.showcasePanCards === true;
    const count = o.cards(shelfId);
    const most = pan
      ? Math.min(clamp(num(doc.showcaseCardsPerShelf, 5), 1, 20), Math.max(1, count))
      : 1;
    const index = wrap(count, (cursor.get(shelfId) ?? 0) + visit);
    const focused = o.focus(shelfId, index);
    const ms =
      visit === 0
        ? clamp(num(doc.showcaseDwellSeconds, 10), 3, 120) * 1000
        : clamp(num(doc.showcaseCardDwellSeconds, 4), 1, 60) * 1000;
    if (pan && focused && visit + 1 < most) visit += 1;
    else {
      cursor.set(shelfId, wrap(count, index + 1));
      turn = pick + 1;
      lastShelf = undefined;
    }
    dwell = o.timers.set(ms, step);
  }

  function begin() {
    wait = undefined;
    if (running || stopped || !on()) return;
    const doc = o.document() ?? {};
    if (o.away() || showcaseShelves(doc, o.shows).length === 0) return arm();
    running = true;
    turn = 0;
    visit = 0;
    lastShelf = undefined;
    step();
  }

  function arm() {
    clearWait();
    if (stopped || !on()) return;
    const doc = o.document() ?? {};
    wait = o.timers.set(clamp(num(doc.showcaseStartAfterSeconds, 60), 15, 600) * 1000, begin);
  }

  arm();
  return {
    activity() {
      if (stopped) return;
      if (running && o.document()?.showcaseStopOnInteraction !== false) end();
      arm();
    },
    changed() {
      if (stopped) return;
      if (!on()) {
        end();
        clearWait();
      } else if (!running && !wait) arm();
    },
    running: () => running,
    stop() {
      stopped = true;
      end();
      clearWait();
    },
  };
}
