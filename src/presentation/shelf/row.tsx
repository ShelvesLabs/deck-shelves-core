// One shelf or smart shelf as a row of cards: the title that collapses it, the placeholder while it
// loads or sits far from view, and the cards of its result, only those near the view mounted.
import type { Result } from "@santojon/resolver";
import { cx, ShFocusable, type ShPressButton } from "@shelveslabs/ui";
import {
  type CSSProperties,
  createContext,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { CardAppearance, EnvironmentPort, LibraryApp, LibraryPort } from "../../ports";
import { inWindow } from "../../shelves/card-window";
import { searchable } from "../../home/search";
import { shelfYear } from "../../rewind/shelf";
import { isUnlimited } from "../../settings/shelves";
import { isOnlineSource, storeOf } from "../../settings/sources";
import { useReading, useScreen, useTexts } from "../screen";
import {
  type CardRow,
  CardSlot,
  DecorationCard,
  GameCard,
  MoreCard,
  RefreshCard,
  type SelectionMark,
  statusText,
} from "./cards";
import {
  Hero,
  type HeroItem,
  type HeroLook,
  type HeroPlace,
  heroLook,
  heroShows,
  rowRoom,
} from "./hero";
import {
  CARD_WIDTH,
  cardButtons,
  highlighted,
  highlightPatch,
  labelRoom,
  type Measures,
  measuresOf,
  PREVIEW_MEASURES,
  type RowLook,
  rowLook,
  showsMore,
  showsRefresh,
} from "./look";
import { type RowCards, type ShownCards, useCardWindow } from "./card-window";
import { useCentering } from "./centering";
import { collapsedRows } from "./collapsed";
import { observeNear } from "./near";
import { RewindShelfCard, useRewindYear } from "./rewind-card";
import { useSideMoves } from "./side-moves";
import { hookOn } from "./theme-hooks";
import { badgeModes } from "./badge";
import { OutsideCard } from "./outside-card";
import type { Presentation } from "../facade";
import { recommendationWhy } from "../recommendation-why";
import type { Translate } from "../texts";

/** How the Home opens its cards' menus; none outside the Home. */
export interface RowMenus {
  card(shelfId: string, appId: number, index: number): void;
  shelf(shelfId: string, title: string): void;
}

export const RowMenusContext = createContext<RowMenus | undefined>(undefined);

/** What the Home's rows share with the overlays: their cards' presses, the way each row brings a
 *  game's card into its window and holds the one whose menu is open, each row's cards in order, and
 *  the move to the row above or below. */
export interface HomeRows {
  heard(button: ShPressButton): void;
  readonly reveals: Map<string, (appId: number) => boolean>;
  /** Keeps a game's card mounted while its menu is open; none lets it go. */
  readonly holds: Map<string, (appId?: number) => void>;
  readonly cards: Map<string, readonly number[]>;
  /** A card of the row took the focus; without an app, one that is not a game's. */
  entered(shelfId: string, appId?: number): void;
  step(shelfId: string, down: boolean): boolean;
}

export const HomeRowsContext = createContext<HomeRows | undefined>(undefined);

type Doc = Record<string, unknown>;

const SMART_LIMIT = 20;
const DIM_MS = 320;
const NO_APPS: ReadonlyMap<number, LibraryApp> = new Map();
const NO_IDS: ReadonlySet<number> = new Set();
const NO_DOC: Doc = {};

const appsCache = new WeakMap<readonly LibraryApp[], ReadonlyMap<number, LibraryApp>>();

/** The library's apps by id, drawn again when the library changes. */
function useApps(library: LibraryPort | undefined): ReadonlyMap<number, LibraryApp> {
  const subscribe = useCallback(
    (listener: () => void) => library?.subscribe(() => listener()) ?? (() => {}),
    [library],
  );
  const list = useSyncExternalStore(
    subscribe,
    () => library?.apps(),
    () => library?.apps(),
  );
  if (!list) return NO_APPS;
  let byId = appsCache.get(list);
  if (!byId) {
    byId = new Map(list.map((app) => [app.appId, app]));
    appsCache.set(list, byId);
  }
  return byId;
}

export function useAppearance(): CardAppearance | undefined {
  const member = useScreen().facade.ports.home?.cardAppearance;
  const subscribe = useCallback(
    (listener: () => void) => member?.subscribe(listener) ?? (() => {}),
    [member],
  );
  const read = () => member?.current();
  return useSyncExternalStore(subscribe, read, read);
}

/** The games a manual shelf holds only through its manual order, which X takes out. */
function useManualOnly(shelf: Doc, smart: boolean, preview: boolean): ReadonlySet<number> {
  const { facade } = useScreen();
  const manual = Array.isArray(shelf.manualOrder) && shelf.manualOrder.length > 0;
  // The shelf as text, so the source resolves again only when the shelf changes.
  const asked = preview || !manual ? "" : JSON.stringify({ shelf, smart });
  const [outside, setOutside] = useState<ReadonlySet<number>>(NO_IDS);
  useEffect(() => {
    if (!asked) return setOutside(NO_IDS);
    const { shelf: draft, smart: isSmart } = JSON.parse(asked) as { shelf: Doc; smart: boolean };
    const order = draft.manualOrder as number[];
    const limit = (typeof draft.limit === "number" ? draft.limit : SMART_LIMIT) + order.length;
    const controller = new AbortController();
    facade
      .preview({ ...draft, manualOrder: [], limit }, { smart: isSmart, signal: controller.signal })
      .then(
        (source) => {
          if (controller.signal.aborted) return;
          const inSource = new Set(source.ids);
          setOutside(new Set(order.filter((id) => !inSource.has(id))));
        },
        () => {},
      );
    return () => controller.abort();
  }, [asked, facade]);
  return outside;
}

// The row's cards in order, for the Home's moves up and down; none while it is collapsed.
function useStepTargets(
  rows: HomeRows | undefined,
  id: string,
  items: readonly Item[],
  open: boolean,
) {
  useEffect(() => {
    if (!rows) return;
    const ids = open ? items.filter(isCard).map(cardId) : [];
    rows.cards.set(id, ids);
    return () => {
      if (rows.cards.get(id) === ids) rows.cards.delete(id);
    };
  }, [rows, id, items, open]);
}

// The row keeps the card whose menu is open.
function useMenuHold(rows: HomeRows | undefined, id: string, hold: ShownCards["hold"]) {
  useEffect(() => {
    if (!rows) return;
    const keep = (appId?: number) => hold("menu", appId === undefined ? undefined : String(appId));
    rows.holds.set(id, keep);
    return () => {
      if (rows.holds.get(id) === keep) rows.holds.delete(id);
    };
  }, [rows, id, hold]);
}

// A featured decoration makes the row one of wide and plain cards where the window follows the
// focus, so the window stands around the focused card however many of them come before it.
const wideCard = (followsFocus: boolean, shelf: Doc) =>
  followsFocus &&
  Array.isArray(shelf.syntheticCards) &&
  shelf.syntheticCards.some((card: Doc) => card.size === "featured");

const timingOf = (followsFocus: boolean, environment: EnvironmentPort | undefined) =>
  followsFocus ? environment : undefined;

const homeOnly = (rows: HomeRows | undefined, preview: boolean) => (preview ? undefined : rows);

// Whether the row's cards are on the page: open, held open, or collapsed without a title to show.
const cardsShown = (locked: boolean, look: RowLook, byUser: boolean, byRule: () => boolean) =>
  locked || look.hideShelfTitle || !(byUser || byRule());

const stepIn = (rows: HomeRows | undefined, id: string) =>
  rows ? (down: boolean) => rows.step(id, down) : undefined;

const heights = new Map<string, number>();

/** The cards' measures and corner as the row's variables, for its cards and its grey ones. */
function cardVars(measures: Measures, appearance: CardAppearance | undefined) {
  return {
    "--ds-card-w": `${measures.width}px`,
    "--ds-card-h": `${measures.height}px`,
    "--ds-card-art-h": `${Math.min(measures.artHeight, measures.height)}px`,
    "--ds-feat-w": `${measures.featuredWidth}px`,
    "--ds-feat-art-h": `${Math.min(measures.featuredArtHeight, measures.height)}px`,
    "--ds-card-gap": `${measures.gap}px`,
    // The client draws its cards at its own width and scales the whole row to the one measured.
    "--ds-card-scale": String(Math.round((measures.width / CARD_WIDTH) * 1000) / 1000),
    ...(appearance?.radius ? { "--ds-card-radius": appearance.radius } : {}),
  };
}

// A result still loading with nothing to show draws as no result yet, never as an empty row.
const drawnResult = (result: Result | undefined, count: number) =>
  result?.state === "loading" && count === 0 ? undefined : result;

// A row on the Home with its cards drawn comes to the middle when the focus comes into it.
const centers = (onHome: boolean, near: boolean, cards: number) => onHome && near && cards > 0;

// Under plain hiding the first row stays at the top, unless it fills the page.
const pinnedTop = (place: HeroPlace, hero: HeroLook) => place === "first" && !hero.fullPage;

/** Grey cards in the row's place, under its title. */
function Placeholder({
  shelf,
  count,
  hideTitle,
  vars,
  onNear,
}: {
  shelf: Doc;
  count: number;
  hideTitle: boolean;
  vars: ReturnType<typeof cardVars>;
  onNear?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => (onNear ? observeNear(root.current, onNear) : undefined), [onNear]);
  const id = String(shelf.id);
  const style = { ...vars, ...(onNear ? { minHeight: heights.get(id) } : {}) } as CSSProperties;
  return (
    <div
      ref={root}
      className="ds-shelf ds-shelf--placeholder"
      data-shelfid={id}
      aria-hidden="true"
      style={style}
    >
      {!hideTitle && typeof shelf.title === "string" && shelf.title ? (
        <div className="ds-shelf-title">
          <span>{shelf.title}</span>
        </div>
      ) : null}
      <div className="ds-row-scroll ds-row-scroll--placeholder" data-ds-part="row-cards">
        {Array.from({ length: Math.max(1, count) }, (_, i) => (
          <div key={i} className="ds-placeholder-card" />
        ))}
      </div>
    </div>
  );
}

type Item =
  | { readonly kind: "game"; readonly key: string; readonly app: LibraryApp }
  | { readonly kind: "outside"; readonly key: string; readonly appId: number }
  | { readonly kind: "refresh"; readonly key: string }
  | { readonly kind: "more"; readonly key: string }
  | { readonly kind: "rewind"; readonly key: string; readonly year: number }
  | {
      readonly kind: "decoration";
      readonly key: string;
      readonly card: Doc;
      readonly index: number;
    };

// A library game's card; on an online shelf, a game outside the library gets one too.
function gameItem(
  appId: number,
  apps: ReadonlyMap<number, LibraryApp>,
  online: boolean,
): Item | undefined {
  const app = apps.get(appId);
  if (app) return { kind: "game", key: String(appId), app };
  return online ? { kind: "outside", key: String(appId), appId } : undefined;
}

const cardId = (item: Item) => (item.kind === "game" ? item.app.appId : Number(item.key));
const isCard = (item: Item) => item.kind === "game" || item.kind === "outside";

/** Asks the names and prices of the outside games the row draws, unless it keeps to the records,
 *  and draws again as they come. */
function useOutsideGames(facade: Presentation, items: readonly Item[], kept: boolean): void {
  useSyncExternalStore(facade.online.subscribe, facade.online.version, facade.online.version);
  const outside = useMemo(
    () => items.flatMap((item) => (item.kind === "outside" ? [item.appId] : [])),
    [items],
  );
  useEffect(() => {
    if (outside.length && !kept) facade.online.show(outside);
  }, [facade, outside, kept]);
}

/** Where the row draws the discount badge on every card: the preview of an online shelf. */
function discountsOf(facade: Presentation, shelf: Doc, preview: boolean, look: RowLook) {
  return preview && isOnlineSource(shelf.source) && !look.hideDiscountBadge
    ? (appId: number) => facade.online.discount(appId)
    : undefined;
}

// What plugins add to the cards; the editor's preview shows none of it.
function pluginParts(facade: Presentation, doc: Doc, shelf: Doc, preview: boolean, t: Translate) {
  if (preview) return {};
  const why = recommendationWhy(facade.recommended, doc, shelf, "recommendationWhyOnCard", t);
  return { badges: facade.badges, why };
}

// The hero's status line says why a recommended game is there, where the user turned that on.
const statusOrWhy =
  (
    why: ((appId: number) => string | undefined) | undefined,
    status: (app: LibraryApp) => string | undefined,
  ) =>
  (app: LibraryApp) =>
    why?.(app.appId) ?? status(app);

const languageOf = (environment: EnvironmentPort | undefined) =>
  environment?.locale?.current() ?? "en";

function moreAction(shelf: Doc, preview: boolean, library: LibraryPort | undefined) {
  if (preview) return undefined;
  const store = storeOf(shelf.source);
  if (store) return () => library?.openStore?.(store === "wishlist" ? "wishlist" : "specials");
  return () => library?.openSource?.(shelf.source, String(shelf.title ?? ""));
}

// Refresh and View more; the recap's shelf of a year, a fixed list, has neither.
function endCards(shelf: Doc, doc: Doc, total: number | undefined, id: string): Item[] {
  if (shelfYear(shelf) !== undefined) return [];
  const ends: Item[] = [];
  if (showsRefresh(shelf, doc)) ends.push({ kind: "refresh", key: `${id}__refresh` });
  if (showsMore(shelf, doc, total)) ends.push({ kind: "more", key: `${id}__more` });
  return ends;
}

function rowLimit(shelf: Doc): number {
  if (isUnlimited(shelf)) return Number.POSITIVE_INFINITY;
  return typeof shelf.limit === "number" ? shelf.limit : SMART_LIMIT;
}

function itemsOf(
  shelf: Doc,
  doc: Doc,
  result: Result,
  apps: ReadonlyMap<number, LibraryApp>,
  limit: number,
) {
  const id = String(shelf.id);
  const online = isOnlineSource(shelf.source);
  const games: Item[] = [];
  for (const appId of result.ids) {
    const item = gameItem(appId, apps, online);
    if (item) games.push(item);
    if (games.length === limit) break;
  }
  if (games.length === 0) return games;
  const items = [...games, ...endCards(shelf, doc, result.total, id)];
  const decorations = Array.isArray(shelf.syntheticCards) ? (shelf.syntheticCards as Doc[]) : [];
  const placed = decorations
    .map((card, index) => ({ card, index }))
    .sort((a, b) => (Number(a.card.position) || 0) - (Number(b.card.position) || 0));
  for (const { card, index } of placed) {
    const at = Math.max(0, Math.min(items.length, Number(card.position) || 0));
    items.splice(at, 0, {
      kind: "decoration",
      key: `${id}__decoration__${at}__${items.length}`,
      card,
      index,
    });
  }
  return items;
}

// An online draft without games keeps the Refresh card alone, as its way to ask the store.
const orRefresh = (items: Item[], shelf: Doc, preview: boolean): Item[] =>
  items.length === 0 && preview && isOnlineSource(shelf.source)
    ? [{ kind: "refresh", key: `${String(shelf.id)}__refresh` }]
    : items;

// The recap's card closes the row, after its decorations; a row with no game has none.
const withRewind = (items: Item[], id: string, year: number | undefined): Item[] =>
  year === undefined || items.length === 0
    ? items
    : [...items, { kind: "rewind", key: `${id}__rewind`, year }];

const moreLabel = (shelf: Doc) => {
  const store = storeOf(shelf.source);
  return store ? `view_more_${store}` : "view_more";
};

export interface ShelfRowProps {
  /** The shelf or smart shelf as stored, or the editor's draft. */
  readonly shelf: Doc;
  readonly smart: boolean;
  readonly result: Result | undefined;
  /** Draws its cards at once rather than when it comes near the view. */
  readonly eager?: boolean;
  /** The Home keeps the row open. */
  readonly locked?: boolean;
  /** The editor's preview: smaller cards, and no button but A, which toggles the selection mark. */
  readonly preview?: boolean;
  /** Draws the games outside the library from what is kept, asking the store nothing. */
  readonly kept?: boolean;
  readonly selections?: ReadonlyMap<number, SelectionMark>;
  readonly onToggleSelection?: (appId: number) => void;
  /** The preview's Refresh card, which draws the draft again. */
  readonly onRefresh?: () => void;
  /** The card the user is moving, kept mounted wherever the row is scrolled. */
  readonly grabbed?: number;
  /** Moves a grabbed card one place; true when it took the press. */
  readonly onMove?: (appId: number, step: -1 | 1) => boolean;
  /** The first visible row under plain hiding, or the row right after it. */
  readonly place?: HeroPlace;
  /** Stacking from the top, so a row's rising art passes behind the row above. */
  readonly layer?: number;
}

export function ShelfRow({
  shelf,
  smart,
  result,
  eager = true,
  locked = false,
  preview = false,
  kept: fromKept = false,
  selections,
  onToggleSelection,
  onRefresh,
  grabbed,
  onMove,
  place = "plain",
  layer,
}: ShelfRowProps) {
  const { facade, edition } = useScreen();
  const t = useTexts();
  const stored = (useReading(facade.document) ?? {}) as Doc;
  // The preview draws the shelf's own look, as the editor holds it, without the global fields.
  const doc = preview ? NO_DOC : stored;
  useReading(facade.home);
  const { library, navigation, environment, storage } = facade.ports;
  // Every draw counts, for the renders per minute the Developer tab shows.
  useEffect(() => facade.measures.drawn());
  const menus = useContext(RowMenusContext);
  const kept = collapsedRows(storage);
  const collapsedByUser = useSyncExternalStore(
    kept.subscribe,
    () => kept.has(String(shelf.id)),
    () => kept.has(String(shelf.id)),
  );
  const apps = useApps(library);
  const appearance = useAppearance();
  const id = String(shelf.id);
  const limit = rowLimit(shelf);
  const look = rowLook(shelf, doc);
  const measures = preview
    ? PREVIEW_MEASURES
    : measuresOf(appearance?.measures, look.matchNativeSize);
  const manualOnly = useManualOnly(shelf, smart, preview);
  const homeRows = useContext(HomeRowsContext);
  const onHome = !!homeRows && !preview;
  const [near, setNear] = useState(eager);
  const onNear = useCallback(() => setNear(true), []);
  // The Home asks a far row to draw once the focus reaches the row above it.
  useEffect(() => {
    if (eager) setNear(true);
  }, [eager]);
  const [dimmed, setDimmed] = useState(false);
  const [focusedItem, setFocusedItem] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);

  const rewindYear = useRewindYear(shelf);
  const items = useMemo(() => {
    const drawn = result ? orRefresh(itemsOf(shelf, doc, result, apps, limit), shelf, preview) : [];
    return withRewind(drawn, id, rewindYear);
  }, [shelf, doc, result, apps, limit, id, rewindYear, preview]);
  useOutsideGames(facade, items, fromKept);
  const stepRows = homeOnly(homeRows, preview);
  useStepTargets(
    stepRows,
    id,
    items,
    cardsShown(locked, look, collapsedByUser, () => facade.home.collapsed(shelf)),
  );
  const pool = useMemo(() => result?.ids ?? [], [result]);
  const featured = useMemo(
    () => highlighted(shelf, pool, look.highlightRandom),
    [shelf, pool, look.highlightRandom],
  );
  const wide = useCallback(
    (item: Item, index: number) =>
      item.kind === "decoration"
        ? item.card.size === "featured"
        : isCard(item) &&
          (look.highlightAll || (look.highlightFirst && index === 0) || featured.has(cardId(item))),
    [look.highlightAll, look.highlightFirst, featured],
  );
  const followsFocus = edition.adaptiveWindow === true;
  const anyWide =
    look.highlightAll || look.highlightFirst || featured.size > 0 || wideCard(followsFocus, shelf);

  const cards = useMemo(
    (): RowCards => ({
      keys: items.map((item) => item.key),
      gap: measures.gap,
      slotWidth: measures.width + measures.gap,
      overscan: anyWide ? 9 : 6,
      ...(anyWide
        ? {
            wideSlotWidth: measures.featuredWidth + measures.gap,
            isWide: (i: number) => wide(items[i] as Item, i),
          }
        : {}),
    }),
    [items, measures.width, measures.gap, measures.featuredWidth, anyWide, wide],
  );
  const { shown, bring, hold, focused } = useCardWindow(
    scroller,
    cards,
    [near, result, collapsedByUser],
    timingOf(followsFocus, environment),
  );
  useMenuHold(stepRows, id, hold);
  const side = useSideMoves(scroller, id, navigation);
  useEffect(() => hold("grab", grabbed?.toString()), [hold, grabbed]);

  // The search finds the games the row draws, and lands on them through the row.
  const title = typeof shelf.title === "string" ? shelf.title : "";
  useEffect(() => {
    if (!onHome) return;
    const games = items.flatMap((item) =>
      item.kind === "game" && searchable(item.app.name)
        ? [{ appId: item.app.appId, name: item.app.name }]
        : [],
    );
    if (games.length === 0) return;
    facade.search.publish(id, title, games);
    return () => facade.search.unpublish(id);
  }, [onHome, items, id, title, facade]);
  useEffect(() => {
    if (!homeRows || preview) return;
    const reveal = (appId: number) => {
      const at = items.findIndex((item) => isCard(item) && cardId(item) === appId);
      if (at < 0) return false;
      setNear(true);
      bring(at);
      return true;
    };
    homeRows.reveals.set(id, reveal);
    return () => {
      if (homeRows.reveals.get(id) === reveal) homeRows.reveals.delete(id);
    };
  }, [homeRows, preview, items, id, bring]);
  useEffect(() => {
    const height = outer.current?.offsetHeight ?? 0;
    if (height > 0) heights.set(id, Math.round(height));
  });
  const hero = heroLook(shelf, doc, look, place === "first");
  useCentering(
    outer,
    centers(onHome, near, items.length),
    pinnedTop(place, hero),
    environment?.timers,
  );

  if (!smart && (shelf.enabled === false || shelf.hidden === true)) return null;
  const hideTitle = look.hideShelfTitle;
  const vars = cardVars(measures, appearance);
  const answer = drawnResult(result, items.length);
  if (!answer)
    return (
      <Placeholder shelf={shelf} count={Math.min(limit, 8)} hideTitle={hideTitle} vars={vars} />
    );
  if (items.length === 0) {
    // A shelf set to collapse when empty shows its collapsed title, so its place stays known.
    if (shelf.autoCollapseWhenEmpty === true && title && !hideTitle)
      return (
        <div className={cx("ds-shelf", appearance?.classes?.row)} data-shelfid={id}>
          <div
            className={cx("ds-shelf-title", appearance?.classes?.title)}
            data-ds-title-position={look.shelfTitlePosition}
          >
            <span>{`+ ${title}`}</span>
          </div>
        </div>
      );
    const source = (shelf.source ?? {}) as Doc;
    const sourceId = String(source.sourceId ?? "");
    const unknown = source.type === "external" && answer.absent.includes(`source ${sourceId}`);
    if (!sourceId || !unknown) return null;
    return (
      <div className="ds-shelf-unavailable">
        <div className="ds-shelf-unavailable__title">{String(shelf.title ?? "")}</div>
        <div className="ds-shelf-unavailable__text">⚠️ {t("shelf_source_unavailable")}</div>
      </div>
    );
  }
  if (!near)
    return (
      <Placeholder
        shelf={shelf}
        count={Math.min(items.length, 10)}
        hideTitle={hideTitle}
        vars={vars}
        onNear={onNear}
      />
    );

  const collapsed = !locked && (collapsedByUser || facade.home.collapsed(shelf));
  const toggle = () => {
    if (!locked) kept.set(id, !collapsed);
  };
  const hidden = new Set(Array.isArray(shelf.hiddenAppIds) ? (shelf.hiddenAppIds as number[]) : []);
  const row: CardRow = {
    shelfId: id,
    look,
    classes: appearance?.classes,
    clientMark: appearance?.compatibilityMark,
    buttons: cardButtons(doc),
    preview,
    refreshable: !preview || !!onRefresh,
    move: onMove,
    library,
    art: facade.art,
    describe: facade.describe,
    timers: environment?.timers,
    openMenu: menus && !preview ? (appId, index) => menus.card(id, appId, index) : undefined,
    openShelfMenu: menus && !preview && !smart ? (title) => menus.shelf(id, title) : undefined,
    family: environment?.device?.read().family,
    system: environment?.system,
    now: environment?.clock.now() ?? Date.now(),
    t,
    removable: manualOnly,
    hidden,
    sourceKind: (shelf.source as Doc | undefined)?.type as string | undefined,
    openAddress: facade.ports.hostPage?.openAddress?.bind(facade.ports.hostPage),
    usage: facade.usage,
    launches: facade.history,
    heard: onHome ? homeRows?.heard : undefined,
    discount: discountsOf(facade, shelf, preview, look),
    badgeModes: badgeModes(doc, shelf),
    ...pluginParts(facade, doc, shelf, preview, t),
    language: languageOf(environment),
    step: stepIn(stepRows, id),
    side,
    remove: (appId) => void facade.commands.removeGame(id, appId),
    toggleHidden: (appId) =>
      void facade.commands.change(id, {
        hiddenAppIds: hidden.has(appId)
          ? [...hidden].filter((x) => x !== appId)
          : [...hidden, appId],
      }),
    toggleHighlight(appId) {
      void facade.commands.change(id, highlightPatch(shelf, appId));
      // Saving draws the card again at its new width; the place's focus must stay on it.
      homeRows?.reveals.get(id)?.(appId);
      navigation?.focusApp(id, appId);
    },
  };
  const refresh = () => {
    if (onRefresh) return onRefresh();
    facade.refreshShelf(id);
    setDimmed(true);
    environment?.timers.set(DIM_MS, () => setDimmed(false));
  };
  const decorations = Array.isArray(shelf.syntheticCards) ? (shelf.syntheticCards as Doc[]) : [];
  const changeDecorations = (next: Doc[]) =>
    void facade.commands.change(id, { syntheticCards: next.length ? next : undefined });

  const card = (item: Item, index: number): ReactNode => {
    const isWide = wide(item, index);
    if (!inWindow(shown, index)) return <CardSlot key={item.key} featured={isWide} />;
    switch (item.kind) {
      case "game":
        return (
          <GameCard
            key={item.key}
            app={item.app}
            row={row}
            featured={isWide}
            index={index}
            selection={selections?.get(item.app.appId)}
            onToggleSelection={
              onToggleSelection ? () => onToggleSelection(item.app.appId) : undefined
            }
          />
        );
      case "outside":
        return (
          <OutsideCard
            key={item.key}
            appId={item.appId}
            name={facade.online.name(item.appId)}
            discount={facade.online.discount(item.appId)}
            row={row}
            featured={isWide}
            index={index}
          />
        );
      case "refresh":
        return (
          <RefreshCard
            key={item.key}
            row={row}
            online={isOnlineSource(shelf.source)}
            onRefresh={refresh}
          />
        );
      case "more":
        return (
          <MoreCard
            key={item.key}
            row={row}
            label={t(moreLabel(shelf))}
            onOpen={moreAction(shelf, preview, library)}
          />
        );
      case "rewind":
        return <RewindShelfCard key={item.key} row={row} year={item.year} />;
      case "decoration":
        return (
          <DecorationCard
            key={item.key}
            card={item.card}
            featured={isWide}
            row={row}
            remove={() => changeDecorations(decorations.filter((_, i) => i !== item.index))}
            toggleSize={() =>
              changeDecorations(
                decorations.map((c, i) =>
                  i === item.index
                    ? { ...c, size: c.size === "featured" ? "normal" : "featured" }
                    : c,
                ),
              )
            }
          />
        );
    }
  };

  // The focused card goes to the middle of the row, and the row to the middle of the Home.
  const center = (e: FocusEvent) => {
    const el = scroller.current;
    const card = (e.target as HTMLElement).closest?.(".ds-card");
    // Each item's box names it: the focused item is the hero's chosen card, and its box is where
    // the card sits in the row.
    const box = card?.closest<HTMLElement>(".ds-card-box");
    if (!el || !box || !el.contains(box)) return;
    setFocusedItem(box.dataset.dsItem);
    const game = items.find((item) => isCard(item) && item.key === box.dataset.dsItem);
    stepRows?.entered(id, game && cardId(game));
    side.at(box);
    focused(box.dataset.dsItem);
  };
  // The card that holds the focus stays mounted however the row is scrolled, until the focus goes
  // out of the row's cards.
  const release = (e: FocusEvent) => {
    if (scroller.current?.contains(e.relatedTarget as Node | null)) return;
    hold("focus", undefined);
    side.at(undefined);
  };

  const showsHero = !preview && heroShows(hero);
  const room = showsHero ? rowRoom(hero, place === "first") : { top: 0, bottom: 0 };
  const heroItems: HeroItem[] = items.map((item) =>
    item.kind === "game"
      ? { kind: "game", key: item.key, app: item.app }
      : item.kind === "decoration"
        ? { kind: "decoration", key: item.key, card: item.card }
        : { kind: "other", key: item.key },
  );
  const align = (value: unknown) =>
    value === "left" || value === "center" || value === "right" ? value : undefined;
  const labelAlign =
    align(doc.globalGameNamePosition) ??
    align(shelf.gameNamePosition) ??
    align(doc.globalPlaytimePosition) ??
    align(shelf.playtimePosition) ??
    "left";
  const friendsOf = (appId: number) =>
    look.friendsOverlay ? (library?.friendsIn?.(appId, look.friendsOverlayRecent).length ?? 0) : 0;
  const heroStatus = statusOrWhy(
    recommendationWhy(facade.recommended, doc, shelf, "recommendationWhyInHero", t),
    (app) => statusText(app, look, t, friendsOf(app.appId)),
  );

  const style = {
    ...vars,
    "--ds-desc-scale": look.descriptionScale,
    "--ds-label-room": `${labelRoom(look)}px`,
    ...(room.top ? { paddingTop: room.top } : {}),
    ...(room.bottom ? { paddingBottom: room.bottom } : {}),
    ...(layer !== undefined && showsHero ? { zIndex: layer } : {}),
  } as CSSProperties;
  return (
    <div
      ref={outer}
      className={cx("ds-shelf", dimmed && "ds-shelf--dimmed", appearance?.classes?.row)}
      data-shelfid={id}
      data-ds-recents={hookOn(place === "first")}
      data-ds-hide-other-badge={hookOn(look.hideNonSteamBadge)}
      data-ds-info-above={look.infoAbove ? "true" : undefined}
      data-ds-compact={look.hideStatusLine ? "true" : undefined}
      data-ds-hero={showsHero ? "true" : undefined}
      data-ds-full-page={showsHero && hero.fullPage ? "true" : undefined}
      style={style}
    >
      {showsHero ? (
        <Hero
          items={heroItems}
          focused={focusedItem}
          hero={hero}
          place={place}
          labelOf={(app) => ({
            name: app.name,
            status: heroStatus(app),
          })}
          labelAlign={labelAlign}
          descriptionWidth={measures.width * 4 + measures.gap * 3}
          outer={outer}
          scroller={scroller}
        />
      ) : null}
      {title && !hideTitle ? (
        collapsed ? (
          <ShFocusable
            className={cx("ds-shelf-title", appearance?.classes?.title)}
            data-ds-title-position={look.shelfTitlePosition}
            onActivate={toggle}
          >
            <span>{`+ ${title}`}</span>
          </ShFocusable>
        ) : (
          // Not a focus stop while open, as the controller goes from row to row by the cards.
          <button
            type="button"
            tabIndex={-1}
            className={cx(
              "ds-shelf-title",
              locked && "ds-shelf-title--locked",
              appearance?.classes?.title,
            )}
            data-ds-title-position={look.shelfTitlePosition}
            onClick={locked ? undefined : toggle}
          >
            <span>{title}</span>
          </button>
        )
      ) : null}
      {!collapsed || hideTitle ? (
        <ShFocusable
          elementRef={scroller}
          className="ds-row-scroll"
          data-ds-part="row-cards"
          role="list"
          aria-label={title}
          flow="horizontal"
          onFocus={center}
          onBlur={release}
        >
          {items.map((item, index) => (
            <div key={item.key} className="ds-card-box" data-ds-item={item.key}>
              {card(item, index)}
            </div>
          ))}
          <div className="ds-row-end" aria-hidden="true" />
        </ShFocusable>
      ) : null}
    </div>
  );
}

/** A shelf of the document drawn from its live result. */
export function LiveShelfRow({
  shelfId,
  smart,
  eager,
  locked,
  place,
  layer,
}: {
  shelfId: string;
  smart: boolean;
  eager?: boolean;
  locked?: boolean;
  place?: HeroPlace;
  layer?: number;
}) {
  const { facade } = useScreen();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const reading = useMemo(() => facade.shelf(shelfId), [facade, shelfId]);
  const result = useReading(reading);
  const list = (smart ? doc.smartShelves : doc.shelves) as Doc[] | undefined;
  const shelf = list?.find((s) => s?.id === shelfId);
  if (!shelf) return null;
  return (
    <ShelfRow
      shelf={shelf}
      smart={smart}
      result={result}
      eager={eager}
      locked={locked}
      place={place}
      layer={layer}
    />
  );
}
