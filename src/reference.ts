// The 3.4.2 reference world as a place would list it, for tests: each app as a Library port gives
// it, a Library port over the world, and the world's game lists, prices and tags. The world's files
// ship beside this entry, under `reference/fixtures/`. Also an invented year of history and alerts in
// every state, for a simulator or development build.
import type { AppLanguages, FriendsActivity, LibraryApp, LibraryList, LibraryPort } from "./ports";

export { withSampleAlerts } from "./alerts/sample";
export {
  type HistorySample,
  type SampleTarget,
  sampleYear,
  sampleYearOfUses,
} from "./history/sample";

const NONE: readonly never[] = [];

/** An app of the reference world, with the fields the fixture gives it. */
export interface WorldApp {
  /** The app's id. */
  appId: number;
  /** The app's name. */
  name: string;
  /** `game`, `shortcut` and the other kinds a library lists. */
  kind?: string;
  /** `ready`, `not-installed` or `update-queued`; a shortcut has none. */
  status?: string;
  /** The name to sort by. */
  sortAs?: string;
  /** Installed here. */
  installed?: boolean;
  /** Installed on another device of the account. */
  installedRemote?: boolean;
  /** In the favorites. */
  favorite?: boolean;
  /** Hidden from the library. */
  hidden?: boolean;
  /** An update waits. */
  updatePending?: boolean;
  /** Cloud saves are on. */
  cloudAvailable?: boolean;
  /** Can run on the device's platform. */
  availableOnPlatform?: boolean;
  /** The Steam Deck verdict. */
  deckCompatibility?: string;
  /** The SteamOS verdict. */
  steamosCompatibility?: string;
  /** The Steam Machine verdict. */
  machineCompatibility?: string;
  /** The Steam Frame verdict. */
  frameCompatibility?: string;
  /** The controller support level. */
  controllerSupport?: string;
  /** `internal`, `sd` for the device's card, `external` or `network`. */
  libraryCategory?: string;
  /** The library folder it is installed in. */
  libraryId?: string;
  /** Time played, in minutes. */
  playtimeMinutes?: number;
  /** Time played in the last two weeks, in minutes. */
  playtimeTwoWeeksMinutes?: number;
  /** When it was last played, as an ISO date. */
  lastPlayed?: string;
  /** When it was bought, as an ISO date. */
  purchasedAt?: string;
  /** Its last recorded activity, as an ISO date. */
  recentActivityAt?: string;
  /** When it entered the library, as an ISO date. */
  addedAt?: string;
  /** When it was released, as an ISO date. */
  releaseDate?: string;
  /** Space it takes on disk, in bytes. */
  sizeOnDiskBytes?: number;
  /** The Metacritic score. */
  metacritic?: number;
  /** The share of positive reviews. */
  reviewPercent?: number;
  /** The developer's name. */
  developer?: string;
  /** The publisher's name. */
  publisher?: string;
}

/** The world of `inputs/library.json`. */
export interface World {
  /** Every app of the world. */
  apps: WorldApp[];
  /** The collections, each with its app ids. */
  collections: (LibraryList & { appIds: number[] })[];
  /** The library tabs, each with its app ids. */
  tabs: (LibraryList & { appIds: number[] })[];
  /** What friends play: the apps now, by app id, and the apps played lately. */
  friends: { playingNow: Record<string, number>; playedRecently: number[] };
  /** The launcher tags of shortcuts, by app id. */
  shortcutTags: Record<string, string[]>;
  /** The ids of the streamed shortcuts. */
  streamed: number[];
  /** The store tag ids of each app, by app id. */
  storeTags: Record<string, number[]>;
  /** The client's name of each store tag, by id. */
  storeTagNames: Record<string, string>;
  /** The ids the external sources list, by source. */
  external: { sources: Record<string, number[]> };
}

interface PriceEntry {
  data?: { unpriced?: boolean; price: number; discount?: number };
}

/** The device's stored records and globals of `inputs/device-records.json`, by key. */
export interface DeviceRecords {
  /** The stored records, by key. */
  storage: {
    "ds-pinned-games-v1"?: number[];
    "ds-history-v1"?: number[];
    "ds-temp-queue-v1"?: number[];
    "ds-custom-tags-v1"?: Record<string, string[]>;
    "ds-price-cache-v1"?: Record<string, PriceEntry>;
    [key: string]: unknown;
  };
  /** The globals the earlier line kept on the page. */
  globals: { __ds_session_queue?: number[] };
}

/** A Library port over plain records, with calls that load and change it. */
export interface FakeLibrary extends LibraryPort {
  /** Marks the library loaded and tells the listeners. */
  load(): void;
  /** Tells the listeners the named apps changed, or all of them without ids. */
  change(apps?: number[]): void;
  /** Swaps in a new list of apps and tells the listeners. */
  replace(apps: LibraryApp[]): void;
}

/**
 * A Library port over `apps`, with `collections`, `tabs`, `friends` and `languages` in `more`;
 * `loaded` says whether it starts loaded. Its members `load`, `change` and `replace` move the data
 * and tell the listeners.
 */
