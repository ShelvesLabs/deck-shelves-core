// The apps' art as the Library port gives it: asked once per app, asked again after each change the
// port tells for that app, and the last answer kept for a read that needs it at once. The port is
// heard from the first ask until the end. The book also keeps, for the activation, the address that
// last loaded for each app and kind until a change for the app, and the addresses that did not
// load. The store's art kept on the device stands in for the store's address once it is at hand.
import type { ArtStore } from "@shelveslabs/data/art";
import type { AppArt, EnvironmentPort, LibraryPort, Logger } from "../ports";

export const NO_ART: AppArt = { portrait: [], header: [], hero: [], logo: [], icon: [] };

export type ArtKind = keyof AppArt;

export interface ArtBook {
  /** The app's art, asked of the port the first time and again after a change; none without the
   *  art member. */
  ask(appId: number): Promise<AppArt> | undefined;
  /** What the port last answered for the app, without asking. */
  known(appId: number): AppArt | undefined;
  /** Hears each change the port tells, once the asked art is dropped. */
  subscribe(listener: () => void): () => void;
  /** Notes an address that did not load. */
  missed(address: string): void;
  /** The addresses still worth trying, in order, the one that last loaded for the app's kind
   *  first. */
  untried(addresses: readonly string[], appId?: number, kind?: ArtKind): readonly string[];
  /** Notes the address that loaded for the app's kind. */
  loaded(appId: number, kind: ArtKind, address: string): void;
  /** Where to draw an address: the device's copy of a store image when one is in memory. */
  drawn(address: string): string;
  /** Where to draw an address once the device's copy is read, or the address itself. */
  ready(address: string): Promise<string>;
  /** Tells that none of an app's addresses loaded. */
  ranOut(appId: number): void;
  end(): void;
}

export interface ArtBookOptions {
  readonly log?: Logger;
  /** Its network reading: the store's misses are tried again once the network is back. */
  readonly device?: EnvironmentPort["device"];
  /** The store's art kept on the device. */
  readonly images?: ArtStore;
}

// Enough for every card of a large library, one miss each.
const MISSES_KEPT = 2000;

// The store's addresses can load later; the client's own carry the art's revision instead.
const fromStore = (address: string) => /^https?:/i.test(address);

const kindKey = (appId: number, kind: ArtKind) => `${appId}:${kind}`;

function firstOf(addresses: readonly string[], first: string | undefined): readonly string[] {
  if (!first || !addresses.includes(first)) return addresses;
  return [first, ...addresses.filter((a) => a !== first)];
}

function missBook() {
  const misses = new Set<string>();
  return {
    add(address: string) {
      misses.delete(address);
      misses.add(address);
      if (misses.size > MISSES_KEPT) misses.delete(misses.values().next().value as string);
    },
    has: (address: string) => misses.has(address),
    forgetStore() {
      for (const address of [...misses]) if (fromStore(address)) misses.delete(address);
    },
    clear: () => misses.clear(),
  };
}

// Calls `back` each time the network reading turns up again.
function networkBack(device: ArtBookOptions["device"], back: () => void): () => void {
  if (!device) return () => {};
  let up = device.read().networkUp;
  return device.subscribe(() => {
    const now = device.read().networkUp;
    if (now === true && up === false) back();
    up = now;
  });
}

// An image the user just set comes before the one that loaded last, which is still a candidate:
// the named apps, or every app when none is named, start from their first address again.
function forgetLoaded(lastLoaded: Map<string, string>, apps: readonly number[]) {
  for (const key of [...lastLoaded.keys()]) {
    const appId = Number(key.slice(0, key.indexOf(":")));
    if (apps.length === 0 || apps.includes(appId)) lastLoaded.delete(key);
  }
}

export function artBook(library: LibraryPort | undefined, options: ArtBookOptions = {}): ArtBook {
  const asked = new Map<number, Promise<AppArt>>();
  const answered = new Map<number, AppArt>();
  const lastLoaded = new Map<string, string>();
  const misses = missBook();
  const heard = new Set<() => void>();
  const stops: (() => void)[] = [];
  let ended = false;

  // A change that names no app, or names none, may have renewed every app's art.
  const drop = (apps: readonly number[] | undefined) => {
    if (!apps?.length) return asked.clear();
    for (const appId of apps) asked.delete(appId);
  };
  const renewed = (apps: readonly number[] | undefined) => {
    if (!apps) return;
    forgetLoaded(lastLoaded, apps);
    if (apps.length === 0) misses.forgetStore();
  };
  const change = (apps: readonly number[] | undefined) => {
    drop(apps);
    renewed(apps);
    for (const listener of [...heard]) listener();
  };
  const follow = (port: LibraryPort) => {
    if (stops.length > 0) return;
    stops.push(port.subscribe((c) => change(c.apps)));
    stops.push(networkBack(options.device, misses.forgetStore));
  };
  // An answer a newer ask has replaced is not kept.
  const fetch = (port: LibraryPort, appId: number) => {
    const made: Promise<AppArt> = (port.art?.(appId) ?? Promise.resolve(NO_ART))
      .catch(() => NO_ART)
      .then((art) => {
        if (!ended && (asked.get(appId) ?? made) === made) answered.set(appId, art);
        return art;
      });
    return made;
  };

  return {
    ask(appId) {
      if (!library?.art || ended) return undefined;
      follow(library);
      const art = asked.get(appId) ?? fetch(library, appId);
      asked.set(appId, art);
      return art;
    },
    known: (appId) => answered.get(appId),
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    missed: misses.add,
    untried(addresses, appId, kind) {
      const left = addresses.filter((a) => !misses.has(a));
      return appId === undefined || !kind
        ? left
        : firstOf(left, lastLoaded.get(kindKey(appId, kind)));
    },
    loaded(appId, kind, address) {
      lastLoaded.set(kindKey(appId, kind), address);
      if (fromStore(address)) options.images?.keep(address);
    },
    drawn: (address) => (fromStore(address) && options.images?.peek(address)) || address,
    ready: (address) =>
      fromStore(address) && options.images ? options.images.ask(address) : Promise.resolve(address),
    ranOut: (appId) => options.log?.debug("art: no address of the app loaded", { appId }),
    end() {
      ended = true;
      for (const stop of stops.splice(0)) stop();
      asked.clear();
      answered.clear();
      lastLoaded.clear();
      misses.clear();
      heard.clear();
    },
  };
}
