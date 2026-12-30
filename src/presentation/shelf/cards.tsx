// The cards of a row: a game's, with its art, badges and the text under it; the Refresh and View
// more cards at the end; and the shelf's decoration cards.
import {
  cx,
  type ShDirection,
  ShFocusable,
  type ShHints,
  type ShPress,
  type ShPressButton,
} from "@shelveslabs/ui";
import {
  type SyntheticEvent,
  Component,
  type ComponentType,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  AppArt,
  AppDescriptions,
  CardClasses,
  EnvironmentPort,
  LibraryApp,
  LibraryPort,
  QuickActionKind,
  SystemName,
} from "../../ports";
import {
  AddIcon,
  CheckIcon,
  DownloadIcon,
  GamepadIcon,
  KeyboardIcon,
  PlayIcon,
  RefreshIcon,
  RestoreIcon,
  SparkleIcon,
  XIcon,
} from "../icons";
import type { CardBadges } from "../../badges/badges";
import type { ArtBook, ArtKind } from "../../shelves/art";
import type { UsageCounts } from "../../usage/usage";
import { useShortDescription } from "../description";
import { useImage } from "../screen";
import { CardActionsContext } from "./actions";
import type { Translate } from "../texts";
import { type BadgeModes, CardBadge, type Discounted } from "./badge";
import { IntegrationBadges } from "./integration-badges";
import { type CardAction, formatPlaytime, isNewToLibrary, ratingHere, type RowLook } from "./look";
import type { SideMoves } from "./side-moves";
import { hookOn } from "./theme-hooks";

/** How the editor's preview marks a card it changed. */
export type SelectionMark = "highlight" | "hidden" | "grabbed" | "added";

/** What every card of one row shares. */
export interface CardRow {
  readonly shelfId: string;
  readonly look: RowLook;
  readonly classes?: CardClasses;
  /** The client's own compatibility mark, when the edition gives it. */
  readonly clientMark?: unknown;
  readonly buttons: Partial<Record<CardAction, ShPressButton>>;
  readonly preview: boolean;
  /** The Refresh card answers A; in the preview only when the editor draws the draft again. */
  readonly refreshable: boolean;
  /** Moves a grabbed card one place in the preview. */
  readonly move?: (appId: number, step: -1 | 1) => boolean;
  readonly library?: LibraryPort;
  /** The apps' art, asked once per app. */
  readonly art?: ArtBook;
  /** A game's descriptions, the place's or the store's. */
  readonly describe?: (appId: number) => Promise<AppDescriptions>;
  readonly timers?: EnvironmentPort["timers"];
  /** Opens a game card's menu; none in the editor's preview. */
  readonly openMenu?: (appId: number, index: number) => void;
  /** Opens the shelf's menu from a decoration card, titled by its text. */
  readonly openShelfMenu?: (title: string) => void;
  readonly family?: string;
  readonly system?: SystemName;
  readonly now: number;
  readonly t: Translate;
  /** Games that are in the shelf only through its manual order. */
  readonly removable: ReadonlySet<number>;
  readonly hidden: ReadonlySet<number>;
  remove(appId: number): void;
  toggleHidden(appId: number): void;
  toggleHighlight(appId: number): void;
  /** Opens a decoration's address in the system's browser. */
  readonly openAddress?: (address: string) => void;
  /** The shelf's source kind, which names an online shelf's cards in the usage. */
  readonly sourceKind?: string;
  /** Counts a launch from a card and the features a card uses. */
  readonly usage?: Pick<UsageCounts, "cardLaunched" | "featureUsed">;
  /** Keeps a launch from a card in the history. */
  readonly launches?: { cardLaunched(appId: number, shelfId?: string): void };
  /** Hears every press on the row's cards, for the Home's combinations. */
  readonly heard?: (button: ShPressButton) => void;
  /** A game's discount, where the row draws the discount badge. */
  readonly discount?: (appId: number) => Discounted | undefined;
  readonly badgeModes: BadgeModes;
  /** The badges plugins put on the cards; none in the editor's preview. */
  readonly badges?: CardBadges;
  /** Why a recommended game is there, for the focused card's status line. */
  readonly why?: (appId: number) => string | undefined;
  /** The user's language, for the badge's own percent format. */
  readonly language: string;
  /** Moves the focus to the row above or below, at the card it last had there; true when it did. */
  readonly step?: (down: boolean) => boolean;
  /** Moves the focus along the row; none outside the Home. */
  readonly side?: Pick<SideMoves, "aside" | "settle">;
}

