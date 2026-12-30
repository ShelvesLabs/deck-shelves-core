// What the area tells the rest of the Home while it is drawn: whether it shows, whether a row has
// games, which rows draw cards, the first visible row and the card that last took the focus.
export interface HomeTracker {
  drew(shows: boolean, games: boolean, drawn: readonly string[], first: string | undefined): void;
  /** The area drew once. */
  completed(): void;
  /** Asks for the first focus: the first visible row's under plain hiding, else the recents row's. */
  askFirstFocus(plain: boolean, first: string | undefined): void;
  /** A card of the row took the focus; at app 0, one that is not a game's. */
  focused(shelfId: string, appId: number): void;
  /** The focus went out of the area, `elsewhere` when to another block of the Home. */
  left(elsewhere?: boolean): void;
  /** The area's root element, as it draws. */
  rooted(root: HTMLElement | null): void;
}

export interface HomeView {
  readonly shows: boolean;
  readonly games: boolean;
  readonly drawn: ReadonlySet<string>;
  readonly first?: string;
  readonly lastFocus?: { readonly shelfId: string; readonly appId: number };
  /** The card that holds the focus; at app 0, one that is not a game's. */
  readonly held?: { readonly shelfId: string; readonly appId: number };
  /** The card that held the focus when it last went out of the area. */
  readonly leftFrom?: { readonly shelfId: string; readonly appId: number };
  /** The focus came to a game's card and is still in the area. */
  readonly holding: boolean;
  /** The focus last went from the area to another block of the Home. */
  readonly elsewhere?: boolean;
}

// Back to the card the focus left the area from as the client draws its Home again, or to the one
// that holds it; none when it went to another block of the Home, which the client gives it back.
export function returnTo(view: HomeView, inside: boolean): HomeView["lastFocus"] {
  if (inside) return view.lastFocus;
  if (view.elsewhere) return undefined;
  return view.leftFrom ?? view.lastFocus;
}

export function homeTracker(hooks: {
  readonly changed: () => void;
  readonly completed: () => void;
  readonly askFirstFocus: (plain: boolean, first: string | undefined) => void;
  readonly rooted?: () => void;
  /** Hears the game's card that holds the focus, and none once the focus goes to another card or
   *  leaves the area. */
  readonly holding?: (card: HomeView["lastFocus"]) => void;
}): HomeTracker & { view(): HomeView; root(): HTMLElement | undefined } {
  let view: HomeView = { shows: false, games: false, drawn: new Set(), holding: false };
  let said = "";
  let root: HTMLElement | undefined;
  return {
    view: () => view,
    root: () => root,
    rooted(next) {
      if ((next ?? undefined) === root) return;
      root = next ?? undefined;
      hooks.rooted?.();
    },
    drew(shows, games, drawn, first) {
      const now = JSON.stringify([shows, games, drawn, first ?? null]);
      if (now === said) return;
      said = now;
      view = { ...view, shows, games, drawn: new Set(drawn), first };
      hooks.changed();
    },
    completed: () => hooks.completed(),
    askFirstFocus: (plain, first) => hooks.askFirstFocus(plain, first),
    focused(shelfId, appId) {
      const held = { shelfId, appId };
      if (!(appId > 0)) {
        view = { ...view, held };
        hooks.holding?.(undefined);
        return;
      }
      view = { ...view, held, lastFocus: held, holding: true, elsewhere: false };
      hooks.holding?.(held);
    },
    left(elsewhere = false) {
      const leftFrom = view.holding ? view.lastFocus : view.leftFrom;
      view = { ...view, held: undefined, holding: false, leftFrom, elsewhere };
      hooks.holding?.(undefined);
    },
  };
}
