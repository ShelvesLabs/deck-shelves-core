// The placed Home outside the area's own drawing: the area mounted through the Home port once Safe
// Mode is known, mounted again after its failure is cleared, the client's blocks it hides, the
// focus it asks for, the boots it records and the menus of its cards.
import type { GameLists } from "../../game-lists/lists";
import type { AppMenuContext, HomeAreaHandle, HomeBlock, HomePort } from "../../ports";
import type { Presentation } from "../facade";
import { type Screen, Surface } from "../screen";
import { type HomeRows, HomeRowsContext, RowMenusContext, type RowMenus } from "../shelf/row";
import { homeOverlays } from "../overlays/overlays";
import { HomeArea, plainHiding, shelfShown } from "./area";
import {
  cardEntries,
  type HomeState,
  libraryEntries,
  type MenuCard,
  openOwnMenu,
  refocusing,
} from "./menu";
import { homeTracker } from "./tracker";
import { CARD_ACTIONS } from "../../bindings/bindings";
import { listenBindings } from "../../bindings/input";
import { CardActionsContext, cardActions } from "../shelf/actions";
import { type CardAction, cardButtons } from "../shelf/look";

// biome-ignore lint/suspicious/noExplicitAny: the document's shapes are validated by its reader
type Doc = Record<string, any>;

function blockKeeper(home: HomePort) {
  const held = new Map<HomeBlock, () => void>();
  return {
    want(block: HomeBlock, hidden: boolean) {
      if (hidden === held.has(block) || !home.hideNative) return;
      if (hidden) held.set(block, home.hideNative(block));
      else {
        held.get(block)?.();
        held.delete(block);
      }
    },
    release() {
      for (const show of held.values()) show();
      held.clear();
    },
  };
}

