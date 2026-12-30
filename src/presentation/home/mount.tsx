// The placed Home outside the area's own drawing: the area mounted through the Home port once Safe
// Mode is known or left, mounted again after its failure is cleared, the client's blocks it hides, the
// focus it asks for, the boots it records and the menus of its cards.
import type { ShPress } from "@shelveslabs/ui";
import type { GameLists } from "../../game-lists/lists";
import type {
  AppMenuContext,
  HomeAreaHandle,
  HomeBlock,
  HomePort,
  NavigationPort,
} from "../../ports";
import type { Presentation } from "../facade";
import { FailWhen, type Screen, Surface } from "../screen";
import { type HomeRows, HomeRowsContext, RowMenusContext, type RowMenus } from "../shelf/row";
import { homeOverlays } from "../overlays/overlays";
import { RewindNotice } from "../rewind/highlight";
import { focusAbove, HomeArea, plainHiding, shelfShown } from "./area";
import { anyOf, flag, inGame } from "./covered";
import {
  cardEntries,
  type HomeState,
  libraryEntries,
  type MenuCard,
  openOwnMenu,
  refocusing,
} from "./menu";
import { cardFocus } from "./focus";
import { type FocusTarget, focusAfterLeaving } from "./leaving";
import { homeTracker, returnTo } from "./tracker";
import {
  type ButtonPresses,
  buttonPresses,
  cardActionAt,
  listenBindings,
} from "../../bindings/input";
import { CardActionsContext, cardActions } from "../shelf/actions";
import { LiftedBadge } from "../shelf/lifted-badge";
import { type CardAction, cardActionOf, cardButtons, nameOfButton } from "../shelf/look";
import type { Stored } from "../../settings/values";

const TEXT_FIELD = "input, textarea, [contenteditable]";

// The card's action a press on it completes by a combination, and whether the Input port told the
// press first. A single button's action is the card's to run.
function combined(doc: Stored, press: ShPress, presses: ButtonPresses, now: number) {
  const name = press.repeat ? undefined : nameOfButton(press.button);
  if (!name) return undefined;
  const taken = presses.take(name, now, "card");
  const own = cardActionOf(cardActionAt(doc, name, now, taken));
  return own && !cardButtons(doc)[own] ? { own, told: taken.told } : undefined;
}

// Asks the focus for a card, a row, or the client's recents row without either.
function focusOn(navigation: NavigationPort | undefined, target: FocusTarget | undefined) {
  if (!target) navigation?.focusRecents?.();
  else if (target.appId === undefined) navigation?.focusRow(target.row);
  else navigation?.focusApp(target.row, target.appId);
}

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

// Which card's menu is open, for its row to keep it mounted. The place opens its own menu without
// saying when it closes: the card is let go as the focus comes back to a card of the Home.
function menuHolder(holds: HomeRows["holds"]) {
  let row: string | undefined;
  const release = () => {
    if (row !== undefined) holds.get(row)?.();
    row = undefined;
  };
  return {
    release,
    hold(shelfId: string, appId: number) {
      release();
      row = shelfId;
      holds.get(shelfId)?.(appId);
    },
  };
}

