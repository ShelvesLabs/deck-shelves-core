// The `game` data provider: the game criteria's fields and the core's own, read from the Library
// port, the game lists and the online feature. A value the place does not give is unknown, never
// zero or false. A game the library does not list has only what the online feature gives.
import type {
  DataCell,
  DataEnvelope,
  DataProviderDescriptor,
  FieldDescriptor,
} from "@deck-shelves/api";
import {
  addedTime,
  deviceRating,
  discountOf,
  FIELDS,
  friendOwners,
  friendsLastPlayed,
  friendsOwning,
  friendsPlayedRecently,
  friendsPlayingNow,
  friendsTrend,
  type GameField,
  installedOf,
  isShortcut,
  kindOf,
  knownTime,
  type LanguageValues,
  type ListedLanguages,
  languageValues,
  OPTIONS,
  PLATFORM_LANGUAGES,
  playModesOf,
  ratingOf,
  sizeInMiB,
  statusGroupsOf,
} from "@open-gaming-tools/game-criteria";
import type { CatalogEntry } from "../online/catalog";
import type { StoreDetails } from "../online/details";
import { type OnlineChange, OUTSIDE_FIELDS } from "../online/online";
import type { LibraryApp, LibraryPort } from "../ports";
import { type LibraryChange, listingMoved } from "../steady-library";
import { OFFICIAL_ALIASES } from "./definitions";

// For the editor, which offers the groups the `appStatus` type reads.
export { STATUS_GROUPS } from "@open-gaming-tools/game-criteria";

const NAMED_LANGUAGES = OPTIONS.gameLanguage?.[0]?.values ?? [];
/** The languages the `gameLanguage` type reads, for the editor: the platform's, then the others
 *  the store lists. */
export const GAME_LANGUAGES = {
  platform: PLATFORM_LANGUAGES,
  store: NAMED_LANGUAGES.filter((tag) => !PLATFORM_LANGUAGES.includes(tag)),
};

/** Online prices of one game, in whole currency units. */
export interface Price {
  readonly price: number;
  readonly originalPrice?: number;
  readonly discount?: number;
}

/** The apps the play history saw run without a network on this device. */
export interface PlayedOffline {
  has(appId: number): boolean;
  subscribe(listener: () => void): () => void;
}

const PLAYED_OFFLINE = "game.playedOffline";

export interface GameSources {
  readonly library: LibraryPort;
  /** The game lists' custom tags of a game. */
  readonly tags?: (appId: number) => readonly string[] | undefined;
  readonly prices?: (appId: number) => Price | undefined;
  /** Whether any price is kept at all; `prices` given stands for true without it. */
  readonly pricesKnown?: () => boolean;
  /** The store's catalog of a game. */
  readonly catalog?: (appId: number) => CatalogEntry | undefined;
  /** The kept name of a game outside the library. */
  readonly outsideName?: (appId: number) => string | undefined;
  /** The store details of a library game, for the values its sorts read. */
  readonly storeScores?: (app: LibraryApp) => StoreDetails | undefined;
  /** Whether the store lists this device's platform for a library game. */
  readonly availableByStore?: (app: LibraryApp) => boolean | undefined;
  /** Reads what the online records keep of the fields asked, before the first answer. */
  readonly ready?: (fields: readonly string[]) => Promise<void>;
  /** Hears the online records that arrived. */
  readonly onlineChanges?: (listener: (change: OnlineChange) => void) => () => void;
  /** Whether friends' activity may be read: it follows the online features. */
  readonly friendsAllowed?: () => boolean;
  /** The compatibility rating for this device's family; the Deck rating without one. */
  readonly ratingHere?: (app: LibraryApp) => string | undefined;
  readonly playedOffline?: PlayedOffline;
  /** The store's lists of the languages a game comes in, as far as they are kept. */
  readonly languageLists?: (appId: number) => ListedLanguages | undefined;
}

/** The sources as one query reads them: a game's languages are worked out once for its fields. */
interface Reading extends GameSources {
  readonly spoken: (appId: number) => LanguageValues;
}

type Value = boolean | number | string | readonly string[];
type Read = (app: LibraryApp, s: Reading) => Value | undefined;
type Field = Omit<GameField, "family">;

function reading(s: GameSources): Reading {
  const read = new Map<number, LanguageValues>();
  const spoken = (appId: number) => {
    const held =
      read.get(appId) ?? languageValues(s.library.languages?.of(appId), s.languageLists?.(appId));
    read.set(appId, held);
    return held;
  };
  return { ...s, spoken };
}

const spoken =
  (field: keyof LanguageValues): Read =>
  (a, s) =>
    s.spoken(a.appId)[field];

const friends = (s: GameSources) =>
  s.friendsAllowed?.() === false ? undefined : s.library.friends?.();
// The place's value, else the store details'.
const orStore =
  (own: (a: LibraryApp) => Value | undefined, kept: (d: StoreDetails) => Value | undefined): Read =>
  (a, s) => {
    const value = own(a);
    if (value !== undefined) return value;
    const details = s.storeScores?.(a);
    return details ? kept(details) : undefined;
  };