/** Mounts the area through the Home port outside Safe Mode; the answer takes everything back. */
export function mountHome(home: HomePort, screen: Screen, facade: Presentation): () => void {
  const { library, navigation, appMenu } = facade.ports;
  const doc = () => (facade.document.current() ?? {}) as Doc;
  const stops: (() => void)[] = [];
  const blocks = blockKeeper(home);
  let area: HomeAreaHandle | undefined;
  let ended = false;
  let lists: GameLists | undefined;
  let hidingRecents = false;
  let wasOn = doc().enabled === true;
  void facade.gameLists.then((made) => {
    lists = made;
  });

  const tracker = homeTracker({
    changed: () => settle(),
    completed: () => facade.safeMode.completed(),
    askFirstFocus(plain, first) {
      if (tracker.view().holding) return;
      if (!plain) navigation?.focusRecents?.();
      else if (first) navigation?.focusRow(first);
    },
    rooted: () => overlays?.rooted(),
  });
  // The overlays come with the area, outside Safe Mode.
  let overlays: ReturnType<typeof homeOverlays> | undefined;
  const reveals = new Map<string, (appId: number) => boolean>();
  const rows: HomeRows = { heard: (button) => overlays?.heard(button), reveals };
  const state: HomeState = {
    shown() {
      const shown = new Set(tracker.view().drawn);
      const inRecents = facade.recents.shelf();
      if (inRecents) shown.add(inRecents);
      return shown;
    },
    lists: () => lists,
    refocus: (shelfId, appId) => navigation?.focusApp(shelfId, appId),
  };
  const held = cardActions();
  const { input, environment } = facade.ports;
  if (input && environment)
    stops.push(
      listenBindings({
        input,
        environment,
        document: doc,
        act(action) {
          const view = tracker.view();
          if (!(CARD_ACTIONS as readonly string[]).includes(action) || !view.holding) return false;
          // A single button the card's own presses name reaches the card already.
          if (cardButtons(doc())[action as CardAction]) return false;
          const focus = view.lastFocus;
          const run = focus && held.of(focus.shelfId, focus.appId)?.[action as CardAction];
          run?.();
          return !!run;
        },
      }),
    );
  // The card the place's app menu was last opened for, so its entries are the card's.
  let opened: MenuCard | undefined;
  const menus: RowMenus = {
    card(shelfId, appId, index) {
      const card = { shelfId, appId, index };
      if (appMenu?.openForCard) {
        opened = card;
        appMenu.openForCard(appId, shelfId, index);
        return;
      }
      const name = library?.apps().find((a) => a.appId === appId)?.name;
      const title = name ?? screen.texts.current()("card_options");
      openOwnMenu(screen, title, refocusing(cardEntries(screen, state, card), state, card));
    },
    shelf(shelfId, title) {
      const entries = cardEntries(screen, state, { shelfId, appId: 0, index: -1 });
      openOwnMenu(screen, title.trim() || screen.texts.current()("card_options"), entries);
    },
  };

  function settle() {
    if (ended) return;
    const d = doc();
    const view = tracker.view();
    const on = d.enabled === true;
    const anyShown = shelfShown(d) || facade.home.smartShown().size > 0;
    // With "Use shelf as Recents" on the row is filled, not hidden.
    const failed = facade.mounts.failure("recents") !== undefined || facade.recents.blocked();
    hidingRecents = !!area && on && plainHiding(d, failed) && anyShown && view.shows && view.games;
    blocks.want("recents", hidingRecents);
    blocks.want("tabs", !!area && on && d.hideHomeTabs === true);
    if (wasOn && !on && area) navigation?.focusRecents?.();
    wasOn = on;
  }

  let mounts = 0;
  function mount() {
    if (area || ended) return;
    if (mounts++ > 0) facade.measures.remounted();
    const began = environment?.clock.now() ?? 0;
    let asked = false;
    const handle = home.mount(
      () => {
        if (!asked) {
          asked = true;
          facade.safeMode.started();
        }
        return (
          <Surface screen={screen} surface="page" dialogs>
            <RowMenusContext.Provider value={menus}>
              <CardActionsContext.Provider value={held}>
                <HomeRowsContext.Provider value={rows}>
                  <HomeArea tracker={tracker} />
                </HomeRowsContext.Provider>
              </CardActionsContext.Provider>
            </RowMenusContext.Provider>
          </Surface>
        );
      },
      (detail) => facade.mounts.report("home", true, detail),
    );
    area = handle;
    let shown = false;
    const show = () => {
      if (shown || area !== handle || !facade.document.current() || library?.loaded === false)
        return;
      shown = true;
      handle.ready();
      const rows = facade.home.current();
      const cards = rows.reduce(
        (total, r) => total + (facade.shelf(r.id).current()?.ids.length ?? 0),
        0,
      );
      facade.measures.mounted((environment?.clock.now() ?? 0) - began, cards, rows.length);
    };
    stops.push(facade.document.subscribe(show));
    if (library) stops.push(library.subscribe(show));
    show();
    settle();
  }

  function unmount() {
    area?.remove();
    area = undefined;
    settle();
  }

  void facade.safeMode.ready.then(() => {
    if (ended || facade.safeMode.current()) return;
    stops.push(
      facade.document.subscribe(settle),
      facade.home.subscribe(settle),
      facade.recents.subscribe(settle),
      facade.mounts.subscribe(() => {
        if (facade.mounts.failure("home") !== undefined) unmount();
        else mount();
      }),
    );
    if (home.subscribeRebuilt)
      stops.push(
        home.subscribeRebuilt(() => {
          const last = tracker.view().lastFocus;
          if (last) navigation?.focusApp(last.shelfId, last.appId);
        }),
      );
    if (appMenu?.entries)
      stops.push(
        appMenu.entries((context: AppMenuContext) => {
          const card = context.card
            ? { ...context.card, appId: context.appId }
            : opened?.appId === context.appId
              ? opened
              : undefined;
          return card
            ? refocusing(cardEntries(screen, state, card), state, card)
            : libraryEntries(screen, state, context.appId);
        }),
      );
    if (facade.mounts.failure("home") === undefined) mount();
    const made = homeOverlays(screen, facade, home, {
      root: () => tracker.root(),
      focused: () => (tracker.view().holding ? tracker.view().lastFocus : undefined),
      reveal: (rowId, appId) => reveals.get(rowId)?.(appId) ?? false,
      recentsShown: () => !hidingRecents,
    });
    overlays = made;
    made.rooted();
    stops.push(() => made.stop());
  });

  return () => {
    ended = true;
    for (const stop of stops.splice(0)) stop();
    blocks.release();
    area?.remove();
    area = undefined;
  };
}
