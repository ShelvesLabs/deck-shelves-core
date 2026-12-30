// The game menu's entries as data: a card's (its game, then its shelf) and the library's (adding the
// game to a shelf, taking it out, the lists). The place draws them in the client's app menu; where
// it cannot open that menu for a card, the core draws its own with the same entries.
import {
  ShButton,
  ShButtonSet,
  type ShMenuAction,
  ShModal,
  ShProvider,
  ShTextField,
  useShActionMenu,
} from "@shelveslabs/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { GameLists, ListId } from "../../game-lists/lists";
import type { AppMenuEntry } from "../../ports";
import { isOnlineSource } from "../../settings/sources";
import { confirmAction, confirmDelete } from "../dialogs";
import { levelDraws } from "../../settings/controls";
import { kindOf, openEditor } from "../editor/open";
import { PLUGIN_ID, SCREEN_CSS, type Screen, useScreen, useTexts } from "../screen";
import { collapsedRows } from "../shelf/collapsed";
import { recommendationEntries, SNOOZE_ENTRIES, whyHereEntry } from "./recommendation-entries";
import type { Stored } from "../../settings/values";

/** What the Home tells the menus: the rows it draws, the lists once they are in. */
export interface HomeState {
  /** The rows the area draws with cards, and the shelf in the recents row. */
  shown(): ReadonlySet<string>;
  lists(): GameLists | undefined;
  /** Puts the focus back on the card a menu opened from. */
  refocus(shelfId: string, appId: number): void;
  /** Puts the focus where that card was, once it leaves the Home, with its row or alone. */
  replace(card: MenuCard, rowGoes: boolean): void;
}

export interface MenuCard {
  readonly shelfId: string;
  readonly appId: number;
  readonly index: number;
}

const MANUAL_CAP = 50;
const checked = (on: boolean, label: string) => (on ? `✓ ${label}` : label);
const rowsOf = (doc: Stored, list: string): Stored[] => (Array.isArray(doc[list]) ? doc[list] : []);
const manualOf = (shelf: Stored): number[] =>
  Array.isArray(shelf.manualOrder) ? (shelf.manualOrder as number[]) : [];

function canTake(shelf: Stored, appId: number): boolean {
  const manual = manualOf(shelf);
  const cap = Math.min(typeof shelf.limit === "number" ? shelf.limit : MANUAL_CAP, MANUAL_CAP);
  return !manual.includes(appId) && manual.length < cap;
}

function sub(id: string, label: string, children: AppMenuEntry[]): AppMenuEntry[] {
  return children.length ? [{ id, label, children }] : [];
}

// A shelf, setting or profile that names the list.
function mentions(doc: Stored, id: string): boolean {
  const text = JSON.stringify([doc.shelves, doc.smartShelves, doc.savedFilters, doc.profiles]);
  return text.includes(`"${id}"`);
}

const LISTS: readonly {
  readonly id: ListId;
  readonly entry: string;
  readonly label: string;
  readonly add: (lists: GameLists, appId: number) => unknown;
  readonly remove: (lists: GameLists, appId: number) => unknown;
}[] = [
  {
    id: "pinned_games",
    entry: "ds-list-pinned",
    label: "source_v3_pinned",
    add: (l, a) => l.pin(a),
    remove: (l, a) => l.unpin(a),
  },
  {
    id: "session_queue_source",
    entry: "ds-list-session",
    label: "source_v3_session_queue",
    add: (l, a) => l.queueForSession(a),
    remove: (l, a) => l.unqueueForSession(a),
  },
  {
    id: "temporary_queue_source",
    entry: "ds-list-temp",
    label: "source_v3_temporary_queue",
    add: (l, a) => l.queue(a),
    remove: (l, a) => l.unqueue(a),
  },
];

function listEntries(screen: Screen, home: HomeState, appId: number): AppMenuEntry[] {
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  const lists = home.lists();
  const t = screen.texts.current();
  if (!lists || appId <= 0) return [];
  const out: AppMenuEntry[] = LISTS.filter((l) => mentions(doc, l.id)).map((l) => {
    const holds = lists.list(l.id)?.includes(appId) === true;
    return {
      id: l.entry,
      label: checked(holds, t(l.label)),
      onSelect: () => void (holds ? l.remove(lists, appId) : l.add(lists, appId)),
    };
  });
  if (mentions(doc, "customTags")) {
    const count = lists.tagsOf(appId).length;
    out.push({
      id: "ds-list-tags",
      label: `${t("menu_edit_tags")}${count ? ` (${count})` : ""}`,
      onSelect: () => openTags(screen, lists, appId),
    });
  }
  return out;
}