/** Left and right from a card on the Home slide the row to the next one; up and down go to the card
 *  the next row last had the focus on. */
export function moves(row: CardRow) {
  const { step, side } = row;
  if (!step || !side) return undefined;
  return (dir: ShDirection) => {
    if (dir === "left" || dir === "right") return side.aside(dir === "right");
    side.settle();
    return step(dir === "down");
  };
}

/** The same from a card of the row's end or a decoration, where the place goes up and down unless
 *  the row was still sliding from it. */
export function movesFromEnd(row: CardRow) {
  const { step, side } = row;
  if (!step || !side) return undefined;
  return (dir: ShDirection) => {
    if (dir === "left" || dir === "right") return side.aside(dir === "right");
    return side.settle() && step(dir === "down");
  };
}

// Two presses within this time are one: the place can deliver A both as a press and an activation.
const PRESS_GAP_MS = 400;

const QUICK_TEXT: Record<QuickActionKind, string> = {
  play: "menu_play",
  resume: "menu_resume",
  install: "menu_install",
  update: "menu_update",
  pause: "menu_pause",
  stream: "menu_stream",
  uninstall: "menu_uninstall",
};

const HINT_OF: Partial<Record<ShPressButton, keyof ShHints>> = {
  BUMPER_LEFT: "BUMPER_LEFT",
  BUMPER_RIGHT: "BUMPER_RIGHT",
  TRIGGER_LEFT: "TRIGGER_LEFT",
  TRIGGER_RIGHT: "TRIGGER_RIGHT",
  SELECT: "SELECT",
  DIR_LEFT: "DIR_LEFT",
  DIR_RIGHT: "DIR_RIGHT",
};

/** The footer texts for the card's buttons: X and Y by their own props, the rest as hints. */
export function footer(labels: Partial<Record<ShPressButton, string>>) {
  const hints: ShHints = {};
  for (const [button, text] of Object.entries(labels) as [ShPressButton, string][]) {
    const hint = HINT_OF[button];
    if (hint) hints[hint] = text;
  }
  return {
    secondaryLabel: labels.SECONDARY,
    optionsLabel: labels.OPTIONS,
    hints,
  };
}

/** The app's art as the activation holds it, asked for again after each change the Library tells. */
function useArt(art: ArtBook | undefined, appId: number) {
  const subscribe = useCallback(
    (listener: () => void) => art?.subscribe(listener) ?? (() => {}),
    [art],
  );
  const read = () => art?.ask(appId);
  return useSyncExternalStore(subscribe, read, read);
}

const kindOf = (featured: boolean): ArtKind => (featured ? "header" : "portrait");

const chainOf = (book: ArtBook, art: AppArt, appId: number, featured: boolean) =>
  book.untried(
    [...new Set(featured ? [...art.header, ...art.hero] : [...art.portrait, ...art.hero])],
    appId,
    kindOf(featured),
  );

// The chain the card has stays while the addresses are the same, so the art does not blink.
const keptChain = (was: readonly string[] | undefined, next: readonly string[]) =>
  was && was.join("\n") === next.join("\n") ? was : next;

/** The addresses to try for the card's art, `undefined` while they are asked for; an app whose
 *  art was answered before starts from that answer, at the address that last loaded. */
export function useArtChain(art: ArtBook | undefined, appId: number, featured: boolean) {
  const [chain, setChain] = useState<readonly string[] | undefined>(() => {
    const known = art?.known(appId);
    return art && known ? chainOf(art, known, appId, featured) : undefined;
  });
  const asked = useArt(art, appId);
  useEffect(() => {
    let live = true;
    if (!asked || !art) setChain([]);
    else
      void asked.then(
        (found) => live && setChain((was) => keptChain(was, chainOf(art, found, appId, featured))),
      );
    return () => {
      live = false;
    };
  }, [art, asked, appId, featured]);
  return chain;
}

