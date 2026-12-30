// Moving the focus to one of the area's cards. The row brings the card into its window first, and
// the focus is asked once the card is on the page: a row drawn again, or an area the place has not
// put back yet, draws it a moment later. A place that says the card did not take the focus is
// asked again within the same wait. Up and down go to the card the next row last had the focus on,
// or to its first game, picked again if the row's games change meanwhile; the focus stays where it
// is when that card never shows. Without the Navigation port the card's element takes the focus
// itself, as on a move along the row.
import { focusElement, type HostUiPort } from "@shelveslabs/ui";
import type { EnvironmentPort, NavigationPort } from "../../ports";

const WAIT_MS = 100;
const TRIES = 30;

interface Wanted {
  readonly shelfId: string;
  appId: number;
  /** The row's games when the card was picked. */
  ids: readonly number[] | undefined;
  /** A move from one row to the next, which is given up when its card never shows. */
  readonly step: boolean;
  revealed: boolean;
}

export interface CardFocusOptions {
  readonly navigation?: NavigationPort;
  readonly ui?: HostUiPort;
  readonly timers?: EnvironmentPort["timers"];
  readonly reveals: ReadonlyMap<string, (appId: number) => boolean>;
  readonly cards: ReadonlyMap<string, readonly number[]>;
  readonly root: () => HTMLElement | undefined;
  /** The rows that draw cards, in the Home's order. */
  readonly rows: () => Iterable<string>;
}

function cardOf(root: HTMLElement | undefined, wanted: Wanted): Element | undefined {
  const rows = Array.from(root?.querySelectorAll(".ds-shelf[data-shelfid]") ?? []);
  const row = rows.find((el) => el.getAttribute("data-shelfid") === wanted.shelfId);
  return row?.querySelector(`.ds-card[data-appid="${wanted.appId}"]`) ?? undefined;
}

const onPage = (root: HTMLElement | undefined, wanted: Wanted) =>
  cardOf(root, wanted)?.isConnected === true;

function neighbour(rows: readonly string[], shelfId: string, down: boolean): string | undefined {
  const at = rows.indexOf(shelfId);
  return at < 0 ? undefined : rows[at + (down ? 1 : -1)];
}

// The game whose card last had the focus in a row, and its place there; 0 for a card of its end.
interface Last {
  readonly appId: number;
  readonly at: number;
}

// The card to go back to: the same game, or the one that took its place when it left the row.
function backTo(ids: readonly number[], last: Last): number | undefined {
  return ids.includes(last.appId) ? last.appId : ids[Math.min(last.at, ids.length - 1)];
}

export function cardFocus(o: CardFocusOptions) {
  let wanted: Wanted | undefined;
  const lasts = new Map<string, Last>();

  // The row's card to go to; none in a row without games, or one left from a card of its end,
  // which the place goes back to by itself.
  function cardIn(row: string): number | undefined {
    const ids = o.cards.get(row) ?? [];
    const last = lasts.get(row);
    if (!last) return ids[0];
    return last.appId === 0 ? undefined : backTo(ids, last);
  }

  // A place that does not say where the focus went has done its part.
  function landed(w: Wanted): boolean {
    if (o.navigation) return o.navigation.focusApp(w.shelfId, w.appId) !== false;
    return o.ui !== undefined && focusElement(o.ui, cardOf(o.root(), w));
  }

  const ready = (w: Wanted, last: boolean) => !o.timers || (last && !w.step) || onPage(o.root(), w);

  // Picks the card anew once the row's games changed, and has it brought into the window again.
  function pick(w: Wanted) {
    const ids = o.cards.get(w.shelfId);
    if (!w.step || !ids || ids === w.ids) return;
    w.ids = ids;
    w.appId = cardIn(w.shelfId) ?? w.appId;
    w.revealed = false;
  }

  const reveal = (w: Wanted) => {
    w.revealed ||= o.reveals.get(w.shelfId)?.(w.appId) === true;
  };
  const waitOf = (tries: number) => (tries === TRIES ? 0 : WAIT_MS);

  function attempt(w: Wanted, tries: number) {
    if (wanted !== w) return;
    pick(w);
    reveal(w);
    if (!ready(w, tries === 0) || !landed(w)) again(w, tries);
  }

  function again(w: Wanted, tries: number) {
    if (tries > 0) o.timers?.set(waitOf(tries), () => attempt(w, tries - 1));
  }

  function want(shelfId: string, appId: number, step: boolean) {
    const w = { shelfId, appId, ids: o.cards.get(shelfId), step, revealed: false };
    wanted = w;
    attempt(w, TRIES);
  }

  return {
    focus: (shelfId: string, appId: number) => want(shelfId, appId, false),
    /** A card of the row took the focus; without an app, one that is not a game's. */
    entered(shelfId: string, appId = 0): void {
      const at = (o.cards.get(shelfId) ?? []).indexOf(appId);
      lasts.set(shelfId, { appId, at: Math.max(0, at) });
    },
    /** The focus to the row above or below; false where there is none to go to. */
    step(shelfId: string, down: boolean): boolean {
      const next = neighbour([...o.rows()], shelfId, down);
      const target = next === undefined ? undefined : cardIn(next);
      if (next === undefined || target === undefined) return false;
      want(next, target, true);
      return true;
    },
  };
}
