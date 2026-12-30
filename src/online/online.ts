// The online feature: the switches, the store requests and their records, what the two online
// sources give, the prices and catalog the `game` provider reads, and the store details,
// descriptions and screenshots of library games.
import type { CacheGroup } from "../diagnostics/caches";
import {
  type EnvironmentPort,
  type LibraryApp,
  type LibraryPort,
  type Logger,
  NetworkError,
  type NetworkPort,
  type StoragePort,
} from "../ports";
import { openDataCache } from "./cache";
import { type Catalog, catalog } from "./catalog";
import { type Details, platformOf, type StoreDetails, storeDetails } from "./details";
import { storeLanguages } from "./languages";
import { nameAsker } from "./names";
import { type Prices, prices } from "./prices";
import { type KeptIds, keptNames, type PerGame, whole } from "./records";
import { storeScreenshots } from "./screenshots";
import { decodeSearched, type StoreSearch, storeSearch } from "./search";
import { decodeEntities, storeApi } from "./store-api";
import { decodeIds, type WishlistReader, wishlistReader } from "./wishlist";

export type OnlineSource = "wishlist" | "store";
export const ONLINE_SOURCES: readonly OnlineSource[] = ["wishlist", "store"];

export const PRICE_FIELDS = ["game.price", "game.originalPrice", "game.discount"] as const;
const CATALOG_FIELDS = ["game.genres", "game.storeCategories", "game.storeCategoryIds"];
const OUTSIDE_CATALOG_FIELDS = ["game.vr", "game.playModes"];
const PRICED = [...PRICE_FIELDS, "game.pricesKnown"];
/** The fields a sort reads that the store details fill. */
export const SCORE_FIELDS = ["game.metacritic", "game.reviewPercent", "game.releaseDate"] as const;
const AVAILABLE = "game.availableHere";
const DETAILED = [...SCORE_FIELDS, AVAILABLE];
// The games a pass asks the store details of.
const A_PASS = 40;

// What the store's own records fill for a game the library does not list.
const STORE_FIELDS = [...PRICE_FIELDS, ...CATALOG_FIELDS, ...OUTSIDE_CATALOG_FIELDS];

/** The languages a game comes in, whole and by kind, and whether each kind's list is complete. */
export const LANGUAGE_FIELDS: ReadonlySet<string> = new Set([
  "game.languages",
  "game.interfaceLanguages",
  "game.audioLanguages",
  "game.subtitleLanguages",
  "game.interfaceLanguagesComplete",
  "game.audioLanguagesComplete",
  "game.subtitleLanguagesComplete",
]);

/** The fields a game the library does not list has a value for. */
export const OUTSIDE_FIELDS: ReadonlySet<string> = new Set([...STORE_FIELDS, ...LANGUAGE_FIELDS]);

/** The settings the switches read. */
export interface OnlineSwitches {
  readonly onlineFeaturesEnabled?: unknown;
  readonly offlineModeEnabled?: unknown;
  readonly onlineWishlistEnabled?: unknown;
  readonly onlineMetadataEnabled?: unknown;
}

export const onlineOn = (doc: OnlineSwitches | undefined) =>
  doc?.onlineFeaturesEnabled === true && doc.offlineModeEnabled !== true;

/** The store details fill the sorts' values with the metadata switch on, whatever the interface
 *  level, so a shelf keeps its order as the level changes. */
export const scoresOn = (doc: OnlineSwitches | undefined) =>
  onlineOn(doc) && doc?.onlineMetadataEnabled === true;

const sourceOn = (kind: OnlineSource, doc: OnlineSwitches | undefined) =>
  onlineOn(doc) && (kind === "store" || doc?.onlineWishlistEnabled !== false);

/** Which records arrived: the fields of these games, or of every game without ids. */
export interface OnlineChange {
  readonly fields: readonly string[];
  readonly ids?: readonly number[];
}

