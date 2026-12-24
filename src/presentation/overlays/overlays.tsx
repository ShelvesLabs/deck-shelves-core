// What opens over the Home and moves across it: the search and the shelf nav by their
// combinations, the screensaver and the showcase after a wait without input. One overlay at a
// time through the Home port, the screensaver drawing over an open search or shelf nav in theirs;
// every focus move is asked of the Navigation port.
import type {
  SearchHit,
  SearchProviderDescriptor,
  SideMenuEntry,
  SideMenuProviderDescriptor,
} from "@deck-shelves/api";
import type { ShPressButton } from "@shelveslabs/ui";
import type { ReactNode } from "react";
import { listenBindings } from "../../bindings/input";
import {
  dwellSeconds,
  type Slide,
  screensaverOn,
  screensaverPool,
  startAfterSeconds,
} from "../../home/screensaver";
import { searchLookOf } from "../../home/search";
import { showcase } from "../../home/showcase";
import { documentRows, firstShown, RECENTS_ROW, type NavRow } from "../../home/shelf-nav";
import type {
  ClientSettingsPort,
  ControllerButton,
  HomeOverlay,
  HomePort,
  InputEvent,
  InputPort,
  OverlayClosed,
  OverlayFocus,
} from "../../ports";
import type { Presentation, Reading } from "../facade";
import { openFilterDetails } from "../filters/filter-details";
import { flag } from "../home/covered";
import { rewindNavLead } from "../rewind/highlight";
import { type Screen, Surface } from "../screen";
import { Screensaver, type ScreensaverView } from "./screensaver";
import { MIN_CHARS, SearchField } from "./search";
import { ShelfNav } from "./shelf-nav";

type Doc = Record<string, unknown>;
type Kind = "search" | "nav" | "screensaver";
type Card = { readonly shelfId: string; readonly appId: number };

// Any opening locks the other out for a moment, and the same one for less.
const LOCK_MS = 600;
const AGAIN_MS = 350;
const KEYBOARD_AFTER_MS = 60;
// The overlay must be gone before the card takes the focus back, or the field wins it.
const RESTORE_AFTER_MS = 180;
const QUERY_KEPT_MS = 30_000;
const HITS = 30;
const IDLE_CHECK_MS = 1_000;
const SCREENSAVER_INPUT = ["mousemove", "mousedown", "keydown", "wheel"] as const;
const SHOWCASE_INPUT = ["keydown", "pointerdown", "wheel"] as const;

const CLOSING: ReadonlySet<string> = new Set(["L1", "R1", "B"]);

const NAME_OF: Partial<Record<ShPressButton, ControllerButton>> = {
  OK: "A",
  CANCEL: "B",
  SECONDARY: "X",
  OPTIONS: "Y",
  BUMPER_LEFT: "L1",
  BUMPER_RIGHT: "R1",
  TRIGGER_LEFT: "L2",
  TRIGGER_RIGHT: "R2",
  SELECT: "VIEW",
  START: "MENU",
  DIR_UP: "DPAD_UP",
  DIR_DOWN: "DPAD_DOWN",
  DIR_LEFT: "DPAD_LEFT",
  DIR_RIGHT: "DPAD_RIGHT",
};

/** What the overlays reach of the area. */
export interface AreaReach {
  /** The area's root, once it drew. */
  root(): HTMLElement | undefined;
  /** The area's card that holds the focus; at app 0, one that is not a game's. */
  focused(): Card | undefined;
  /** Brings a game's card into its row's window; false when the row does not have it. */
  reveal(rowId: string, appId: number): boolean;
  /** The client's recents row is on the Home, not hidden by the area. */
  recentsShown(): boolean;
  /** The client's recents row holds the focus. */
  recentsFocused(): boolean;
}

export interface HomeOverlays {
  /** A press on one of the area's cards. */
  heard(button: ShPressButton): void;
  /** The area drew its root, perhaps on another page. */
  rooted(): void;
  /** One of the plugin's overlays is open over the Home. */
  readonly covering: Reading<boolean>;
  stop(): void;
}