function addRemove(screen: Screen, shelves: Stored[], appId: number, prefix: string) {
  const { commands } = screen.facade;
  const t = screen.texts.current();
  const label = (s: Stored) => String(s.title ?? s.id);
  return [
    ...sub(
      `${prefix}add-shelf`,
      t("menu_add_to_shelf"),
      shelves
        .filter((s) => canTake(s, appId))
        .map((s) => ({
          id: `${prefix}add-${s.id}`,
          label: label(s),
          onSelect: () => void commands.addGame(String(s.id), appId),
        })),
    ),
    ...sub(
      `${prefix}remove-shelf`,
      t("menu_remove_from_shelf"),
      shelves
        .filter((s) => manualOf(s).includes(appId))
        .map((s) => ({
          id: `${prefix}rm-${s.id}`,
          label: label(s),
          onSelect: () => void commands.removeGame(String(s.id), appId),
        })),
    ),
  ];
}

/** The entries every app's menu gets. */
export function libraryEntries(screen: Screen, home: HomeState, appId: number): AppMenuEntry[] {
  const doc = screen.facade.document.current() as Stored | undefined;
  if (!doc || appId <= 0) return [];
  const smart = rowsOf(doc, "smartShelves").filter(
    (s) => s.sort === "manual" || manualOf(s).length > 0,
  );
  const shelves = [...rowsOf(doc, "shelves"), ...smart];
  const t = screen.texts.current();
  return [
    ...addRemove(screen, shelves, appId, "ds-lib-"),
    ...sub("ds-lib-lists", t("menu_lists"), listEntries(screen, home, appId)),
  ];
}

const DISPLAY: readonly (readonly [string, string, string])[] = [
  ["hideShelfTitle", "ds-d-title", "hide_shelf_title"],
  ["hideGameNames", "ds-d-names", "hide_game_name"],
  ["hideStatusLine", "ds-d-status", "hide_status_line"],
  ["hideNewBadge", "ds-d-badge", "hide_new_badge"],
  ["hideDiscountBadge", "ds-d-discount", "hide_discount_badge"],
  ["hideCompatIcons", "ds-d-compat", "hide_compat_icons"],
  ["hideInstallIndicator", "ds-d-install", "hide_install_indicator"],
  ["hideSeeMore", "ds-d-seemore", "hide_see_more_card"],
  ["hideRefreshCard", "ds-d-refresh", "hide_refresh_card"],
];

const VISUAL: readonly (readonly [string, string, string])[] = [
  ["matchNativeSize", "ds-v-native", "match_native_size"],
  ["highlightFirst", "ds-v-hiFirst", "highlight_first"],
  ["highlightAll", "ds-v-hiAll", "highlight_all"],
  ["highlightRandom", "ds-v-hiRandom", "highlight_random"],
  ["heroEnabled", "ds-v-hero", "hero_enabled_label"],
  ["enableLogo", "ds-v-logo", "enable_logo"],
  ["enableIcon", "ds-v-icon", "enable_icon"],
  ["enableDescription", "ds-v-desc", "enable_description"],
  ["fullPageShelf", "ds-v-fullpage", "full_page_shelf_label"],
];

/** An entry from the level its control has in the shelf editor up, and while it is on, to turn it
 *  off. */
const offered = (doc: Stored, id: string, on: boolean, entry: AppMenuEntry): AppMenuEntry[] =>
  on || levelDraws(doc, "editor", id) ? [entry] : [];

type Toggle = (field: string, entry: string, text: string, id?: string) => AppMenuEntry[];

// The Display group: the core's switches, and the edition's after the compatibility icons' one.
function displayGroup(screen: Screen, smart: boolean, toggle: Toggle): AppMenuEntry[] {
  const t = screen.texts.current();
  const added = screen.places.shelfMenuDisplay?.(screen.facade, smart) ?? [];
  const extra = added.flatMap((s) =>
    toggle(s.field, `ds-d-${s.field}`, s.label, "shelf:editionSwitches"),
  );
  return DISPLAY.flatMap(([field, entry, label]) => [
    ...toggle(field, entry, t(label)),
    ...(field === "hideCompatIcons" ? extra : []),
  ]);
}