export interface OnlineOptions {
  readonly network?: NetworkPort;
  readonly storage?: StoragePort;
  readonly library?: LibraryPort;
  readonly environment: EnvironmentPort;
  readonly document: () => OnlineSwitches | undefined;
  readonly log?: Logger;
}

const COUNTRY = /^[a-z]{2}$/;

/** The store country the Network port gives, none until then and without one; asked at the
 *  start, and again by `ask` while no answer gave one. */
function storeCountry(network: NetworkPort | undefined) {
  let country: string | undefined;
  let asking = false;
  const ask = () => {
    if (country || asking || !network?.country) return;
    asking = true;
    void network.country().then(
      (given) => {
        const code = String(given ?? "").toLowerCase();
        if (COUNTRY.test(code)) country = code;
        asking = false;
      },
      () => {
        asking = false;
      },
    );
  };
  ask();
  return { current: () => country, ask };
}

interface Sources {
  readonly network?: NetworkPort;
  readonly wishlist: WishlistReader;
  readonly search: StoreSearch;
}

// A source's ids, or the failure as the resolver tells it apart.
async function idsOf(kind: OnlineSource, s: Sources) {
  if (!s.network) throw new NetworkError("offline");
  const found = kind === "wishlist" ? await s.wishlist.ids() : await s.search.ids();
  if ("ids" in found) return found;
  if (found.failure === "offline") throw new NetworkError("offline");
  throw new Error(`the ${kind} gave no games`);
}

function addAll(to: Set<number>, ids: readonly number[]) {
  for (const id of ids) to.add(id);
}

const outsideOf = (ids: readonly number[], library: readonly number[]) => {
  const listed = new Set(library);
  return ids.filter((id) => !listed.has(id));
};

const reads = (fields: ReadonlySet<string>, list: readonly string[]) =>
  list.some((f) => fields.has(f));

type Sized = { size(): number | Promise<number>; drop(): Promise<void> };

// A change of these fields, of these games or of every game; none when no game changed.
const changeOf = (fields: readonly string[], ids?: readonly number[]): OnlineChange | undefined =>
  ids?.length === 0 ? undefined : { fields, ...(ids ? { ids } : {}) };