/** Mounts the area through the Home port outside Safe Mode; the answer takes everything back. */
export function mountHome(home: HomePort, screen: Screen, facade: Presentation): () => void {
  const { library, navigation, appMenu } = facade.ports;
  const doc = () => (facade.document.current() ?? {}) as Stored;
  const stops: (() => void)[] = [];
  const blocks = blockKeeper(home);
  let area: HomeAreaHandle | undefined;
  let top: HomeAreaHandle | undefined;
  let lifted: HomeAreaHandle | undefined;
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
    holding: (card) =>
      facade.focusedCard.set(card ? { appid: card.appId, shelfId: card.shelfId } : null),
  });
  // The overlays come with the area, outside Safe Mode.
  let overlays: ReturnType<typeof homeOverlays> | undefined;
  const reveals = new Map<string, (appId: number) => boolean>();
  const cards = new Map<string, readonly number[]>();
  const focuser = cardFocus({
    navigation,
    ui: screen.ui,
    timers: facade.ports.environment?.timers,
    reveals,
    cards,
    root: () => tracker.root(),
    rows: () => tracker.view().drawn,
  });
  const holds: HomeRows["holds"] = new Map();
  const menuCard = menuHolder(holds);
  const rows: HomeRows = {
    heard: (button) => overlays?.heard(button),
    reveals,
    holds,
    cards,
    entered(shelfId, appId) {
      menuCard.release();
      focuser.entered(shelfId, appId);
    },
    step: focuser.step,
  };
  const focusCard = focuser.focus;
  const homeRoot = () => tracker.root();
  // The lifted badge hides while anything lies over the Home.
  const ownCover = flag();
  const covered = anyOf([home.covered, inGame(facade.ports.environment?.device), ownCover]);
  const refocusLast = () => {
    const root = tracker.root();
    const inside = root?.contains(root.ownerDocument.activeElement) === true;
    const last = returnTo(tracker.view(), inside);
    if (last) focusCard(last.shelfId, last.appId);
  };
  const state: HomeState = {
    shown() {
      const shown = new Set(tracker.view().drawn);
      const inRecents = facade.recents.shelf();
      if (inRecents) shown.add(inRecents);
      return shown;
    },
    lists: () => lists,
    refocus: focusCard,
    replace(card, rowGoes) {
      const rows = [...tracker.view().drawn];
      const cardsOf = (row: string) => facade.shelf(row).current()?.ids ?? [];
      focusOn(navigation, focusAfterLeaving(card, rowGoes, rows, cardsOf));
    },
  };
  const { input, environment } = facade.ports;
  const presses = buttonPresses();
  // A place can leave the presses on a card to it, or tell them to the Input port too.
  const held = cardActions((press) => {
    const found = environment && combined(doc(), press, presses, environment.clock.now());
    if (found && !found.told) runOnFocused(found.own);
    return !!found;
  });
  function runOnFocused(own: CardAction) {
    const { held: focus } = tracker.view();
    const run = focus && held.of(focus.shelfId, focus.appId)?.[own];
    run?.();
    return !!run;
  }
  if (input && environment)
    stops.push(
      listenBindings({
        input,
        environment,
        document: doc,
        presses,
        typing: () => tracker.root()?.ownerDocument.activeElement?.matches(TEXT_FIELD) === true,
        act(action, device) {
          const own = cardActionOf(action);
          if (!own || !tracker.view().held) return false;
          // A single button the card's own presses name reaches the card already.
          if (device === "controller" && cardButtons(doc())[own]) return true;
          return runOnFocused(own);
        },
      }),
    );
  // The card the place's app menu was last opened for, so its entries are the card's.
  let opened: MenuCard | undefined;
  const menus: RowMenus = {
    card(shelfId, appId, index) {
      const card = { shelfId, appId, index };
      opened = card;
      menuCard.hold(shelfId, appId);
      if (appMenu?.openForCard && appMenu.openForCard(appId, shelfId, index) !== false) return;
      opened = undefined;
      const name = library?.apps().find((a) => a.appId === appId)?.name;
      const title = name ?? screen.texts.current()("card_options");
      const entries = refocusing(cardEntries(screen, state, card), state, card);
      openOwnMenu(screen, title, entries, menuCard.release);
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
                  <FailWhen place="home">
                    <HomeArea tracker={tracker} notice={!home.mountTop} />
                  </FailWhen>
                </HomeRowsContext.Provider>
              </CardActionsContext.Provider>
            </RowMenusContext.Provider>
          </Surface>
        );
      },
      (detail) => facade.mounts.report("home", true, detail),
    );
    area = handle;
    mountTop();
    mountLifted();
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
      const ms = (environment?.clock.now() ?? 0) - began;
      facade.measures.mounted(ms, cards, rows.length);
      facade.logger.debug("home: the shelves are drawn", {
        shelves: rows.length,
        cards,
        ms,
        again: mounts > 1,
      });
    };
    stops.push(facade.document.subscribe(show));
    if (library) stops.push(library.subscribe(show));
    show();
    settle();
  }

  // The focused card's badge over the client's focus ring, where the place has a layer above it.
  function mountLifted() {
    lifted = home.aboveFocus?.(
      () => (
        <Surface screen={screen} surface="page">
          <LiftedBadge root={homeRoot} covered={covered} />
        </Surface>
      ),
      (detail) =>
        facade.logger.warn("home: the layer over the focus ring could not be drawn", { detail }),
    );
    lifted?.ready();
  }

  // The recap's card at the top of the Home, where the place has a top of its own.
  function mountTop() {
    top = home.mountTop?.(
      () => (
        <Surface screen={screen} surface="page">
          <div data-ds-top="">
            <RewindNotice />
          </div>
        </Surface>
      ),
      (detail) => facade.logger.warn("home: the top of the Home could not be drawn", { detail }),
    );
    top?.ready();
  }

  function unmount() {
    if (area) facade.logger.debug("home: the shelves left the Home");
    area?.remove();
    area = undefined;
    top?.remove();
    top = undefined;
    lifted?.remove();
    lifted = undefined;
    facade.focusedCard.set(null);
    settle();
  }

  const remount = () => {
    if (facade.mounts.failure("home") !== undefined) unmount();
    else mount();
  };

  // The card the place's app menu is for: the one it names, else the card it was last opened for.
  const cardOf = (context: AppMenuContext): MenuCard | undefined =>
    context.card
      ? { ...context.card, appId: context.appId }
      : opened?.appId === context.appId
        ? opened
        : undefined;

  function entriesFor(context: AppMenuContext) {
    const card = cardOf(context);
    return card
      ? refocusing(cardEntries(screen, state, card), state, card)
      : libraryEntries(screen, state, context.appId);
  }

  function follow() {
    stops.push(
      facade.document.subscribe(settle),
      facade.home.subscribe(settle),
      facade.recents.subscribe(settle),
      facade.mounts.subscribe(remount),
    );
    if (home.subscribeRebuilt) stops.push(home.subscribeRebuilt(refocusLast));
    if (appMenu?.entries) stops.push(appMenu.entries(entriesFor));
  }

  function startOverlays() {
    const made = homeOverlays(screen, facade, home, {
      root: () => tracker.root(),
      focused: () => tracker.view().held,
      reveal: (rowId, appId) => reveals.get(rowId)?.(appId) ?? false,
      recentsShown: () => !hidingRecents,
      recentsFocused: () => !hidingRecents && focusAbove(tracker.root()),
    });
    overlays = made;
    made.rooted();
    stops.push(made.covering.subscribe(() => ownCover.set(made.covering.current())));
    stops.push(() => made.stop());
  }

  // Outside Safe Mode at once; in it, once the user leaves it, in this same activation.
  let begun = false;
  function begin() {
    if (begun || ended || facade.safeMode.current()) return;
    begun = true;
    follow();
    if (facade.mounts.failure("home") === undefined) mount();
    startOverlays();
  }
  void facade.safeMode.ready.then(() => {
    if (ended) return;
    stops.push(facade.safeMode.subscribe(begin));
    begin();
  });

  return () => {
    ended = true;
    for (const stop of stops.splice(0)) stop();
    blocks.release();
    area?.remove();
    area = undefined;
    top?.remove();
    top = undefined;
    lifted?.remove();
    lifted = undefined;
    facade.focusedCard.set(null);
  };
}
