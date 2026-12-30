// How one row draws, from the shelf's look fields and the global ones: what it hides, where each
// text goes, which cards are featured, which end cards follow, and what each card button does.
import type { CardMeasures, LibraryApp } from "../../ports";
import type { ShPressButton } from "@shelveslabs/ui";
import { isUnlimited } from "../../settings/shelves";
import { isOnlineSource, storeOf } from "../../settings/sources";

type Doc = Record<string, unknown>;
export type Position = "left" | "center" | "right";
export type Alignment = "top" | "center" | "bottom";

export interface RowLook {
  readonly lightMode: boolean;
  readonly hideStatusLine: boolean;
  readonly hideNewBadge: boolean;
  readonly hideDiscountBadge: boolean;
  readonly hideCompatIcons: boolean;
  readonly hideNonSteamBadge: boolean;
  readonly hideShelfTitle: boolean;
  readonly hideGameNames: boolean;
  readonly hideInstallIndicator: boolean;
  readonly enableLogo: boolean;
  readonly enableIcon: boolean;
  readonly enableDescription: boolean;
  readonly descriptionBelowLogo: boolean;
  readonly descriptionPosition: Position;
  readonly descriptionScale: number;
  readonly iconVerticalAlign: Alignment;
  readonly shelfTitlePosition: Position;
  readonly gameNamePosition: Position;
  readonly playtimePosition: Position;
  readonly matchNativeSize: boolean;
  readonly highlightFirst: boolean;
  readonly highlightAll: boolean;
  readonly highlightRandom: boolean;
  readonly infoAbove: boolean;
  readonly friendsOverlay: boolean;
  readonly friendsOverlayRecent: boolean;
}

const POSITIONS: readonly unknown[] = ["left", "center", "right"];
const ALIGNMENTS: readonly unknown[] = ["top", "center", "bottom"];

const either = (global: unknown, own: unknown) => global === true || own === true;

function choice<T>(valid: readonly unknown[], global: unknown, own: unknown, fallback: T): T {
  if (valid.includes(global)) return global as T;
  return valid.includes(own) ? (own as T) : fallback;
}

function clamped(global: unknown, own: unknown, low: number, high: number, fallback: number) {
  const value = typeof global === "number" ? global : typeof own === "number" ? own : undefined;
  return value === undefined ? fallback : Math.max(low, Math.min(high, value));
}

/** An online shelf's games come from a store, so its status line and install mark never show. */
export const isOnlineShelf = (shelf: Doc) => {
  const type = (shelf.source as Doc | undefined)?.type;
  return type === "wishlist" || type === "store";
};

export function rowLook(shelf: Doc, doc: Doc): RowLook {
  const online = isOnlineShelf(shelf);
  const lightMode = doc.lightModeEnabled === true;
  const hide = (field: string, forced = false) =>
    either(doc[`global${field}`], shelf[field.charAt(0).toLowerCase() + field.slice(1)]) || forced;
  const enable = (field: string) => !lightMode && hide(field);
  return {
    lightMode,
    hideStatusLine: hide("HideStatusLine", online),
    hideNewBadge: hide("HideNewBadge"),
    hideDiscountBadge: hide("HideDiscountBadge"),
    hideCompatIcons: hide("HideCompatIcons"),
    hideNonSteamBadge: hide("HideNonSteamBadge"),
    hideShelfTitle: hide("HideShelfTitle"),
    hideGameNames: hide("HideGameNames"),
    hideInstallIndicator: hide("HideInstallIndicator", online),
    enableLogo: enable("EnableLogo"),
    enableIcon: enable("EnableIcon"),
    enableDescription: enable("EnableDescription"),
    descriptionBelowLogo: hide("DescriptionBelowLogo"),
    descriptionPosition: choice(
      POSITIONS,
      doc.globalDescriptionPosition,
      shelf.descriptionPosition,
      "left",
    ),
    descriptionScale:
      clamped(doc.globalDescriptionScale, shelf.descriptionScale, 100, 200, 100) / 100,
    iconVerticalAlign: choice(
      ALIGNMENTS,
      doc.globalIconVerticalAlign,
      shelf.iconVerticalAlign,
      "top",
    ),
    shelfTitlePosition: choice(
      POSITIONS,
      doc.globalShelfTitlePosition,
      shelf.shelfTitlePosition,
      "left",
    ),
    gameNamePosition: choice(POSITIONS, doc.globalGameNamePosition, shelf.gameNamePosition, "left"),
    playtimePosition: choice(POSITIONS, doc.globalPlaytimePosition, shelf.playtimePosition, "left"),
    matchNativeSize: either(doc.globalMatchNativeSize, shelf.matchNativeSize),
    highlightFirst: either(doc.globalHighlightFirst, shelf.highlightFirst),
    highlightAll: either(doc.globalHighlightAll, shelf.highlightAll),
    highlightRandom: either(doc.globalHighlightRandom, shelf.highlightRandom),
    infoAbove: either(doc.globalGameInfoAbove, shelf.gameInfoAbove),
    friendsOverlay: either(doc.globalFriendsPlayingOverlay, shelf.friendsPlayingOverlay),
    friendsOverlayRecent: either(
      doc.globalFriendsPlayingOverlayRecent,
      shelf.friendsPlayingOverlayRecent,
    ),
  };
}