function reading<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    current: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: T) {
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** The presses of the area's cards, as an Input port the bindings can hear. */
function cardPresses(): InputPort & { press(name: ControllerButton): void } {
  const listeners = new Set<(event: InputEvent) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    press(name) {
      const event: InputEvent = { device: "controller", button: -1, name, pressed: true };
      for (const listener of [...listeners]) listener(event);
    },
  };
}

export function homeOverlays(
  screen: Screen,
  facade: Presentation,
  home: HomePort,
  area: AreaReach,
): HomeOverlays {
  const { environment, navigation, input, library, appEvents, clientSettings } = facade.ports;
  const covering = flag();
  if (!environment) return { heard() {}, rooted() {}, covering, stop() {} };
  const { clock, timers } = environment;
  const doc = () => (facade.document.current() ?? {}) as Doc;
  const stops: (() => void)[] = [];
  let stopped = false;
  let open: { kind: Kind; overlay: HomeOverlay } | undefined;
  let lockedUntil = Number.NEGATIVE_INFINITY;
  const openedAt: Record<"search" | "nav", number> = {
    search: Number.NEGATIVE_INFINITY,
    nav: Number.NEGATIVE_INFINITY,
  };
  let remembered: Card | undefined;
  let openedBy: InputEvent | undefined;
  let query = "";
  let kept = { query: "", at: Number.NEGATIVE_INFINITY };
  let searching = 0;

  const gameRunning = () => environment.device?.read().gameRunning === true;
  const shows = (shelf: Doc, smart: boolean) =>
    smart ? facade.rules.shows(shelf as never, false) : facade.rules.holds(shelf.visibility);
  const searchOn = () => {
    const d = doc();
    return d.enabled === true && d.contextSearchEnabled === true && d.lightModeEnabled !== true;
  };
  const navOn = () => {
    const d = doc();
    return d.enabled === true && d.lightModeEnabled !== true && d.sideNavEnabled === true;
  };

  function shut(focus?: OverlayFocus) {
    const now = open;
    open = undefined;
    covering.set(false);
    now?.overlay.close(focus);
  }

  function show(kind: Kind, content: () => ReactNode, dismissOnInput = false) {
    if (!home.overlay) return undefined;
    if (open) closeOwn(kind === "screensaver");
    let mine: HomeOverlay | undefined;
    const overlay = home.overlay({
      content: () => (
        <Surface screen={screen} surface="page">
          {content()}
        </Surface>
      ),
      dismissOnInput,
      closed(reason) {
        if (!mine || open?.overlay !== mine) return;
        open = undefined;
        covering.set(false);
        closedBy(kind, reason);
      },
    });
    if (!overlay) return undefined;
    mine = overlay;
    open = { kind, overlay };
    covering.set(true);
    return overlay;
  }

  // Closing one of ours to open another: each ends as its own close would, except that under the
  // screensaver the focus goes back only when the screensaver closes.
  function closeOwn(underSaver: boolean) {
    const kind = open?.kind;
    const prior = remembered;
    if (kind === "search") closeSearch({ restore: !underSaver });
    else if (kind === "nav") closeNav(!underSaver);
    else closeScreensaver();
    if (underSaver) remembered = prior;
  }

  function closedBy(kind: Kind, _reason: OverlayClosed) {
    if (kind === "search") endSearch(true, false);
    else if (kind === "nav") restore();
    else if (saverOpen()) saverGone();
  }

  function mayOpen(kind: "search" | "nav"): boolean {
    const now = clock.now();
    if (now < lockedUntil || now - openedAt[kind] < AGAIN_MS) return false;
    lockedUntil = now + LOCK_MS;
    openedAt[kind] = now;
    return true;
  }

  // Back to the remembered card, which its row draws first. One that is not a game's has no app
  // to ask by: the place puts the focus back on it as the overlay closes.
  function refocus(prior: Card) {
    if (!navigation || !(prior.appId > 0)) return;
    area.reveal(prior.shelfId, prior.appId);
    navigation.focusApp(prior.shelfId, prior.appId);
  }

  function restore(later = false) {
    const prior = remembered;
    remembered = undefined;
    if (!prior) return;
    if (later) timers.set(RESTORE_AFTER_MS, () => refocus(prior));
    else refocus(prior);
  }

  // The search.

  function endSearch(restoring: boolean, forget: boolean) {
    kept = forget ? { query: "", at: Number.NEGATIVE_INFINITY } : { query, at: clock.now() };
    query = "";
    searching++;
    input?.keyboard?.hide();
    if (restoring) restore(true);
    else remembered = undefined;
  }

  function closeSearch(o: { restore: boolean; forget?: boolean; focus?: OverlayFocus }) {
    if (open?.kind !== "search") return;
    // The keyboard goes while the field is still there to hide it from.
    input?.keyboard?.hide();
    shut(o.focus);
    endSearch(o.restore, o.forget === true);
  }

  async function runQuery(text: string) {
    if (text.trim().length < MIN_CHARS) return;
    const token = ++searching;
    const off = (doc().integrationsEnabled ?? {}) as Record<string, unknown>;
    const providers = facade.registrations
      .list<SearchProviderDescriptor & { id: string }>("searchProvider")
      .filter((p) => off[p.id] !== false)
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    const lists = await Promise.all(
      providers.map((p) =>
        Promise.resolve()
          .then(() => p.search(text, HITS))
          .catch(() => []),
      ),
    );
    if (token !== searching || open?.kind !== "search") return;
    const seen = new Set<string>();
    const hits: SearchHit[] = [];
    for (const list of lists)
      for (const hit of Array.isArray(list) ? list : []) {
        if (seen.has(hit.id)) continue;
        seen.add(hit.id);
        hits.push(hit);
      }
    hits.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    const first = hits[0];
    if (!first) return closeSearch({ restore: true });
    closeSearch({ restore: false, forget: true, focus: facade.search.landingOf(first) });
    timers.set(0, () => {
      try {
        first.onActivate?.();
      } catch {
        // A plugin's hit that throws lands nowhere.
      }
      // The keyboard can outlive the field.
      input?.keyboard?.hide();
    });
  }

  function openSearch() {
    if (!searchOn() || gameRunning() || open?.kind === "search" || !mayOpen("search")) return;
    const focused = area.focused();
    navigation?.closeMenus();
    const d = doc();
    const first = clock.now() - kept.at <= QUERY_KEPT_MS ? kept.query : "";
    query = first;
    const overlay = show("search", () => (
      <SearchField
        first={first}
        onEnter={d.contextSearchOnEnter === true}
        look={searchLookOf(d)}
        keyboardOn={d.contextSearchKeyboardEnabled !== false}
        keyboard={input?.keyboard}
        timers={timers}
        changed={(next) => {
          query = next;
        }}
        run={(text) => void runQuery(text)}
        close={() => closeSearch({ restore: true })}
      />
    ));
    if (!overlay) return;
    remembered = focused;
    openedBy = hearing;
    facade.usage.featureUsed("search");
    if (d.contextSearchKeyboardEnabled !== false)
      timers.set(KEYBOARD_AFTER_MS, () => {
        if (open?.overlay === overlay) input?.keyboard?.show();
      });
  }

  // Where one of the core's hits lands, once the search closed.
  function land(landing: OverlayFocus) {
    if ("row" in landing) {
      area.reveal(landing.row, landing.appId);
      timers.set(0, () => navigation?.focusApp(landing.row, landing.appId));
    } else navigation?.focusRecents?.(landing.appId);
  }
  stops.push(facade.search.subscribe(land));
  stops.push(
    facade.filterSearch.subscribe((pick) => openFilterDetails(screen, pick.list, pick.filter)),
  );

  // The shelf nav.

  // The rows the area draws, in its order, each by the shelf's title as stored.
  function shelfRows(root: HTMLElement | undefined): NavRow[] {
    if (!root || root.hidden) return [];
    const d = doc();
    const stored = [...((d.shelves ?? []) as Doc[]), ...((d.smartShelves ?? []) as Doc[])];
    const out: NavRow[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(".ds-shelf[data-shelfid]")) {
      const id = el.getAttribute("data-shelfid") as string;
      if (out.some((r) => r.id === id)) continue;
      const shelf = stored.find((s) => String(s?.id) === id);
      // A row the document does not hold, as Surprise Me's, goes by the title it draws.
      const drawn = el.querySelector(".ds-shelf-title")?.textContent?.replace(/^\+ /, "");
      const title = shelf ? shelf.title : drawn;
      out.push({ id, title: (typeof title === "string" && title.trim()) || "—" });
    }
    return out;
  }

  function navRows(): NavRow[] {
    const drawn = shelfRows(area.root());
    const rows = drawn.length > 0 ? drawn : documentRows(doc(), shows);
    if (!area.recentsShown()) return rows;
    const label = screen.texts.current()("sidenav_recents_fallback_label");
    const title = (facade.recents.inUse() && facade.recents.title()) || label;
    return [{ id: RECENTS_ROW, title }, ...rows];
  }

  function cardsOf(rowId: string): HTMLElement[] {
    const row = [
      ...(area.root()?.querySelectorAll<HTMLElement>(".ds-shelf[data-shelfid]") ?? []),
    ].find((el) => el.getAttribute("data-shelfid") === rowId);
    return row ? [...row.querySelectorAll<HTMLElement>("[data-ds-card-index]")] : [];
  }

  const appIdOf = (el: HTMLElement | undefined) => Number(el?.getAttribute("data-appid"));

  function closeNav(restoring: boolean, focus?: OverlayFocus) {
    if (open?.kind !== "nav") return;
    shut(focus);
    if (restoring) restore();
    else remembered = undefined;
  }

  function pickRow(rowId: string) {
    if (rowId === RECENTS_ROW) {
      closeNav(false, { recents: true });
      navigation?.focusRecents?.();
      return;
    }
    const first = cardsOf(rowId).find((el) => el.getAttribute("data-ds-card-index") === "0");
    const appId = appIdOf(first);
    if (!(appId > 0)) return closeNav(false);
    closeNav(false, { row: rowId, appId });
    navigation?.focusApp(rowId, appId);
  }

  function anchorOf(focused: Card | undefined): string | undefined {
    if (focused) return focused.shelfId;
    if (area.recentsFocused()) return RECENTS_ROW;
    return shelfRows(area.root())[0]?.id ?? firstShown(doc(), shows);
  }

  function openNav() {
    if (!navOn() || gameRunning() || open?.kind === "nav") return;
    const focused = area.focused();
    const anchor = anchorOf(focused);
    if (!anchor || !mayOpen("nav")) return;
    navigation?.closeMenus();
    const rows = navRows();
    const context = { shelfId: anchor, focusedAppid: focused?.appId || null };
    const providers = facade.registrations.list<SideMenuProviderDescriptor & { id: string }>(
      "sideMenuProvider",
    );
    const entries = Promise.all(
      providers.map((p) =>
        Promise.resolve()
          .then(() => p.resolve(context))
          .catch(() => [] as SideMenuEntry[]),
      ),
    ).then((lists) => lists.flatMap((list) => (Array.isArray(list) ? list : [])));
    const overlay = show("nav", () => (
      <ShelfNav
        rows={rows}
        lead={rewindNavLead(screen, () => closeNav(false))}
        current={anchor}
        entries={entries}
        timers={timers}
        pick={pickRow}
        run={(entry) => {
          try {
            void Promise.resolve(entry.onActivate()).catch(() => {});
          } catch {
            // A plugin's entry that throws closes the menu as any other.
          }
          closeNav(true);
        }}
        close={() => closeNav(true)}
      />
    ));
    if (!overlay) return;
    remembered = focused;
    facade.usage.featureUsed("sidenav");
  }

  // The screensaver.

  const view = reading<ScreensaverView>({ shown: false, slides: [], index: 0, covered: false });
  let lastInput = clock.now();
  let broken = 0;
  let building = false;
  // The place opened nothing, or there was nothing to show: no pool again before the next input.
  let refused = false;
  let stopDwell: (() => void) | undefined;

  function saverOpen() {
    return view.current().shown;
  }

  function saverGone() {
    view.set({ ...view.current(), shown: false });
    stopDwell?.();
    stopDwell = undefined;
    lastInput = clock.now();
    restore(true);
  }

  // The screensaver takes an overlay of its own, over a search or shelf nav too, which close as
  // their own close does; the press that closes it goes no further.
  function showSaver() {
    const content = () => (
      <Screensaver
        view={view as Reading<ScreensaverView>}
        document={facade.document as Reading<Doc | undefined>}
        library={library}
        environment={environment}
        exhausted={exhausted}
      />
    );
    return show("screensaver", content, true) !== undefined;
  }

  function closeScreensaver() {
    if (!saverOpen()) return;
    if (open?.kind === "screensaver") shut();
    saverGone();
  }

  function wake() {
    lastInput = clock.now();
    refused = false;
    closeScreensaver();
  }

  function exhausted() {
    const { slides, index } = view.current();
    broken += 1;
    if (broken > slides.length) return closeScreensaver();
    view.set({ ...view.current(), index: slides.length > 1 ? (index + 1) % slides.length : index });
  }

  function nextSlide() {
    broken = 0;
    const now = view.current();
    view.set({ ...now, index: (now.index + 1) % now.slides.length });
    stopDwell = timers.set(dwellSeconds(doc()) * 1000, nextSlide);
  }

  /** Whether the place opened the screensaver's overlay. */
  function openScreensaver(slides: Slide[]): boolean {
    broken = 0;
    view.set({ shown: true, slides, index: view.current().index % slides.length, covered: false });
    if (!showSaver()) {
      view.set({ ...view.current(), shown: false });
      return false;
    }
    if (slides.length > 1) stopDwell = timers.set(dwellSeconds(doc()) * 1000, nextSlide);
    return true;
  }

  const saverWanted = () => screensaverOn(doc()) && !!clientSettings && !!home.overlay;
  let stopIdle: (() => void) | undefined;

  // The check runs every second only while the screensaver is on.
  function checkIdle() {
    if (stopped || !saverWanted()) {
      stopIdle?.();
      stopIdle = undefined;
      closeScreensaver();
      return;
    }
    if (stopIdle) return;
    lastInput = clock.now();
    stopIdle = timers.set(IDLE_CHECK_MS, tick);
  }

  function tick() {
    stopIdle = undefined;
    if (stopped || !saverWanted() || !clientSettings) return checkIdle();
    stopIdle = timers.set(IDLE_CHECK_MS, tick);
    second(clientSettings);
  }

  function second(settings: ClientSettingsPort) {
    if (gameRunning()) {
      lastInput = clock.now();
      return;
    }
    if (settings.screensaverShown?.() === true) return closeScreensaver();
    idle(navigation?.menusOpen?.() === true);
  }

  // A shown screensaver follows the menus; else it starts once the wait is over.
  function idle(menus: boolean) {
    if (saverOpen()) return cover(menus);
    if (clock.now() - lastInput < startAfterSeconds(doc()) * 1000) return;
    begin(menus);
  }

  function cover(menus: boolean) {
    if (view.current().covered !== menus) view.set({ ...view.current(), covered: menus });
  }

  function begin(menus: boolean) {
    if (menus) return navigation?.closeMenus();
    if (!building && !refused) buildPool();
  }

  function buildPool() {
    building = true;
    void screensaverPool({
      document: doc(),
      resolve: (shelf) =>
        facade.preview(shelf, { smart: shelf.smart === true }).then((result) => result.ids),
      recent: library?.recent?.bind(library),
      recentsShelf: () => facade.recents.wouldShow(),
      screenshots: library?.screenshots?.bind(library),
      storeScreenshots: facade.online.screenshots,
      screenshotsAllowed: library?.screenshotsAllowed?.bind(library),
    }).then(pooled, () => {
      building = false;
    });
  }

  function pooled(slides: Slide[]) {
    building = false;
    if (stopped || saverOpen()) return;
    refused = slides.length === 0 || !openScreensaver(slides);
  }
  checkIdle();
  stops.push(facade.document.subscribe(checkIdle));
  const presses = cardPresses();
  // The press that wakes the screensaver is spent on it.
  let woke: InputEvent | undefined;
  for (const source of input ? [presses, input] : [presses])
    stops.push(
      source.subscribe((event) => {
        if (!event.pressed) return;
        woke = saverOpen() ? event : undefined;
        wake();
      }),
    );
  // The press a combination is heard on, so the search it opens does not close on that press too.
  let hearing: InputEvent | undefined;
  const unspent = (source: InputPort): InputPort => ({
    ...source,
    subscribe: (listener) =>
      source.subscribe((event) => {
        if (event === woke) return;
        hearing = event;
        listener(event);
        hearing = undefined;
      }),
  });
  if (appEvents)
    stops.push(
      appEvents.subscribe((event) => {
        if (event.kind === "active") wake();
      }),
    );

  // The combinations, from the cards' own presses and from the Input port, each on its own, after
  // the screensaver, so a press that wakes it starts none.
  const act = (action: string) => {
    if (action === "navSearch") openSearch();
    else if (action === "navSideNav") openNav();
    else return false;
    return true;
  };
  const sources: InputPort[] = input ? [presses, input] : [presses];
  for (const source of sources)
    stops.push(
      listenBindings({
        input: unspent(source),
        environment,
        document: () => facade.document.current() as Doc | undefined,
        act: (action) => !gameRunning() && act(action),
        typing: () => open?.kind === "search",
      }),
    );
  // L1, R1 and B close the search wherever the focus is, but for the press that opened it.
  function closesSearch(event: InputEvent): boolean {
    if (open?.kind !== "search" || event === openedBy || !event.pressed) return false;
    return event.device === "controller" && CLOSING.has(event.name ?? "");
  }
  if (input)
    stops.push(
      input.subscribe((event) => {
        if (closesSearch(event)) closeSearch({ restore: true });
      }),
    );

  // The showcase walks the area's own cards, so it needs the area and the Navigation port.
  const walk = navigation
    ? showcase({
        document: () => facade.document.current() as Doc | undefined,
        timers,
        random: environment.random ?? Math.random,
        shows,
        cards: (rowId) => cardsOf(rowId).length,
        focus(rowId, index) {
          const card = cardsOf(rowId).find(
            (el) => el.getAttribute("data-ds-card-index") === String(index),
          );
          const appId = appIdOf(card);
          if (!(appId > 0)) return false;
          navigation.focusApp(rowId, appId);
          return true;
        },
        away() {
          if (clientSettings?.screensaverShown?.() === true) return true;
          const page = area.root()?.ownerDocument;
          return !!page && (page.hidden || !page.hasFocus());
        },
      })
    : undefined;
  if (walk) {
    stops.push(
      () => walk.stop(),
      facade.document.subscribe(() => walk.changed()),
    );
    if (input) stops.push(input.subscribe(() => walk.activity()));
    if (appEvents)
      stops.push(
        appEvents.subscribe((event) => {
          if (event.kind === "active") walk.activity();
        }),
      );
  }

  // Input on the Home's own page, once the area drew there.
  let listened: Document | undefined;
  const onSaverInput = () => {
    lastInput = clock.now();
    closeScreensaver();
  };
  const onShowcaseInput = () => walk?.activity();
  function listenOnPage() {
    const page = area.root()?.ownerDocument;
    if (page === listened) return;
    unlistenPage();
    listened = page;
    if (!page) return;
    for (const type of SCREENSAVER_INPUT)
      page.addEventListener(type, onSaverInput, { passive: true });
    // On its window, in capture: the client handles keys there and stops them reaching the page.
    const target = page.defaultView ?? page;
    for (const type of SHOWCASE_INPUT)
      target.addEventListener(type, onShowcaseInput, { capture: true, passive: true });
  }
  function unlistenPage() {
    if (!listened) return;
    for (const type of SCREENSAVER_INPUT) listened.removeEventListener(type, onSaverInput);
    const target = listened.defaultView ?? listened;
    for (const type of SHOWCASE_INPUT) target.removeEventListener(type, onShowcaseInput, true);
    listened = undefined;
  }

  // A game starting closes the shelf nav; turning it off closes it too.
  if (environment.device)
    stops.push(
      environment.device.subscribe(() => {
        if (gameRunning() && open?.kind === "nav") closeNav(false);
      }),
    );
  stops.push(
    facade.document.subscribe(() => {
      if (open?.kind === "nav" && !navOn()) closeNav(false);
    }),
  );

  return {
    heard(button) {
      const name = NAME_OF[button];
      if (name) presses.press(name);
    },
    rooted() {
      if (!stopped) listenOnPage();
    },
    covering,
    stop() {
      if (stopped) return;
      stopped = true;
      stopIdle?.();
      stopDwell?.();
      unlistenPage();
      for (const stop of stops.splice(0)) stop();
      if (open?.kind === "search") input?.keyboard?.hide();
      shut();
    },
  };
}
