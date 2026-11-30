// One activation of the core's domain: the public registry, the data broker, the official
// providers registered through the public calls, the shelf resolver and the runtime global.
import { type Broker, createBroker } from "./broker/broker";
import { dataProviderReason } from "./broker/catalog";
import type { GameLists } from "./game-lists/lists";
import type {
  AccountPort,
  AppEventsPort,
  DeviceReadings,
  EnvironmentPort,
  LibraryPort,
  StoragePort,
} from "./ports";
import { type ShelfSearch, shelfSearch } from "./home/search";
import { deviceSession } from "./providers/device";
import { type OfficialSources, registerOfficial } from "./providers/official";
import { ownedApi } from "./public-api/api";
import { contractVersionOf } from "./public-api/range";
import { type DocumentSource, documentReads } from "./public-api/reads";
import { registerStatistics } from "./usage/providers";
import { type Host, type Journal, type Runtime, startRuntime } from "./public-api/runtime";
import { CORE } from "./registry/official";
import { createRegistry, type Registry } from "./registry/registry";
import { defaultSettings, migrate, type SettingsDocument } from "./settings/model";
import { type RecipeAnswers, recipeAnswers } from "./shelves/answers";
import { gatherer } from "./shelves/gather";
import { type LiveShelves, liveShelves } from "./shelves/live";
import { type ShelfResolver, shelfResolver } from "./shelves/resolve";
import { type Visibility, visibility } from "./visibility/visibility";

// The version of the contract package the core is built with.
declare const __CONTRACT_PACKAGE_VERSION__: string;

export const CONTRACT_VERSION = contractVersionOf(__CONTRACT_PACKAGE_VERSION__);

export interface ActivationOptions
  extends Pick<
    OfficialSources,
    "lists" | "tags" | "prices" | "friendsAllowed" | "ratingHere" | "online"
  > {
  /** The global object the runtime installs its global on. */
  readonly host: Host;
  readonly environment: EnvironmentPort;
  readonly library: LibraryPort;
  readonly account?: AccountPort;
  readonly appEvents?: AppEventsPort;
  readonly document?: DocumentSource;
  /** Keeps the recipes' answers across restarts. */
  readonly storage?: StoragePort;
  /** The game lists feature; stands for `lists`, `tags` and `listChanges` when given. */
  readonly gameLists?: GameLists;
  /** Hears the game lists that changed, by list id. */
  readonly listChanges?: (listener: (lists: readonly string[]) => void) => () => void;
  /** The document the live shelves follow, without the saves `shelfChanges` tells of. */
  readonly shelfDocument?: DocumentSource;
  readonly shelfChanges?: (listener: (shelfId: string) => void) => () => void;
  /** Hears a plugin's refresh of one shelf, besides the live shelves resolving it again. */
  readonly refreshShelf?: (id: string) => void;
  readonly pluginVersion?: string;
  readonly locale?: string;
  /** Seeds the random orders; the activation's own when left out. */
  readonly seed?: () => number;
  readonly contractVersion?: string;
  readonly journal?: Journal;
  /** The apps the client's own recents row shows now, for the core's search. */
  readonly recentsRow?: () => readonly number[];
  /** The shelf the recents row shows in place of the client's, and its games, for the search. */
  readonly recentsShelf?: () => { readonly title: string; readonly games: readonly number[] };
}

export interface Activation {
  readonly registry: Registry;
  readonly broker: Broker;
  readonly shelves: ShelfResolver;
  readonly live: LiveShelves;
  /** The visibility and trigger rules over the device's readings. */
  readonly rules: Visibility;
  readonly runtime: Runtime;
  /** The smart recipes' kept answers. */
  readonly answers: RecipeAnswers;
  /** The core's search provider and the games the Home's rows publish to it. */
  readonly search: ShelfSearch;
  /** Readings a developer simulates over the device's, for this activation. */
  readonly simulation: {
    current(): Partial<DeviceReadings>;
    set(readings: Partial<DeviceReadings>): void;
  };
  teardown(): Promise<void>;
}