// FNV-1a over the shelf id, then mixed with each game, so the pick holds for the same games.
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h;
}

function mix(seed: number, n: number): number {
  const h = seed ^ n;
  return (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
}

/** The apps the shelf lists as featured, and a quarter of its games with random highlight. */
export function highlighted(
  shelf: Doc,
  pool: readonly number[],
  random: boolean,
): ReadonlySet<number> {
  const listed = Array.isArray(shelf.highlightedAppIds)
    ? (shelf.highlightedAppIds as number[])
    : [];
  if (!random || pool.length === 0) return new Set(listed);
  const seed = seedOf(typeof shelf.id === "string" && shelf.id ? shelf.id : "shelf");
  const scored = pool.map((id) => ({ id, h: mix(seed, id) })).sort((a, b) => a.h - b.h);
  const picked = new Set(
    scored.slice(0, Math.max(1, Math.round(pool.length * 0.25))).map((s) => s.id),
  );
  for (const id of listed) picked.add(id);
  return picked;
}

export const REFRESHABLE_MODES: readonly string[] = [
  "random_pick",
  "time_of_day",
  "spare_time",
  "recently_played",
];

const firstSort = (sort: unknown) => (Array.isArray(sort) ? sort[0] : sort);

// The recipe whose end cards a row has: a smart source's, or a smart shelf's own.
function recipeOf(shelf: Doc): unknown {
  const source = (shelf.source ?? {}) as Doc;
  if (source.type === "smart") return source.mode;
  return source.type ? undefined : shelf.mode;
}

/** Whether the shelf ends with a Refresh card. */
export function showsRefresh(shelf: Doc, doc: Doc): boolean {
  if (doc.globalHideRefreshCard === true || shelf.hideRefreshCard === true) return false;
  const source = (shelf.source ?? {}) as Doc;
  const recipe = recipeOf(shelf);
  if (recipe !== undefined) return REFRESHABLE_MODES.includes(recipe as string);
  if (isOnlineSource(source)) return true;
  const filterSort =
    source.type === "filter" ? (source.filter as Doc | undefined)?.sort : undefined;
  return firstSort(shelf.sort) === "random" || firstSort(filterSort) === "random";
}

const limitOf = (shelf: Doc) => (typeof shelf.limit === "number" ? shelf.limit : 0);
const hidesMore = (shelf: Doc, doc: Doc) =>
  doc.globalHideSeeMore === true || shelf.hideSeeMore === true;

/** Whether the shelf ends with a View more card, given how many games matched. An unlimited shelf
 *  keeps it as its way to the library. A shelf of one store always leads there; one of two has no
 *  single page to open. */
export function showsMore(shelf: Doc, doc: Doc, total: number | undefined): boolean {
  if (hidesMore(shelf, doc) || recipeOf(shelf) !== undefined) return false;
  const store = storeOf(shelf.source);
  if (store) return store !== "mixed";
  return isUnlimited(shelf) || total === undefined || total > limitOf(shelf);
}

const NEW_WINDOW_MS = 14 * 86_400_000;

// A game arrives when it is bought; a shortcut, which has no purchase, by the client's last
// activity on it, else when it was added.
const arrival = (app: LibraryApp) => app.purchased || app.recentActivity || app.added || 0;

export const isNewToLibrary = (app: LibraryApp, now: number) => {
  const at = arrival(app);
  return at > 0 && now - at < NEW_WINDOW_MS;
};

export function formatPlaytime(minutes: number | undefined): string | undefined {
  if (!minutes || minutes <= 0) return undefined;
  if (minutes < 60) return `${minutes}min`;
  return `${(minutes / 60).toFixed(1).replace(".", ",")} h`;
}

/** The device's rating of an app for the device's family. */
export function ratingHere(app: LibraryApp, family: string | undefined): string | undefined {
  if (family === "frame") return app.frameCompatibility ?? app.deckCompatibility;
  if (family === "machine") return app.machineCompatibility ?? app.deckCompatibility;
  return app.deckCompatibility;
}

export interface Measures {
  readonly width: number;
  readonly height: number;
  readonly artHeight: number;
  readonly gap: number;
  readonly featuredWidth: number;
  readonly featuredArtHeight: number;
}

export const CARD_WIDTH = 134;
export const CARD_HEIGHT = 201;
const CARD_GAP = 12;
// A featured card of the client is 430 pixels wide beside a 134 pixel portrait.
const FEATURED_RATIO = 3.21;

// At least 8 so no theme merges two cards, at most half a card against a bad measurement.
const gapFor = (gap: number, width: number) => Math.min(Math.max(gap, 8), width * 0.5);

/** The editor's preview draws smaller cards, the featured ones as much wider as the Home's. */
export const PREVIEW_MEASURES: Measures = {
  width: 78,
  height: 110,
  artHeight: 110,
  gap: 8,
  featuredWidth: Math.round(78 * FEATURED_RATIO),
  featuredArtHeight: 110,
};

export function measuresOf(given: CardMeasures | undefined, matchNative: boolean): Measures {
  if (!given || !matchNative) {
    return {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      artHeight: CARD_HEIGHT,
      gap: gapFor(CARD_GAP, CARD_WIDTH),
      featuredWidth: Math.round(CARD_WIDTH * FEATURED_RATIO),
      featuredArtHeight: CARD_HEIGHT,
    };
  }
  const artHeight = given.artHeight ?? given.height;
  return {
    width: given.width,
    height: given.height,
    artHeight,
    gap: gapFor(given.gap, given.width),
    featuredWidth: given.featuredWidth ?? Math.round(given.width * FEATURED_RATIO),
    featuredArtHeight: given.featuredArtHeight ?? artHeight,
  };
}

/** The room under the cards for their name, status line and description. */
export function labelRoom(look: RowLook): number {
  let total = 16;
  if (!look.hideGameNames) total += 22;
  if (!look.hideStatusLine) total += 18;
  if (look.enableDescription && !look.descriptionBelowLogo) total += 38;
  return Math.max(total + 8, 60);
}

export type CardAction = "hide" | "highlight" | "quick";

const BINDING: Record<CardAction, string> = {
  hide: "cardHideRemove",
  highlight: "cardHighlightToggle",
  quick: "cardQuickLaunch",
};
/** The card's action a binding names; none for one that is not a card's. */
export const cardActionOf = (binding: string | undefined): CardAction | undefined =>
  (Object.keys(BINDING) as CardAction[]).find((action) => BINDING[action] === binding);

const DEFAULT_TOKEN: Record<CardAction, string> = { hide: "X", highlight: "Y", quick: "VIEW" };

const BUTTON_OF: Record<string, ShPressButton> = {
  X: "SECONDARY",
  Y: "OPTIONS",
  L1: "BUMPER_LEFT",
  R1: "BUMPER_RIGHT",
  L2: "TRIGGER_LEFT",
  R2: "TRIGGER_RIGHT",
  VIEW: "SELECT",
  SELECT: "SELECT",
  DPAD_UP: "DIR_UP",
  DPAD_DOWN: "DIR_DOWN",
  DPAD_LEFT: "DIR_LEFT",
  DPAD_RIGHT: "DIR_RIGHT",
};

/** The name a binding gives a button. */
export const nameOfButton = (button: ShPressButton): string | undefined =>
  Object.keys(BUTTON_OF).find((name) => BUTTON_OF[name] === button);

/** The button of each card action: the user's single-button binding, the default, or none. */
export function cardButtons(doc: Doc): Partial<Record<CardAction, ShPressButton>> {
  if (doc.cardActionShortcutsEnabled === false) return {};
  const off = new Set(Array.isArray(doc.buttonBindingsDisabled) ? doc.buttonBindingsDisabled : []);
  const bound = (doc.buttonBindings ?? {}) as Doc;
  const out: Partial<Record<CardAction, ShPressButton>> = {};
  for (const action of Object.keys(BINDING) as CardAction[]) {
    const key = BINDING[action];
    if (off.has(key)) continue;
    const token = key in bound ? bound[key] : DEFAULT_TOKEN[action];
    if (typeof token !== "string" || token.includes("+")) continue;
    const button = BUTTON_OF[token.trim().toUpperCase()];
    if (button) out[action] = button;
  }
  return out;
}

/** The patch that toggles a card's highlight on its shelf. */
export function highlightPatch(shelf: Doc, appId: number): Doc {
  const ids = Array.isArray(shelf.highlightedAppIds) ? (shelf.highlightedAppIds as number[]) : [];
  const listed = ids.includes(appId);
  const byAll = shelf.highlightAll === true;
  if (!listed && !byAll) return { highlightedAppIds: [...ids, appId] };
  const patch: Doc = {};
  if (listed) patch.highlightedAppIds = ids.filter((id) => id !== appId);
  if (byAll) patch.highlightAll = false;
  return patch;
}