export function fakeLibrary(
  apps: LibraryApp[],
  more: {
    collections?: LibraryList[];
    tabs?: LibraryList[];
    friends?: FriendsActivity;
    languages?: AppLanguages;
  } = {},
  loaded = true,
): FakeLibrary {
  let current = apps;
  let isLoaded = loaded;
  const listeners = new Set<(change: { apps?: readonly number[] }) => void>();
  const tell = (change: { apps?: readonly number[] }) => {
    for (const l of [...listeners]) l(change);
  };
  return {
    get loaded() {
      return isLoaded;
    },
    apps: () => current,
    collections: () => more.collections ?? NONE,
    tabs: () => more.tabs ?? NONE,
    ...(more.friends ? { friends: () => more.friends as FriendsActivity } : {}),
    ...(more.languages ? { languages: more.languages } : {}),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      isLoaded = true;
      tell({});
    },
    change(ids) {
      tell(ids ? { apps: ids } : {});
    },
    replace(next) {
      current = next;
      tell({});
    },
  };
}

const time = (iso: unknown) => (typeof iso === "string" ? Date.parse(iso) : undefined);
const STATUS: Record<string, number> = { ready: 11, "not-installed": 9, "update-queued": 19 };

// The world names a Steam app's status; a shortcut has none.
const displayStatusOf = (a: WorldApp): number | undefined =>
  a.status === undefined ? undefined : STATUS[a.status];

const internalFolder = (a: WorldApp) =>
  a.installed === true && a.kind !== "shortcut" ? "internal-0" : undefined;
// The card, and any other drive, is external.
const kindOf = (category = "internal") =>
  category === "internal" || category === "network" ? category : "external";

/** An installed Steam app is in the internal folder unless it names its own; an app not installed
 *  and a shortcut are in none. */
export function folderOf(a: WorldApp): { libraryFolder?: string; storage?: string } {
  const folder = a.libraryId ?? internalFolder(a);
  return folder ? { libraryFolder: folder, storage: kindOf(a.libraryCategory) } : {};
}

/** The store's tags of an app, by id and by the client's name of each. */
export function storeTagsOf(a: WorldApp, world: World): string[] | undefined {
  const ids = world.storeTags?.[String(a.appId)];
  if (!ids) return undefined;
  return [...ids.map(String), ...ids.map((id) => world.storeTagNames[String(id)] ?? "")];
}

// What the world says of an app beyond its own record.
function aroundApp(a: WorldApp, world: World): Record<string, unknown> {
  return {
    ...folderOf(a),
    storeTags: storeTagsOf(a, world),
    launcherTags: world.shortcutTags[String(a.appId)],
    streamed: world.streamed?.includes(a.appId) || undefined,
  };
}

/** The world's app as the place lists it. */
export function placeApp(a: WorldApp, world: World): LibraryApp {
  const app: Record<string, unknown> = {
    appId: a.appId,
    name: a.name,
    sortAs: a.sortAs,
    kind: a.kind,
    installed: a.installed,
    installedElsewhere: a.installedRemote === true,
    favorite: a.favorite,
    hidden: a.hidden,
    updatePending: a.updatePending,
    cloudSaves: a.cloudAvailable,
    availableHere: a.availableOnPlatform,
    displayStatus: displayStatusOf(a),
    deckCompatibility: a.deckCompatibility,
    steamosCompatibility: a.steamosCompatibility,
    machineCompatibility: a.machineCompatibility,
    frameCompatibility: a.frameCompatibility,
    controllerSupport: a.controllerSupport,
    // The client gives every app a playtime, 0 for one never played.
    playtimeMinutes: a.playtimeMinutes ?? 0,
    playtimeTwoWeeksMinutes: a.playtimeTwoWeeksMinutes ?? 0,
    lastPlayed: time(a.lastPlayed),
    purchased: time(a.purchasedAt),
    recentActivity: time(a.recentActivityAt),
    added: time(a.addedAt),
    released: time(a.releaseDate),
    sizeOnDiskBytes: a.sizeOnDiskBytes,
    metacritic: a.metacritic,
    reviewPercent: a.reviewPercent,
    developers: a.developer ? [a.developer] : undefined,
    publishers: a.publisher ? [a.publisher] : undefined,
    ...aroundApp(a, world),
  };
  return Object.fromEntries(Object.entries(app).filter(([, v]) => v !== undefined)) as never;
}

/** The world's library, collections, tab store and friends. */
export function referenceLibrary(world: World): FakeLibrary {
  return fakeLibrary(
    world.apps.map((a) => placeApp(a, world)),
    { collections: world.collections, tabs: world.tabs, friends: world.friends },
  );
}

/** The world's game lists, prices and tags, as the core's features would give them. */
export function referenceSources(records: DeviceRecords) {
  const storage = records.storage;
  const lists: Record<string, number[]> = {
    pinned_games: [...(storage["ds-pinned-games-v1"] ?? [])].reverse(),
    history_source: storage["ds-history-v1"] ?? [],
    temporary_queue_source: storage["ds-temp-queue-v1"] ?? [],
    session_queue_source: records.globals.__ds_session_queue ?? [],
  };
  const prices = storage["ds-price-cache-v1"] ?? {};
  return {
    lists: (id: string) => lists[id],
    tags: (appId: number) => storage["ds-custom-tags-v1"]?.[String(appId)] ?? [],
    prices: (appId: number) => {
      const data = prices[String(appId)]?.data;
      return data && !data.unpriced
        ? { price: data.price / 100, discount: data.discount ?? 0 }
        : undefined;
    },
  };
}