// The place's value, else the store catalog's.
const orCatalog =
  (own: (a: LibraryApp) => Value | undefined, kept: (c: CatalogEntry) => Value): Read =>
  (a, s) => {
    const entry = own(a) === undefined ? s.catalog?.(a.appId) : undefined;
    return entry ? kept(entry) : own(a);
  };
const installed = (a: LibraryApp) => installedOf(a.kind, a.installed, a.sizeOnDiskBytes);

const READ: Readonly<Partial<Record<string, Read>>> = {
  appId: (a) => a.appId,
  inLibrary: () => true,
  name: (a) => a.name,
  sortName: (a) => a.sortAs ?? a.name,
  installed,
  installedElsewhere: (a) => a.installedElsewhere,
  favorite: (a) => a.favorite === true,
  hidden: (a) => a.hidden === true,
  nonSteam: (a) => isShortcut(a.kind),
  updatePending: (a) => a.updatePending === true,
  cloudSaves: (a) => a.cloudSaves === true,
  familyShared: (a) => a.familyShared,
  owned: (a) => a.owned,
  availableHere: (a, s) => a.availableHere ?? s.availableByStore?.(a),
  streamed: (a) => a.streamed === true,
  friendsPlayedRecently: (a, s) => friendsPlayedRecently(friends(s), a.appId),
  friendsLastPlayed: (a, s) => friendsLastPlayed(friends(s), a.appId),
  kind: (a) => kindOf(a.kind),
  deckCompatibility: (a) => ratingOf(a.deckCompatibility),
  steamosCompatibility: (a) => ratingOf(a.steamosCompatibility),
  machineCompatibility: (a) => ratingOf(a.machineCompatibility),
  frameCompatibility: (a) => ratingOf(a.frameCompatibility),
  deviceCompatibility: (a, s) =>
    deviceRating(s.ratingHere !== undefined, s.ratingHere?.(a), a.deckCompatibility),
  controllerSupport: (a) => a.controllerSupport,
  vr: orCatalog(
    (a) => a.vr,
    (c) => (c.vrSupported ? "supported" : "none"),
  ),
  storage: (a) => a.storage,
  libraryFolder: (a) => a.libraryFolder,
  playtime: (a) => a.playtimeMinutes,
  playtimeTwoWeeks: (a) => a.playtimeTwoWeeksMinutes,
  lastPlayed: (a) => knownTime(a.lastPlayed),
  purchaseDate: (a) => knownTime(a.purchased),
  recentActivity: (a) => knownTime(a.recentActivity),
  added: (a) => addedTime(a.purchased, a.added),
  releaseDate: orStore(
    (a) => knownTime(a.released),
    (d) => d.released,
  ),
  sizeOnDisk: (a) => sizeInMiB(a.sizeOnDiskBytes, a.installed),
  metacritic: orStore(
    (a) => a.metacritic,
    (d) => d.metacritic,
  ),
  reviewPercent: orStore(
    (a) => a.reviewPercent,
    (d) => d.reviewPercent,
  ),
  achievementPercent: (a) => a.achievementPercent,
  achievementsUnlocked: (a) => a.achievementsUnlocked,
  friendsPlayingNow: (a, s) => friendsPlayingNow(friends(s), a.appId),
  friendsOwning: (a, s) => friendsOwning(friends(s), a.appId),
  friendsTrend: (a, s) => friendsTrend(friends(s), a.appId),
  // True while the place has price data at all; unknown without it.
  pricesKnown: (_a, s) => ((s.pricesKnown?.() ?? s.prices !== undefined) ? true : undefined),
  price: (a, s) => s.prices?.(a.appId)?.price,
  originalPrice: (a, s) => s.prices?.(a.appId)?.originalPrice,
  discount: (a, s) => discountOf(s.prices?.(a.appId)),
  genres: orCatalog(
    (a) => a.genres,
    (c) => c.genres,
  ),
  storeCategories: orCatalog(
    (a) => a.storeCategories,
    (c) => c.categories,
  ),
  storeCategoryIds: orCatalog(
    (a) => a.storeCategoryIds,
    (c) => (c.categoryIds ?? []).map(String),
  ),
  storeTags: (a) => a.storeTags,
  playModes: orCatalog((a) => a.playModes, playModesOf),
  franchise: (a) => a.franchise,
  launcher: (a) => a.launcher,
  developers: (a) => a.developers,
  publishers: (a) => a.publishers,
  collections: (a, s) =>
    s.library
      .collections()
      .filter((c) => c.appIds.includes(a.appId))
      .map((c) => c.id),
  statusGroups: (a) => statusGroupsOf(a.displayStatus, a.kind, installed(a)),
  displayStatus: (a) => a.displayStatus,
  friendOwners: (a, s) => friendOwners(friends(s), a.appId),
  customTags: (a, s) => (s.tags ? [...(s.tags(a.appId) ?? [])] : undefined),
  // Never false: a run the history did not see says nothing.
  playedOffline: (a, s) => (s.playedOffline?.has(a.appId) ? true : undefined),
  launcherTags: (a) => a.launcherTags,
  languages: spoken("languages"),
  interfaceLanguages: spoken("interfaceLanguages"),
  audioLanguages: spoken("audioLanguages"),
  subtitleLanguages: spoken("subtitleLanguages"),
  interfaceLanguagesComplete: spoken("interfaceLanguagesComplete"),
  audioLanguagesComplete: spoken("audioLanguagesComplete"),
  subtitleLanguagesComplete: spoken("subtitleLanguagesComplete"),
};

