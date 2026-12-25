// Moving the focus to one of the area's cards. The row brings the card into its window first, and
// the focus is asked once the card is on the page: a row drawn again, or an area the place has not
// put back yet, draws it a moment later. Up and down go to the card in the same place of the next
// row, whatever its width.
import type { EnvironmentPort, NavigationPort } from "../../ports";

const WAIT_MS = 100;
const TRIES = 30;

interface Wanted {
  readonly shelfId: string;
  readonly appId: number;
  revealed: boolean;
}

export interface CardFocusOptions {
  readonly navigation?: NavigationPort;
  readonly timers?: EnvironmentPort["timers"];
  readonly reveals: ReadonlyMap<string, (appId: number) => boolean>;
  readonly cards: ReadonlyMap<string, readonly number[]>;
  readonly root: () => HTMLElement | undefined;
  /** The rows that draw cards, in the Home's order. */
  readonly rows: () => Iterable<string>;
}

function onPage(root: HTMLElement | undefined, wanted: Wanted): boolean {
  const rows = Array.from(root?.querySelectorAll(".ds-shelf[data-shelfid]") ?? []);
  const row = rows.find((el) => el.getAttribute("data-shelfid") === wanted.shelfId);
  return row?.querySelector(`.ds-card[data-appid="${wanted.appId}"]`)?.isConnected === true;
}

function neighbour(rows: readonly string[], shelfId: string, down: boolean): string | undefined {
  const at = rows.indexOf(shelfId);
  return at < 0 ? undefined : rows[at + (down ? 1 : -1)];
}

// The card at the same place in the next row, or its last; none in a row without cards.
function samePlace(from: readonly number[], appId: number, to: readonly number[] = []) {
  const at = Math.max(0, from.indexOf(appId));
  return to[Math.min(at, to.length - 1)];
}

const nextIn = (cards: CardFocusOptions["cards"], next: string | undefined) =>
  next === undefined ? undefined : cards.get(next);

export function cardFocus(o: CardFocusOptions) {
  let wanted: Wanted | undefined;

  function ask(w: Wanted) {
    wanted = undefined;
    o.navigation?.focusApp(w.shelfId, w.appId);
  }

  const ready = (w: Wanted, tries: number) => tries === 0 || !o.timers || onPage(o.root(), w);

  const reveal = (w: Wanted) => {
    w.revealed ||= o.reveals.get(w.shelfId)?.(w.appId) === true;
  };
  const waitOf = (tries: number) => (tries === TRIES ? 0 : WAIT_MS);

  function attempt(w: Wanted, tries: number) {
    if (wanted !== w) return;
    reveal(w);
    if (ready(w, tries)) return ask(w);
    o.timers?.set(waitOf(tries), () => attempt(w, tries - 1));
  }

  function focus(shelfId: string, appId: number) {
    const w = { shelfId, appId, revealed: false };
    wanted = w;
    attempt(w, TRIES);
  }

  return {
    focus,
    /** The focus to the row above or below; false where there is none to go to. */
    step(shelfId: string, appId: number, down: boolean): boolean {
      const next = neighbour([...o.rows()], shelfId, down);
      const target = samePlace(o.cards.get(shelfId) ?? [], appId, nextIn(o.cards, next));
      if (next === undefined || target === undefined) return false;
      focus(next, target);
      return true;
    },
  };
}