// An empty answer is no art. An image the browser already holds is complete before its load
// event would come.
const hasArt = (img: HTMLImageElement) => img.naturalWidth > 0;
const loadedAlready = (img: HTMLImageElement | null) => img?.complete === true && hasArt(img);

/** The card's art as it is tried: the address now, the one shown, and whether every one failed
 *  with none shown. The image shown stays on screen until the next one loads, so a new chain, as
 *  after a new revision, does not take the card back to its placeholder. */
export function useArtTries(art: ArtBook | undefined, appId: number, featured: boolean) {
  const chain = useArtChain(art, appId, featured);
  const [tried, setTried] = useState(0);
  const [shown, setShown] = useState<string>();
  useEffect(() => setTried(0), [chain]);
  const src = chain?.[tried];
  const ranOut = chain !== undefined && tried >= chain.length;
  useEffect(() => {
    if (ranOut && chain.length > 0) art?.ranOut(appId);
  }, [ranOut, chain, art, appId]);
  const show = (address: string) => {
    setShown(address);
    art?.loaded(appId, kindOf(featured), address);
  };
  const miss = () => {
    if (src) art?.missed(src);
    setTried((n) => n + 1);
  };
  const shownNow = () => {
    if (src) show(src);
  };
  return {
    src,
    shown,
    drawn: (address: string) => art?.drawn(address) ?? address,
    failed: ranOut && shown === undefined,
    loaded: shown !== undefined && shown === src,
    ref: (img: HTMLImageElement | null) => (loadedAlready(img) ? shownNow() : undefined),
    onLoad: (e: SyntheticEvent<HTMLImageElement>) =>
      hasArt(e.currentTarget) ? shownNow() : miss(),
    onError: miss,
  };
}

export type ArtTries = ReturnType<typeof useArtTries>;

interface CardImageProps {
  tries: ArtTries;
  alt: string;
  featured: boolean;
  className?: string;
}

function NextImage(p: CardImageProps & { over: boolean }) {
  const { tries } = p;
  if (!tries.src) return null;
  return (
    <img
      key={tries.src}
      ref={tries.ref}
      className={cx("ds-card-img", p.over && "ds-card-img--next", p.className)}
      src={tries.drawn(tries.src)}
      alt={p.alt}
      decoding="async"
      loading={p.featured ? "eager" : "lazy"}
      data-ds-loaded={tries.loaded ? "true" : undefined}
      onLoad={tries.onLoad}
      onError={tries.onError}
    />
  );
}

/** The card's image: the one shown, and the next one over it until it loads. */
export function CardImage(p: CardImageProps) {
  const { tries } = p;
  const behind = tries.shown !== tries.src ? tries.shown : undefined;
  return (
    <>
      {behind ? (
        <img
          key={behind}
          className={cx("ds-card-img", p.className)}
          src={tries.drawn(behind)}
          alt=""
          decoding="async"
          data-ds-loaded="true"
        />
      ) : null}
      <NextImage {...p} over={behind !== undefined} />
    </>
  );
}

function useDescription(row: CardRow, appId: number): string | undefined {
  const wanted = row.look.enableDescription && !row.preview;
  return useShortDescription(wanted ? appId : undefined, row.describe, row.timers);
}

// A handheld seen from the front: the screen in the middle, a stick on each side of it.
function HandheldMark() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <rect
        x="1.5"
        y="5.5"
        width="17"
        height="9"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="6.2" y="7.6" width="7.6" height="4.8" rx="0.8" fill="currentColor" />
      <circle cx="4.1" cy="8.6" r="1" fill="currentColor" />
      <circle cx="15.9" cy="8.6" r="1" fill="currentColor" />
    </svg>
  );
}