// A shelf whose order or games a refresh draws again.
function refreshable(shelf: Stored, smart: boolean): boolean {
  const source = shelf.source as Stored | undefined;
  if (smart || isOnlineSource(source) || source?.type === "smart" || shelf.sort === "random")
    return true;
  return source?.type === "filter" && source.filter?.sort === "random";
}

// The shelves this one can join, from the level that takes more than one source up.
const composeTargets = (doc: Stored, id: string, smart: boolean): Stored[] =>
  !smart && levelDraws(doc, "editor", "shelf:sources")
    ? rowsOf(doc, "shelves").filter((s) => s.id !== id)
    : [];

function shelfEntries(screen: Screen, home: HomeState, shelf: Stored, smart: boolean) {
  const { facade } = screen;
  const { commands } = facade;
  const t = screen.texts.current();
  const doc = (facade.document.current() ?? {}) as Stored;
  const id = String(shelf.id);
  const shown = home.shown();
  const onScreen = shown.size ? (row: string) => shown.has(row) : undefined;
  const collapsed = collapsedRows(facade.ports.storage);
  const toggle: Toggle = (field, entry, text, control = `shelf:${field}`) =>
    offered(doc, control, shelf[field] === true, {
      id: entry,
      label: checked(shelf[field] === true, text),
      onSelect: () => void commands.toggle(id, field),
    });
  const online = isOnlineSource(shelf.source);
  const management: AppMenuEntry[] = [
    {
      id: "ds-edit",
      label: t("edit_shelf"),
      onSelect: () => openEditor(screen, shelf, { kind: kindOf(smart), mode: "edit" }),
    },
    {
      id: "ds-duplicate",
      label: t("duplicate_shelf"),
      onSelect: () => void commands.duplicate(id, t("copy_suffix")),
    },
    {
      id: "ds-collapse",
      label: t(collapsed.has(id) ? "expand_shelf" : "collapse_shelf"),
      onSelect: () => collapsed.set(id, !collapsed.has(id)),
    },
    {
      id: "ds-hide",
      label: t(shelf.hidden === true ? "show_shelf" : "hide_shelf"),
      onSelect: () => void commands.toggleHidden(id),
    },
    {
      id: "ds-move-up",
      label: t("move_up"),
      disabled: !commands.canMove(id, -1, onScreen),
      onSelect: () => void commands.move(id, -1, onScreen),
    },
    {
      id: "ds-move-down",
      label: t("move_down"),
      disabled: !commands.canMove(id, 1, onScreen),
      onSelect: () => void commands.move(id, 1, onScreen),
    },
    ...(refreshable(shelf, smart)
      ? [
          {
            id: "ds-refresh",
            label: t(online ? "refresh_cache" : "refresh"),
            onSelect: () => facade.refreshShelf(id),
          },
        ]
      : []),
    {
      id: "ds-delete",
      label: t("delete_shelf"),
      onSelect: () => confirmDelete(screen, String(shelf.title ?? ""), () => commands.remove(id)),
    },
  ];
  const visual = VISUAL.flatMap(([field, entry, label]) => toggle(field, entry, t(label)));
  if (shelf.enableLogo && shelf.enableDescription)
    visual.push(...toggle("descriptionBelowLogo", "ds-v-descBelow", t("description_below_logo")));
  const others = composeTargets(doc, id, smart);
  const compose = (target: Stored) =>
    confirmAction(screen, {
      title: t("compose_with_confirm_title"),
      body: t("compose_with_confirm_body", { source: shelf.title, target: target.title }),
      okText: t("compose_with"),
      cancelText: t("cancel"),
      onConfirm: () => void commands.compose(id, String(target.id)),
    });
  return [
    {
      id: "ds-sort-dir",
      label: shelf.sortReverse === true ? checked(true, t("sort_descending")) : t("sort_ascending"),
      onSelect: () => void commands.toggle(id, "sortReverse"),
    },
    { id: "ds-mgmt", label: t("menu_management"), children: management },
    ...sub("ds-display", t("menu_display"), displayGroup(screen, smart, toggle)),
    ...sub("ds-visual", t("menu_visual"), visual),
    ...(smart
      ? []
      : [
          {
            id: "ds-decoration",
            label: t("menu_decoration"),
            onSelect: () =>
              openEditor(screen, shelf, { kind: "shelf", mode: "edit", tab: "decoration" }),
          },
        ]),
    ...sub(
      "ds-compose",
      t("compose_with"),
      others.map((target) => ({
        id: `ds-compose-${target.id}`,
        label: String(target.title ?? target.id),
        onSelect: () => compose(target),
      })),
    ),
  ];
}