// The core's own fields: whether the price records hold any price, the game lists' tags and the
// runs without a network. The first two sit where the 3.x line listed them.
const OWN_AFTER: Readonly<Record<string, Field>> = {
  "game.recentActivity": {
    id: PLAYED_OFFLINE,
    type: { kind: "boolean" },
    uses: ["filter"],
    dependsOnAccount: true,
  },
  "game.friendsTrend": {
    id: "game.pricesKnown",
    type: { kind: "boolean" },
    uses: ["filter"],
    dependsOnAccount: true,
  },
  "game.friendOwners": {
    id: "game.customTags",
    type: { kind: "set" },
    uses: ["filter", "sort"],
    dependsOnAccount: true,
  },
};

// The contract's field type, member by member: the Engine's kind with its values or unit.
type ValueType<F> = F extends unknown ? Omit<F, Exclude<keyof FieldDescriptor, "type">> : never;

function valueType({ type, unit }: Field): ValueType<FieldDescriptor> {
  switch (type.kind) {
    case "enum":
      return { type: "enum", values: type.values };
    case "set":
      return type.values ? { type: "set", values: type.values } : { type: "set" };
    case "duration":
      // The catalog keeps its durations in minutes.
      return { type: "duration", unit: "minutes" };
    case "number":
      return unit ? { type: "number", unit } : { type: "number" };
    default:
      return { type: type.kind };
  }
}

const displayName = (name: string) =>
  name.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

function descriptor(field: Field): FieldDescriptor {
  const { id, uses, dependsOnAccount } = field;
  const name = id.slice("game.".length);
  return {
    ...valueType(field),
    uses,
    dependsOnAccount,
    id,
    scope: "game",
    displayName: displayName(name),
  };
}

export const GAME_FIELDS: readonly FieldDescriptor[] = FIELDS.flatMap((field) => {
  const own = OWN_AFTER[field.id];
  return own ? [field, own] : [field];
}).map(descriptor);

// A game the library does not list: its id, its kept name, and what the online feature gives.
function outsideValue(field: string, id: number, s: Reading): Value | undefined {
  if (field === "game.inLibrary") return false;
  if (field === "game.name" || field === "game.sortName") return s.outsideName?.(id);
  const read = READ[field.slice("game.".length)];
  return read && OUTSIDE_FIELDS.has(field) ? read({ appId: id, name: "" }, s) : undefined;
}

function cellValue(field: string, entity: string, app: LibraryApp | undefined, s: Reading) {
  // The id is known for any app asked, the ones the library does not list included.
  if (field === "game.appId") return Number(entity);
  if (!app) return outsideValue(field, Number(entity), s);
  return READ[field.slice("game.".length)]?.(app, s);
}

// Every call reads the whole library: the apps go straight into the map.
function byEntity(listed: readonly LibraryApp[]): Map<string, LibraryApp> {
  const apps = new Map<string, LibraryApp>();
  for (const app of listed) apps.set(String(app.appId), app);
  return apps;
}

// The games whose listing moved; every game for a change of the whole library.
const movedEntities = (change: LibraryChange) =>
  change.apps ? { entities: (change.listed ?? change.apps).map(String) } : {};

export function gameProvider(sources: GameSources): DataProviderDescriptor {
  return {
    id: "game",
    displayName: "Games",
    fields: GAME_FIELDS,
    aliases: OFFICIAL_ALIASES,
    async resolve(query): Promise<DataEnvelope> {
      await sources.ready?.(query.fields);
      const apps = byEntity(sources.library.apps());
      const read = reading(sources);
      const cells: Record<string, Record<string, DataCell>> = {};
      for (const entity of query.entities) {
        const row: Record<string, DataCell> = {};
        for (const field of query.fields) {
          const value = cellValue(field, entity, apps.get(entity), read);
          row[field] = value === undefined ? { known: false } : { known: true, value };
        }
        cells[entity] = row;
      }
      return { cells, complete: true };
    },
    subscribe(onChange) {
      const stops = [
        sources.library.subscribe((change) => {
          if (listingMoved(change)) onChange(movedEntities(change));
        }),
        sources.onlineChanges?.((change) =>
          onChange({
            fields: change.fields,
            ...(change.ids ? { entities: change.ids.map(String) } : {}),
          }),
        ),
        sources.playedOffline?.subscribe(() => onChange({ fields: [PLAYED_OFFLINE] })),
      ];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
  };
}