// A verdict is a disc in its colour with the sign cut out of it, or a struck ring.
const DISC = "M10 1a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z";
const RING = `${DISC}M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14Z`;
const SIGNS = new Map([
  ["verified", `${DISC}M5.3 10.4l1.6-1.6 1.9 1.9 4.4-4.4 1.6 1.6-6 6Z`],
  ["playable", `${DISC}M10 4.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8ZM8.8 8.6h2.4v6.4H8.8Z`],
  ["unsupported", `${RING}M5.83 4.41l9.76 9.76-1.42 1.42-9.76-9.76Z`],
]);
// The client's number for each verdict.
const CATEGORIES = new Map([
  ["unsupported", 1],
  ["playable", 2],
  ["verified", 3],
]);

function VerdictMark({ sign }: { sign: string }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d={sign} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

function OwnCompatMark({ rating, sign }: { rating: string; sign: string }) {
  return (
    <div className={`ds-compat ds-compat-${rating}`} data-ds-part="compat">
      <span className="ds-compat-device">
        <HandheldMark />
      </span>
      <span className="ds-compat-verdict">
        <VerdictMark sign={sign} />
      </span>
    </div>
  );
}

// A client's mark that threw is not drawn again; the plugin's own takes its place.
const refused = new WeakSet<object>();

const usableMark = (
  mark: unknown,
): mark is ComponentType<{ category: number; className: string }> =>
  typeof mark === "function" && !refused.has(mark);

class ClientMarkBoundary extends Component<
  { mark: object; fallback: ReactNode; children?: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    refused.add(this.props.mark);
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// The mark shows unless the look hides it, for every card or for the shortcuts'.
const showsMark = (app: LibraryApp, look: RowLook) =>
  !look.hideCompatIcons && !(look.hideNonSteamBadge && app.kind === "shortcut");

// Off the client's own system the mark tells the game's controller support.
const onDesktop = (row: CardRow) => row.system !== undefined && row.system !== "steamos";

function ControllerMark({ app }: { app: LibraryApp }) {
  const full = app.controllerSupport === "partial" || app.controllerSupport === "full";
  return (
    <div className="ds-compat ds-compat--controller" data-ds-part="compat">
      {full ? <GamepadIcon size={18} /> : <KeyboardIcon size={18} />}
    </div>
  );
}

function VerdictPill({ rating, sign, mark }: { rating: string; sign: string; mark: unknown }) {
  const own = <OwnCompatMark rating={rating} sign={sign} />;
  if (!usableMark(mark)) return own;
  return (
    <ClientMarkBoundary mark={mark} fallback={own}>
      <div className={`ds-compat ds-compat--client ds-compat-${rating}`} data-ds-part="compat">
        {createElement(mark, {
          category: CATEGORIES.get(rating) ?? 0,
          className: "ds-compat-client",
        })}
      </div>
    </ClientMarkBoundary>
  );
}

function CompatMark({ app, row }: { app: LibraryApp; row: CardRow }) {
  if (!showsMark(app, row.look)) return null;
  if (onDesktop(row)) return <ControllerMark app={app} />;
  const rating = ratingHere(app, row.family) ?? "";
  const sign = SIGNS.get(rating);
  return sign ? <VerdictPill rating={rating} sign={sign} mark={row.clientMark} /> : null;
}

// A library game's card marks an installed game, and a card without art.
const libraryHooks = (app: LibraryApp, failed: boolean) => ({
  "data-ds-installed": hookOn(app.installed === true),
  "data-ds-no-art": hookOn(failed),
});

/** The status line's words: the friends playing, or the playtime, "not installed" or "not played". */
export function statusText(
  app: LibraryApp,
  look: RowLook,
  t: Translate,
  friends: number,
): string | undefined {
  if (look.hideStatusLine) return undefined;
  if (friends > 0)
    return t(friends === 1 ? "friends_overlay_count_one" : "friends_overlay_count_other", {
      count: friends,
    });
  const playtime = formatPlaytime(app.playtimeMinutes);
  if (playtime) return t("playtime_label", { time: playtime });
  return t(app.installed ? "status_no_playtime" : "status_not_installed");
}

function StatusLine({ app, row, friends }: { app: LibraryApp; row: CardRow; friends: number }) {
  if (row.look.hideStatusLine) return null;
  const why = row.why?.(app.appId);
  if (!why) return <PlayStatus app={app} row={row} friends={friends} />;
  return (
    <div className="ds-card-status ds-card-status--why">
      <span className="ds-card-status-icon">
        <SparkleIcon size={14} />
      </span>
      <span className="ds-card-status-why">{why}</span>
    </div>
  );
}

function FriendsStatus({ t, friends }: { t: Translate; friends: number }) {
  return (
    <div className="ds-card-status ds-card-status--friends">
      <span className="ds-card-status-icon ds-card-status-play">
        <PlayIcon size={14} />
      </span>
      <span className="ds-card-status-friends">
        {t(friends === 1 ? "friends_overlay_count_one" : "friends_overlay_count_other", {
          count: friends,
        })}
      </span>
    </div>
  );
}

function installIcon(app: LibraryApp) {
  if (!app.installed) return <DownloadIcon size={14} />;
  return app.updatePending ? <RestoreIcon size={14} /> : <PlayIcon size={14} />;
}

function InstallMark({ app }: { app: LibraryApp }) {
  const ready = app.installed && !app.updatePending;
  return (
    <span className={cx("ds-card-status-icon", ready && "ds-card-status-play")}>
      {installIcon(app)}
    </span>
  );
}

function PlayStatus({ app, row, friends }: { app: LibraryApp; row: CardRow; friends: number }) {
  const { look, t } = row;
  if (friends > 0) return <FriendsStatus t={t} friends={friends} />;
  const playtime = formatPlaytime(app.playtimeMinutes);
  const idle = app.installed ? "status_no_playtime" : "status_not_installed";
  return (
    <div className="ds-card-status">
      {look.hideInstallIndicator ? null : <InstallMark app={app} />}
      <span>{playtime ? t("playtime_label", { time: playtime }) : t(idle)}</span>
    </div>
  );
}

function Avatars({ avatars }: { avatars: readonly string[] }) {
  if (avatars.length === 0) return null;
  return (
    <div className="ds-friend-avatars" aria-hidden="true">
      {avatars.slice(0, 3).map((src) => (
        <div key={src} className="ds-friend-avatar">
          <img className="ds-friend-avatar-img" src={src} alt="" loading="lazy" />
          <div className="ds-friend-avatar-status" />
        </div>
      ))}
    </div>
  );
}

function SelectionOverlay({ mark }: { mark?: SelectionMark }) {
  if (!mark) return null;
  return (
    <div className={`ds-card-selection ds-card-selection--${mark}`} aria-hidden="true">
      {mark === "hidden" ? <span className="ds-card-selection__shade" /> : null}
      <span className="ds-card-selection__icon">
        {mark === "highlight" ? <CheckIcon size={14} color="currentColor" /> : null}
        {mark === "hidden" ? <XIcon size={14} color="currentColor" /> : null}
        {mark === "added" ? <AddIcon /> : null}
      </span>
    </div>
  );
}

export interface GameCardProps {
  readonly app: LibraryApp;
  readonly row: CardRow;
  readonly featured: boolean;
  readonly index: number;
  readonly selection?: SelectionMark;
  /** Pressing A toggles the card's selection, in the editor's preview. */
  readonly onToggleSelection?: () => void;
}

/** A decoration's address with its scheme, or nothing when it does not read as one. */
export function webAddress(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const address = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  // An address the browser cannot read can leave the place's own navigation stuck.
  try {
    new URL(address);
  } catch {
    return undefined;
  }
  return address;
}

/** The kind the usage counts a launch as: the online shelf's, a shortcut, or a game. */
export function launchKind(
  sourceKind: string | undefined,
  app: { readonly kind?: string },
): string {
  if (sourceKind === "store" || sourceKind === "wishlist") return sourceKind;
  return app.kind === "shortcut" ? "nonsteam" : "game";
}

/** One game: its art (or its name on a dark card), its badges and, on focus, the text under it. */
export function GameCard({
  app,
  row,
  featured,
  index,
  selection,
  onToggleSelection,
}: GameCardProps) {
  const { look, t, library, buttons, preview } = row;
  const appId = app.appId;
  const tries = useArtTries(row.art, appId, featured);
  const art = useArt(row.art, appId);
  const [iconTried, setIconTried] = useState(0);
  const [icons, setIcons] = useState<readonly string[]>([]);
  const description = useDescription(row, appId);
  const lastPress = useRef(0);
  useEffect(() => {
    if (!look.enableIcon) return setIcons([]);
    let live = true;
    void art?.then((found) => live && setIcons(found.icon));
    return () => {
      live = false;
    };
  }, [look.enableIcon, art]);

  const friends =
    look.friendsOverlay && !preview
      ? (library?.friendsIn?.(appId, look.friendsOverlayRecent) ?? [])
      : [];
  const quick = preview ? undefined : library?.quickAction?.(appId);
  const removable = row.removable.has(appId);
  const hiddenNow = row.hidden.has(appId);
  const showNew = !look.hideNewBadge && isNewToLibrary(app, row.now);

  const activate = () => {
    const now = Date.now();
    if (now - lastPress.current < PRESS_GAP_MS) return;
    lastPress.current = now;
    if (onToggleSelection) return onToggleSelection();
    if (preview) return;
    library?.openApp?.(appId);
    row.usage?.cardLaunched(launchKind(row.sourceKind, app), row.shelfId);
    row.launches?.cardLaunched(appId, row.shelfId);
  };
  const openMenu = () => {
    if (!preview) row.openMenu?.(appId, index);
  };
  const run: Record<CardAction, () => void> = {
    hide() {
      row.usage?.featureUsed("hide");
      if (removable) row.remove(appId);
      else row.toggleHidden(appId);
    },
    highlight() {
      row.usage?.featureUsed("highlight");
      row.toggleHighlight(appId);
    },
    quick: () => quick?.run(),
  };
  const held = useContext(CardActionsContext);
  const actions = useRef(run);
  actions.current = run;
  useEffect(
    () => (preview || !held ? undefined : held.hold(row.shelfId, appId, () => actions.current)),
    [held, preview, row.shelfId, appId],
  );
  const labels: Partial<Record<ShPressButton, string>> = {};
  if (!preview) {
    if (buttons.hide)
      labels[buttons.hide] = t(removable ? "card_remove" : hiddenNow ? "card_show" : "card_hide");
    if (buttons.highlight) labels[buttons.highlight] = t("card_highlight_toggle");
    if (buttons.quick && quick) labels[buttons.quick] = t(QUICK_TEXT[quick.kind]);
  }
  const runnable = (action: CardAction) => action !== "quick" || !!quick;
  // Runs the button's action, unless the press completes a combination of another.
  const act = (p: ShPress) => {
    if (held?.claimed(p)) return true;
    const action = (Object.keys(buttons) as CardAction[]).find((a) => buttons[a] === p.button);
    if (!action || !runnable(action)) return false;
    run[action]();
    return true;
  };
  const press = (p: ShPress) => {
    row.heard?.(p.button);
    if (p.button === "OK") {
      activate();
      return true;
    }
    if (p.button === "START" && !preview && row.openMenu) {
      openMenu();
      return true;
    }
    // A grabbed card moves along the row and keeps the focus.
    if (selection === "grabbed" && row.move) {
      if (p.button === "DIR_LEFT" || p.button === "DIR_RIGHT")
        return row.move(appId, p.button === "DIR_LEFT" ? -1 : 1);
      if (p.button === "DIR_UP" || p.button === "DIR_DOWN") return true;
    }
    return !preview && act(p);
  };

  const { failed, shown } = tries;
  const text = !look.hideGameNames ? app.name : undefined;
  const showStatus = !look.hideStatusLine;
  const logoOwnsDescription = look.enableLogo && look.descriptionBelowLogo;
  const showDescription = look.enableDescription && !!description && !logoOwnsDescription;
  const icon = look.enableIcon ? icons[iconTried] : undefined;
  const showIcon = !!icon && (!!text || showStatus || showDescription);
  return (
    <ShFocusable
      className={cx(
        "ds-card",
        featured && "ds-card--featured",
        failed && "ds-card--text",
        row.classes?.card,
      )}
      role="listitem"
      aria-label={app.name}
      data-appid={appId}
      data-ds-card-index={index}
      data-ds-card="game"
      {...libraryHooks(app, failed)}
      onActivate={activate}
      onPress={press}
      onDirection={moves(row)}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu();
      }}
      menuLabel={!preview && row.openMenu ? t("card_options") : undefined}
      {...footer(labels)}
    >
      <CardBadge
        discount={row.discount?.(appId)}
        modes={row.badgeModes}
        showNew={showNew}
        t={t}
        language={row.language}
      />
      <div className="ds-card-frame">
        <div className={cx("ds-card-art", row.classes?.art)} data-ds-part="card-art">
          {failed ? (
            <span className="ds-card-text" data-ds-part="card-text">
              {app.name}
            </span>
          ) : (
            <CardImage
              tries={tries}
              alt={app.name}
              featured={featured}
              className={row.classes?.image}
            />
          )}
          {!failed && shown === undefined ? (
            <div className="ds-card-shimmer" aria-hidden="true" />
          ) : null}
          <CompatMark app={app} row={row} />
          <IntegrationBadges badges={row.badges} appId={appId} />
        </div>
        <Avatars avatars={friends.flatMap((f) => (f.avatar ? [f.avatar] : []))} />
      </div>
      <div
        className={cx("ds-card-label", look.hideStatusLine && "ds-card-label--compact")}
        data-ds-part="card-label"
        data-ds-align={look.iconVerticalAlign}
      >
        {showIcon ? (
          <img
            className="ds-card-icon"
            src={icon}
            alt=""
            aria-hidden="true"
            onError={() => setIconTried((n) => n + 1)}
          />
        ) : null}
        <div className="ds-card-label-text" data-ds-playtime-position={look.playtimePosition}>
          {text ? (
            <div className="ds-card-label-name" data-ds-position={look.gameNamePosition}>
              {text}
            </div>
          ) : null}
          <StatusLine app={app} row={row} friends={friends.length} />
          {showDescription ? (
            <div className="ds-card-description" data-ds-position={look.descriptionPosition}>
              {description}
            </div>
          ) : null}
        </div>
      </div>
      <SelectionOverlay mark={selection} />
    </ShFocusable>
  );
}