function locate(doc: Stored, shelfId: string): { shelf: Stored; smart: boolean } | undefined {
  const shelf = rowsOf(doc, "shelves").find((s) => s.id === shelfId);
  if (shelf) return { shelf, smart: false };
  const smart = rowsOf(doc, "smartShelves").find((s) => s.id === shelfId);
  return smart ? { shelf: smart, smart: true } : undefined;
}

const idsIn = (shelf: Stored, field: string): number[] =>
  Array.isArray(shelf[field]) ? (shelf[field] as number[]) : [];

// What features the card, each with the change that stops it.
function featuring(shelf: Stored, card: MenuCard): Stored {
  const listed = idsIn(shelf, "highlightedAppIds");
  return {
    ...(shelf.highlightAll === true ? { highlightAll: false } : {}),
    ...(card.index === 0 && shelf.highlightFirst === true ? { highlightFirst: false } : {}),
    ...(listed.includes(card.appId)
      ? { highlightedAppIds: listed.filter((x) => x !== card.appId) }
      : {}),
  };
}

function highlightEntry(screen: Screen, shelf: Stored, card: MenuCard): AppMenuEntry[] {
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  const t = screen.texts.current();
  const { appId } = card;
  const stop = featuring(shelf, card);
  const featured = Object.keys(stop).length > 0;
  const patch = featured
    ? stop
    : { highlightedAppIds: [...idsIn(shelf, "highlightedAppIds"), appId] };
  return offered(doc, "shelf:highlightedAppIds", featured, {
    id: "ds-card-highlight",
    label: featured ? checked(true, t("remove_highlight")) : t("highlight_this"),
    onSelect: () => void screen.facade.commands.change(card.shelfId, patch),
  });
}

function hideEntry(screen: Screen, shelf: Stored, { shelfId, appId }: MenuCard): AppMenuEntry[] {
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  const t = screen.texts.current();
  const ids = idsIn(shelf, "hiddenAppIds");
  const hidden = ids.includes(appId);
  const hiddenAppIds = hidden ? ids.filter((x) => x !== appId) : [...ids, appId];
  return offered(doc, "shelf:hiddenAppIds", hidden, {
    id: "ds-card-hide",
    label: t(hidden ? "show_in_shelf" : "hide_from_shelf"),
    onSelect: () => void screen.facade.commands.change(shelfId, { hiddenAppIds }),
  });
}

function gameEntries(screen: Screen, home: HomeState, shelf: Stored, card: MenuCard) {
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  const t = screen.texts.current();
  const others = rowsOf(doc, "shelves").filter((s) => s.id !== card.shelfId);
  return [
    ...recommendationEntries(screen, shelf, card.appId),
    ...highlightEntry(screen, shelf, card),
    ...hideEntry(screen, shelf, card),
    ...(levelDraws(doc, "editor", "shelf:manualOrder")
      ? addRemove(screen, others, card.appId, "ds-card-")
      : []),
    ...sub("ds-lists", t("menu_lists"), listEntries(screen, home, card.appId)),
    ...whyHereEntry(screen, card.shelfId, card.appId),
  ];
}

/** A card's entries: its game's, then its shelf's; a decoration card's (appId 0) only the shelf's.
 *  Each has the interface level of its control in the shelf editor. */
export function cardEntries(screen: Screen, home: HomeState, card: MenuCard): AppMenuEntry[] {
  const doc = screen.facade.document.current() as Stored | undefined;
  const found = doc && locate(doc, card.shelfId);
  if (!doc || !found) return [];
  const { shelf, smart } = found;
  const out = card.appId > 0 ? gameEntries(screen, home, shelf, card) : [];
  if (doc.gameContextMenuEnabled !== false)
    out.push({
      id: "ds-shelf-root",
      label: screen.texts.current()("menu_shelf"),
      children: shelfEntries(screen, home, shelf, smart),
    });
  return out;
}

// The entries that take the card off the Home, and whether its row goes with it.
const LEAVING: Readonly<Record<string, boolean>> = {
  "ds-card-hide": false,
  "ds-hide": true,
  ...Object.fromEntries(SNOOZE_ENTRIES.map((id) => [id, false])),
};

