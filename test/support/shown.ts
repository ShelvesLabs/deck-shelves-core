// A core over a document, a collection and an account the test changes, with a count of each
// shelf's resolutions and plugins mounted through the global.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import { type Activation, type ActivationOptions, activate } from "../../src/activation";
import type { LibraryApp, LibraryList } from "../../src/ports";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc, Stored } from "../../src/settings/values";
import { manualEnvironment, memoryStorage } from "./fakes";
import { fakeHost } from "./host";
import { fakeLibrary } from "./library";

const RANGE = ">=5.0.0-0 <6.0.0";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", playtimeMinutes: 30 },
  { appId: 2, name: "Birch Hollow", playtimeMinutes: 300 },
  { appId: 3, name: "Copper Tide", playtimeMinutes: 0 },
  { appId: 4, name: "Dawn Relay", playtimeMinutes: 90 },
];

export const external = (sourceId: string) => ({ type: "external", sourceId });
export const collection = (collectionId = "c1") => ({ type: "collection", collectionId });
export const union = (...sources: Stored[]) => ({ type: "composite", combine: "union", sources });

export const shelf = (id: string, source: Doc, more: Doc = {}) => ({
  id,
  name: id,
  enabled: true,
  limit: 10,
  source,
  ...more,
});

export const smartShelf = (id: string, mode: string, more: Doc = {}) => ({
  id,
  name: id,
  enabled: true,
  mode,
  limit: 10,
  ...more,
});

function told() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tell() {
      for (const listener of [...listeners]) listener();
    },
    count: () => listeners.size,
  };
}

/** Each resolution from now on, by its shelf's id: the live shelves call the activation's
 *  resolver, so counting its calls counts them. */
export function counted(core: Activation): string[] {
  const calls: string[] = [];
  const { resolveShelf, resolveSmartShelf } = core.shelves;
  Object.assign(core.shelves, {
    resolveShelf(stored: Stored, o: object) {
      calls.push(String(stored.id));
      return resolveShelf(stored, o);
    },
    resolveSmartShelf(stored: Stored, o: object) {
      calls.push(String(stored.id));
      return resolveSmartShelf(stored, o);
    },
  });
  return calls;
}

/** Games named so that their order by name is their order by id. */
export const games = (count: number): LibraryApp[] =>
  Array.from({ length: count }, (_, i) => ({
    appId: i + 1,
    name: `Game ${String(i + 1).padStart(3, "0")}`,
    playtimeMinutes: 0,
  }));

export const listed = (id: string, appIds: number[]): LibraryList => ({ id, name: id, appIds });

interface World extends Partial<ActivationOptions> {
  readonly apps?: LibraryApp[];
  readonly collections?: LibraryList[];
}

export function shownWorld(extra: Doc = {}, world: World = {}) {
  const { apps = APPS, collections = [listed("c1", [1, 2])], ...more } = world;
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const host = fakeHost();
  const library = fakeLibrary(apps, { collections });
  const documentTold = told();
  const accountTold = told();
  let doc = { ...migrate(defaultSettings()), ...extra } as Doc;
  let account = "a";
  const core = activate({
    host,
    environment: env,
    library,
    document: { current: () => doc as never, subscribe: documentTold.subscribe },
    storage: memoryStorage(),
    journal: { records: [], next: 1 },
    account: { current: () => account, subscribe: accountTold.subscribe },
    ...more,
  });
  const calls = counted(core);
  return {
    env,
    host,
    core,
    library,
    calls,
    /** The global's own API, which no mount owns. */
    global: core.runtime.global.api,
    count: (id: string) => calls.filter((call) => call === id).length,
    settle: () => env.advance(0),
    /** The timers set and the document's listeners now. */
    costs: () => ({ timers: env.pending, document: documentTold.count() }),
    /** Puts a shelf on show as a row does. */
    show: (id: string) => core.live.subscribe(id, () => {}),
    change(next: Doc) {
      doc = { ...doc, ...next };
      documentTold.tell();
    },
    collect(appIds: number[]) {
      collections[0] = listed("c1", appIds);
      library.change(appIds);
    },
    switchAccount(next: string) {
      account = next;
      accountTold.tell();
    },
    /** Registers an integration and answers the handle its mount got, with its cancel. */
    mount(name: string, onMount: (api: DeckShelvesPublicAPI) => void = () => {}) {
      let handle: DeckShelvesPublicAPI | undefined;
      const cancel = host.deckShelves?.register({
        name,
        apiRange: RANGE,
        onMount(api) {
          handle = api;
          onMount(api);
        },
      });
      return { api: handle as unknown as DeckShelvesPublicAPI, cancel: cancel as () => void };
    },
  };
}