/** Keeps a card's place, at its width, while it is outside the card window. */
export function CardSlot({ featured }: { featured: boolean }) {
  return (
    <div className={cx("ds-card-slot", featured && "ds-card-slot--featured")} aria-hidden="true" />
  );
}

/** A card after a row's games, drawn the same for each kind: its art holds an icon and a line. */
export function EndCard({
  kind,
  label,
  onActivate,
  row,
  children,
}: {
  kind: "refresh" | "more" | "rewind";
  label: string;
  onActivate?: () => void;
  row: CardRow;
  children: ReactNode;
}) {
  return (
    <ShFocusable
      className={cx("ds-card", "ds-card--end", row.classes?.card)}
      data-ds-card={kind}
      role="listitem"
      aria-label={label}
      onActivate={onActivate}
      onPress={
        row.heard
          ? (p: ShPress) => {
              row.heard?.(p.button);
              return false;
            }
          : undefined
      }
      onDirection={movesFromEnd(row)}
    >
      <div className={cx("ds-card-art", "ds-end-card-art", row.classes?.art)}>{children}</div>
    </ShFocusable>
  );
}

export function RefreshCard({
  row,
  online,
  onRefresh,
}: {
  row: CardRow;
  online: boolean;
  onRefresh: () => void;
}) {
  const icon = useRef<HTMLSpanElement>(null);
  const label = row.t(online ? "refresh_cache" : "refresh");
  const press = () => {
    // A class rather than state: the refresh can draw the row again before the spin ends.
    const el = icon.current;
    if (el) {
      el.classList.remove("ds-refresh-spinning");
      void el.offsetWidth;
      el.classList.add("ds-refresh-spinning");
    }
    row.usage?.featureUsed("refresh");
    onRefresh();
  };
  return (
    <EndCard
      kind="refresh"
      label={label}
      onActivate={row.refreshable ? press : undefined}
      row={row}
    >
      <span ref={icon} className="ds-refresh-icon">
        <RefreshIcon size={44} />
      </span>
      <span className="ds-more-card-text">{label}</span>
    </EndCard>
  );
}