function focusAfter(entry: string, home: HomeState, card: MenuCard) {
  if (card.appId <= 0) return;
  const rowGoes = LEAVING[entry];
  if (rowGoes === undefined) home.refocus(card.shelfId, card.appId);
  else home.replace(card, rowGoes);
}

// After an entry runs, the focus goes back to the card the menu opened from, or to the one that
// takes its place.
export function refocusing(
  entries: readonly AppMenuEntry[],
  home: HomeState,
  card: MenuCard,
): AppMenuEntry[] {
  return entries.map((e) => ({
    ...e,
    ...(e.onSelect
      ? {
          onSelect: () => {
            e.onSelect?.();
            focusAfter(e.id, home, card);
          },
        }
      : {}),
    ...(e.children ? { children: refocusing(e.children, home, card) } : {}),
  }));
}

function asActions(entries: readonly AppMenuEntry[]): ShMenuAction[] {
  return entries.map((e): ShMenuAction => {
    const { id, label, disabled, initial } = e;
    if (!e.children) return { id, label, disabled, initial, onSelect: e.onSelect };
    return { id, label, disabled, initial, actions: asActions(e.children) };
  });
}

// A place's stack may hand a dialog no root of the library, so the menu brings its own, as the
// dialogs do.
function MenuRoot({ children }: { children: ReactNode }) {
  const { ui } = useScreen();
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={ui} surface="modal" css={SCREEN_CSS}>
      <div className="ds-own-menu">{children}</div>
    </ShProvider>
  );
}

function OwnMenu(p: {
  title: string;
  entries: readonly AppMenuEntry[];
  close: () => void;
  closed?: () => void;
}) {
  const t = useTexts();
  const shown = useRef(false);
  const actions = asActions(p.entries).map((a) => wrap(a, p.close));
  const menu = useShActionMenu({
    actions,
    menuTitle: p.title,
    showTitle: true,
    closeLabel: t("cancel"),
  });
  useEffect(() => {
    menu.open();
    return p.closed;
  }, []);
  // Closed by B, a pick or its own closing item: the dialog goes with it.
  useEffect(() => {
    if (menu.expanded) shown.current = true;
    else if (shown.current) p.close();
  }, [menu.expanded, p]);
  return menu.list ? <MenuRoot>{menu.list}</MenuRoot> : null;
}

function wrap(a: ShMenuAction, close: () => void): ShMenuAction {
  return {
    ...a,
    onSelect: a.onSelect
      ? () => {
          close();
          a.onSelect?.();
        }
      : undefined,
    actions: a.actions?.map((b) => wrap(b, close)),
  };
}

/** The core's own game menu, drawn where the place opens none for a card; `closed` hears it go. */
export function openOwnMenu(
  screen: Screen,
  title: string,
  entries: readonly AppMenuEntry[],
  closed?: () => void,
): void {
  if (entries.length === 0) {
    closed?.();
    return;
  }
  screen.facade.ports.navigation?.closeMenus();
  screen.open((close) => <OwnMenu title={title} entries={entries} close={close} closed={closed} />);
}

function TagsDialog(p: {
  title: string;
  initial: string;
  save: (text: string) => void;
  close: () => void;
}) {
  const t = useTexts();
  const [text, setText] = useState(p.initial);
  const ok = () => {
    p.close();
    p.save(text);
  };
  return (
    <ShModal
      title={p.title}
      onCancel={p.close}
      onConfirm={ok}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={ok}>
            {t("save")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <ShTextField
        id="ds-game-tags"
        label={t("filter_type_custom_tags")}
        description={t("filter_comma_hint")}
        value={text}
        onChange={setText}
      />
    </ShModal>
  );
}

/** The game's own tags, comma separated, saved on OK. */
export function openTags(screen: Screen, lists: GameLists, appId: number): void {
  const t = screen.texts.current();
  const name = screen.facade.ports.library?.apps().find((a) => a.appId === appId)?.name ?? "";
  const title = name ? `${t("filter_type_custom_tags")} · ${name}` : t("filter_type_custom_tags");
  screen.facade.ports.navigation?.closeMenus();
  screen.open((close) => (
    <TagsDialog
      title={title}
      initial={lists.tagsOf(appId).join(", ")}
      close={close}
      save={(text) => void lists.setTags(appId, text.split(","))}
    />
  ));
}