function withGameLists(o: ActivationOptions): ActivationOptions {
  const lists = o.gameLists;
  if (!lists) return o;
  return {
    ...o,
    lists: (id) => lists.list(id),
    tags: (appId) => lists.tagsOf(appId),
    listChanges: (listener) => lists.subscribe(listener),
  };
}

const fixedDocument = (doc: SettingsDocument): DocumentSource => ({
  current: () => doc,
  subscribe: () => () => {},
});

export function activate(options: ActivationOptions): Activation {
  const o = withGameLists(options);
  const registry = createRegistry({ dataProvider: dataProviderReason });
  const broker = createBroker({ registry, environment: o.environment, account: o.account });
  const stops: (() => void)[] = [];
  // The library's cells wait for its first listing, so a library still loading never reads empty.
  if (!o.library.loaded) {
    broker.hold("game");
    stops.push(
      o.library.subscribe(() => {
        if (o.library.loaded) broker.release("game");
      }),
    );
  }
  if (o.listChanges)
    stops.push(
      o.listChanges((lists) => {
        if (lists.includes("custom_tags"))
          broker.invalidate("game", { fields: ["game.customTags"] });
      }),
    );
  if (o.appEvents) {
    stops.push(
      o.appEvents.subscribe((event) => {
        if (event.kind === "suspend") broker.suspend();
        if (event.kind === "resume") broker.resume();
      }),
    );
  }
  const startSeed = o.environment.clock.now();
  const seed = o.seed ?? (() => startSeed);
  const gather = gatherer(broker, () => o.library.apps().map((a) => a.appId));
  const answers = recipeAnswers({ storage: o.storage, environment: o.environment });
  const shelves = shelfResolver({
    registry,
    library: o.library,
    environment: o.environment,
    gather,
    seed,
    answers,
    account: () => o.account?.current() ?? "",
  });
  const contractVersion = o.contractVersion ?? CONTRACT_VERSION;
  const document = o.document ?? fixedDocument(migrate(defaultSettings()));
  const live = liveShelves({
    resolver: shelves,
    document: o.shelfDocument ?? document,
    shelfChanges: o.shelfChanges,
    registry,
    broker,
    library: o.library,
    environment: o.environment,
    account: o.account,
    appEvents: o.appEvents,
    listChanges: o.listChanges,
    answers,
  });
  const reads = documentReads({
    document,
    registry,
    refreshShelf: (id) => {
      o.refreshShelf?.(id);
      live.refresh(id);
    },
    environment: () => ({
      pluginVersion: o.pluginVersion ?? "",
      apiVersion: Number.parseInt(contractVersion, 10),
      contractVersion,
      locale: o.locale ?? "en",
      isGamepadUi: true,
    }),
  });
  const session = deviceSession({
    offlineMode: () => document.current()?.offlineModeEnabled === true,
    onDocument: (listener) => document.subscribe(listener),
    appEvents: o.appEvents,
    library: o.library,
  });
  const official = ownedApi(CORE, registry, reads);
  registerOfficial(official.api, { ...o, gather, seed, session });
  registerStatistics(official.api, { ...o, document });
  const search = shelfSearch({
    document: () => document.current() as Record<string, unknown> | undefined,
    recentsRow: o.recentsRow,
    recentsShelf: o.recentsShelf,
    name: (appId) => o.library.apps().find((a) => a.appId === appId)?.name,
  });
  official.api.registerSearchProvider(search.provider);
  const rules = visibility({ registry, broker, environment: o.environment });
  const runtime = startRuntime({
    host: o.host,
    registry,
    reads,
    environment: o.environment,
    contractVersion,
    journal: o.journal,
  });
  let ended: Promise<void> | undefined;
  return {
    registry,
    broker,
    shelves,
    live,
    rules,
    runtime,
    answers,
    search,
    simulation: {
      current: () => session.simulated(),
      set: (readings) => session.simulate(readings),
    },
    teardown() {
      ended ??= (async () => {
        rules.teardown();
        live.teardown();
        answers.teardown();
        await runtime.teardown();
        official.invalidate();
        official.release();
        for (const stop of stops) stop();
        session.teardown();
        broker.teardown();
      })();
      return ended;
    },
  };
}