export function MoreCard({
  row,
  label,
  onOpen,
}: {
  row: CardRow;
  label: string;
  onOpen?: () => void;
}) {
  return (
    <EndCard
      kind="more"
      label={label}
      onActivate={
        row.preview || !onOpen
          ? undefined
          : () => {
              row.usage?.featureUsed("see_more");
              onOpen();
            }
      }
      row={row}
    >
      <span className="ds-more-card-text">{label}</span>
    </EndCard>
  );
}

type Doc = Record<string, unknown>;

/** A decoration card: its image or text at its position, a focus stop when it has a link. */
export function DecorationCard({
  card,
  featured,
  row,
  remove,
  toggleSize,
}: {
  card: Doc;
  featured: boolean;
  row: CardRow;
  remove(): void;
  toggleSize(): void;
}) {
  const hasContent = card.text !== undefined || card.image !== undefined;
  const link = card.link as { type?: string; value?: unknown } | undefined;
  const focusable = hasContent && !!link && !row.preview;
  const shadow = !focusable ? "none" : ((card.shadowMode as string | undefined) ?? "never");
  const image = useImage(typeof card.image === "string" ? card.image : undefined);
  const content = card.image ? (
    image ? (
      <img
        className="ds-decoration-img"
        src={image}
        alt=""
        draggable={false}
        data-ds-fit={card.placeholder === true ? "cover" : "contain"}
      />
    ) : null
  ) : typeof card.text === "string" ? (
    <span className="ds-decoration-text">{card.text}</span>
  ) : null;
  const className = cx(
    "ds-card",
    "ds-card--decoration",
    featured && "ds-card--featured",
    shadow === "none" || shadow === "never" ? "ds-card--no-shadow" : undefined,
    shadow === "onFocus" ? "ds-card--shadow-on-focus" : undefined,
    row.classes?.card,
  );
  const opacity = typeof card.alpha === "number" ? card.alpha : 1;
  const art = (
    <div
      className={cx(
        "ds-card-art",
        "ds-decoration-art",
        card.placeholder === true && "ds-decoration-art--filled",
        row.classes?.art,
      )}
    >
      {content}
    </div>
  );
  if (!focusable)
    return (
      <div
        className={className}
        style={{ opacity }}
        data-ds-card="decoration"
        data-ds-gap={hasContent ? undefined : "true"}
      >
        {art}
      </div>
    );
  const open = () => {
    if (link?.type === "url") {
      const address = webAddress(String(link.value ?? ""));
      if (address) row.openAddress?.(address);
      return;
    }
    const appId = Number(link?.value);
    if (Number.isFinite(appId)) row.library?.openApp?.(appId);
  };
  return (
    <ShFocusable
      className={className}
      style={{ opacity }}
      data-ds-card="decoration"
      role="listitem"
      aria-label={typeof card.text === "string" ? card.text : undefined}
      onActivate={open}
      onSecondary={remove}
      onOptions={toggleSize}
      onPress={(p: ShPress) => {
        row.heard?.(p.button);
        if (p.button !== "START" || !row.openShelfMenu) return false;
        row.openShelfMenu(typeof card.text === "string" ? card.text : "");
        return true;
      }}
      onDirection={movesFromEnd(row)}
      secondaryLabel={row.t("card_remove")}
      optionsLabel={row.t("card_synth_toggle_size")}
      menuLabel={row.openShelfMenu ? row.t("card_options") : undefined}
    >
      {art}
    </ShFocusable>
  );
}