function notifier() {
  const heard = new Set<(change: OnlineChange) => void>();
  let version = 0;
  return {
    tell(change: OnlineChange) {
      version += 1;
      for (const listener of [...heard]) listener(change);
    },
    version: () => version,
    subscribe(listener: (change: OnlineChange) => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
}

interface Loading {
  readonly prices: Prices;
  readonly catalog: Catalog;
  readonly details: Details;
  readonly apps: () => readonly LibraryApp[];
  readonly given: ReadonlySet<number>;
  readonly on: boolean;
}

// The library games the place gives no availability for and whose details were never asked.
function unavailable(l: Loading): LibraryApp[] {
  const open = l.apps().filter((app) => app.availableHere === undefined && !l.details.entry(app));
  return open.slice(0, A_PASS);
}

// The loads the fields a shelf reads need, none while the feature is off; each gives the games it
// wrote.
function loadsFor(
  fields: ReadonlySet<string>,
  asked: readonly number[],
  library: readonly number[],
  l: Loading,
): Promise<number[]>[] {
  if (!l.on) return [];
  const loads: Promise<number[]>[] = [];
  if (reads(fields, PRICE_FIELDS)) loads.push(l.prices.load(asked.filter((id) => l.given.has(id))));
  if (reads(fields, CATALOG_FIELDS)) loads.push(l.catalog.load([...asked, ...library]));
  if (reads(fields, OUTSIDE_CATALOG_FIELDS)) loads.push(l.catalog.load(outsideOf(asked, library)));
  if (fields.has(AVAILABLE)) loads.push(l.details.load(unavailable(l)));
  return loads;
}

// A game a sort still needs a value for: one the place does not give, with no details kept, which
// count as asked whatever the store gave.
const unscored = (app: LibraryApp, kept: StoreDetails | undefined) =>
  !kept &&
  (app.metacritic === undefined || app.reviewPercent === undefined || app.released === undefined);

function appsIn(ids: readonly number[], library: LibraryPort | undefined): LibraryApp[] {
  const byId = new Map((library?.apps() ?? []).map((app) => [app.appId, app] as const));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

const sumOf = async (records: readonly Sized[]) =>
  (await Promise.all(records.map((r) => r.size()))).reduce((a, b) => a + b, 0);

export function createOnline(o: OnlineOptions) {
  const now = () => o.environment.clock.now();
  const on = () => onlineOn(o.document());
  const store = storeCountry(o.network);
  const country = store.current;
  const api = storeApi(o.network, now, on);
  const names: PerGame<string> = keptNames(o.storage);
  const priceBook: Prices = prices(o.storage, api, now, country);
  const catalogBook: Catalog = catalog(o.storage, api, now);
  const details = storeDetails(o.storage, api, now);
  const shots = storeScreenshots(o.storage, api, now);
  const platform = platformOf(o.environment.system);
  const searched = whole(o.storage, "online-store-v1", decodeSearched);
  const wished = whole(o.storage, "online-wishlist-v1", decodeIds);
  const sources: Sources = {
    network: o.network,
    search: storeSearch({ api, record: searched, prices: priceBook, names, now, country, ...o }),
    wishlist: wishlistReader({ network: o.network, record: wished, ...o }),
  };
  const readers = { wishlist: sources.wishlist, store: sources.search };
  const askNames = nameAsker(api, names, now);
  const notes = notifier();
  const tell = (fields: readonly string[], ids?: readonly number[]) => {
    const change = changeOf(fields, ids);
    if (change) notes.tell(change);
  };
  const given = new Set<number>();
  // The games a source gave, and the prices its hints wrote: only those, so a shelf that reads
  // prices does not resolve again for nothing.
  const keep = (found: { ids: readonly number[]; priced?: readonly number[] }) => {
    addAll(given, found.ids);
    tell(PRICED, found.priced ?? []);
  };
  const cache = openDataCache(o.storage, o.environment);
  const languages = storeLanguages({
    cache,
    library: o.library,
    environment: o.environment,
    on,
    tell: (ids) => tell([...LANGUAGE_FIELDS], ids),
    log: o.log,
  });
  const groupOf = (records: Sized[]): CacheGroup => ({
    size: () => sumOf(records),
    async clear() {
      await Promise.all(records.map((r) => r.drop()));
      tell([...STORE_FIELDS, ...DETAILED, "game.name", "game.pricesKnown"]);
    },
  });

  return {
    on,
    prices: priceBook,
    catalog: catalogBook,
    details,
    names,
    /** What a source gives now; nothing while it is off. A failure rejects, a network one with
     *  the network's `offline`. */
    async source(kind: OnlineSource): Promise<readonly number[]> {
      if (!sourceOn(kind, o.document())) return [];
      const found = await idsOf(kind, sources);
      keep(found);
      return found.ids;
    },
    /** What a source has kept, without asking the store; nothing while it is off. */
    async kept(kind: OnlineSource): Promise<KeptIds> {
      if (!sourceOn(kind, o.document())) return { ids: [], outdated: false };
      await Promise.all([priceBook.record.ready(), names.ready()]);
      const found = await readers[kind].kept();
      addAll(given, found.ids);
      return found;
    },
    /** Whether an online source gave the game. */
    gave: (id: number) => given.has(id),
    /** The store's lists of the languages games come in. */
    languages,
    /** Reads the records the fields of a query answer from; the languages' only for a query that
     *  reads one, where the place gives the languages of games. */
    async ready(fields: readonly string[] = []) {
      const spoken = o.library?.languages && fields.some((field) => LANGUAGE_FIELDS.has(field));
      await Promise.all([
        priceBook.record.ready(),
        catalogBook.record.ready(),
        names.ready(),
        details.ready(),
        ...(spoken ? [languages.ready()] : []),
      ]);
    },
    /** Asks the data behind the fields a shelf reads: prices for the games the online sources
     *  gave, while the feature is on; the catalog for the games asked, or only for those outside
     *  the library when the shelf reads only VR or play modes. */
    async prefetch(
      fields: ReadonlySet<string>,
      asked: readonly number[],
      library: readonly number[],
    ) {
      await Promise.all([priceBook.record.ready(), catalogBook.record.ready(), details.ready()]);
      const loading: Loading = {
        prices: priceBook,
        catalog: catalogBook,
        details,
        apps: () => o.library?.apps() ?? [],
        given,
        on: on(),
      };
      const written = (await Promise.all(loadsFor(fields, asked, library, loading))).flat();
      if (written.length > 0)
        o.log?.debug("online: the store described games", { games: written.length });
      tell([...STORE_FIELDS, ...DETAILED, "game.pricesKnown"], written);
    },
    /** Before a shelf whose sort reads a value the store details fill sorts: asks the details of
     *  the first games that pass, lack one and were not asked; the games whose details came. */
    async beforeSort(fields: ReadonlySet<string>, passing: () => readonly number[]) {
      if (!scoresOn(o.document()) || !reads(fields, SCORE_FIELDS)) return [];
      await details.ready();
      const apps = appsIn(passing(), o.library);
      const open = apps.filter((app) => unscored(app, details.entry(app)));
      const written = await details.load(open.slice(0, A_PASS));
      tell(DETAILED, written);
      return written;
    },
    /** The kept details' metacritic, review share and release, while their switches are on. */
    scores: (app: LibraryApp) => (scoresOn(o.document()) ? details.entry(app) : undefined),
    /** Whether the store lists this device's platform for a game, while the feature is on. */
    availableHere(app: LibraryApp): boolean | undefined {
      const platforms = on() ? details.entry(app)?.platforms : undefined;
      return platforms?.[platform];
    },
    /** A game's short description from its store details, asked by its id; none while off. */
    async shortDescription(appId: number): Promise<string | undefined> {
      if (!on()) return undefined;
      const found = await details.of({ appId, name: "" });
      return found?.short ? decodeEntities(found.short) : undefined;
    },
    /** The store's screenshots of the games named, while the feature is on. */
    screenshots: (ids: readonly number[]) =>
      on() ? shots.of(ids) : Promise.resolve(new Map<number, readonly string[]>()),
    /** Asks what the cards of shown outside games draw, their names and prices, while on. */
    async show(ids: readonly number[]) {
      if (!on()) return;
      const [named, priced] = await Promise.all([askNames(ids), priceBook.load(ids)]);
      tell(
        ["game.name"],
        named.map(([id]) => id),
      );
      tell(PRICED, priced);
    },
    /** Refresh on an online shelf: the store search, wishlist, prices and names are asked again,
     *  each record answering until the store does, and the store country while none came. */
    async refresh() {
      store.ask();
      await Promise.all([priceBook.record.ready(), names.ready()]);
      for (const record of [searched, wished, priceBook.record, names]) record.renew();
      tell([...PRICED, "game.name"]);
    },
    groups: {
      store: groupOf([searched]),
      wishlist: groupOf([wished, priceBook.record]),
      metadata: groupOf([details.record, details.ids, names]),
      catalog: groupOf([catalogBook.record]),
      screenshots: groupOf([shots.record]),
      languages: languages.group,
    } satisfies Record<string, CacheGroup>,
    /** Ends the asking under way and writes the cache; it gives and keeps nothing afterwards. */
    async end() {
      languages.stop();
      await cache.end();
    },
    /** Rises with every change the feature tells. */
    version: notes.version,
    /** A game's discount above 0 and its formatted price, for the badge. */
    discount(id: number): { readonly discount: number; readonly formatted?: string } | undefined {
      const entry = priceBook.entry(id);
      return entry && !entry.unpriced && entry.discount > 0 ? entry : undefined;
    },
    subscribe: notes.subscribe,
  };
}

export type Online = ReturnType<typeof createOnline>;
