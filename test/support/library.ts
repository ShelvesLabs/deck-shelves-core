// A Library port over plain records, and the reference world as the place would list it.
import type { FriendsActivity, LibraryApp, LibraryList, LibraryPort } from "../../src/ports";
import { deviceRecords, library as world } from "./snapshot";

type Neutral = Record<string, any>;

export interface FakeLibrary extends LibraryPort {
  load(): void;
  change(apps?: number[]): void;
  replace(apps: LibraryApp[]): void;
}

export function fakeLibrary(
  apps: LibraryApp[],
  more: { collections?: LibraryList[]; tabs?: LibraryList[]; friends?: FriendsActivity } = {},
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
    collections: () => more.collections ?? [],
    tabs: () => more.tabs ?? [],
    ...(more.friends ? { friends: () => more.friends as FriendsActivity } : {}),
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
const displayStatusOf = (a: Neutral): number | undefined =>
  a.status === undefined ? undefined : STATUS[a.status];

/** The world's app as the place lists it. */
export function placeApp(a: Neutral): LibraryApp {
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
    storage: a.libraryCategory ?? "internal",
    libraryFolder: a.libraryId,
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
  };
  return Object.fromEntries(Object.entries(app).filter(([, v]) => v !== undefined)) as never;
}

/** The reference world's library, collections, tab store and friends. */
export function worldLibrary(): FakeLibrary {
  const lib = world();
  const shortcutTags: Record<string, string[]> = lib.shortcutTags;
  const apps = lib.apps.map((a: Neutral) => {
    const tags = shortcutTags[String(a.appId)];
    return tags ? { ...placeApp(a), launcherTags: tags } : placeApp(a);
  });
  return fakeLibrary(apps, {
    collections: lib.collections,
    tabs: lib.tabs,
    friends: lib.friends,
  });
}

/** The world's game lists, prices and tags, as the core's features would give them. */
export function worldSources() {
  const records = deviceRecords();
  const storage = records.storage;
  const lists: Record<string, number[]> = {
    pinned_games: [...(storage["ds-pinned-games-v1"] ?? [])].reverse(),
    history_source: storage["ds-history-v1"] ?? [],
    temporary_queue_source: storage["ds-temp-queue-v1"] ?? [],
    session_queue_source: records.globals.__ds_session_queue ?? [],
  };
  const prices: Record<string, Neutral> = storage["ds-price-cache-v1"] ?? {};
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
