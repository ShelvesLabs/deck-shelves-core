// One activation of the core's domain: the public registry, the data broker, the official
// providers registered through the public calls, the shelf resolver and the runtime global.
import { type Broker, createBroker } from "./broker/broker";
import { dataProviderReason } from "./broker/catalog";
import type { GameLists } from "./game-lists/lists";
import type {
  AccountPort,
  AppEvent,
  AppEventsPort,
  ArtCache,
  DeviceReadings,
  EarlierRecordsPort,
  EnvironmentPort,
  LibraryPort,
  Logger,
  StoragePort,
} from "./ports";
import { type FocusedCard, focusedCard } from "./home/focused-card";
import { type FilterSearch, filterSearch } from "./home/filter-search";
import { type ShelfSearch, shelfSearch } from "./home/search";
import { gameOnline } from "./online/fields";
import { type Online, SCORE_FIELDS } from "./online/online";
import { keptSources, type OwnedOptions, registerOnlineSources } from "./online/sources";
import { deviceSession } from "./providers/device";
import { type OfficialSources, registerOfficial } from "./providers/official";
import { ownedApi } from "./public-api/api";
import { type CardBadges, cardBadges } from "./badges/badges";
import { type ShelfExplain, shelfExplanations } from "./public-api/explain";
import { type Recommended, recommended, registerRecommended } from "./recommendations/recommended";
import { type Snoozes, snoozes } from "./recommendations/snoozes";
import { mountReads } from "./public-api/mount-reads";
import { contractVersionOf } from "./public-api/range";
import {
  type DocumentSource,
  documentReads,
  environmentOf,
  integrationOn,
} from "./public-api/reads";
import { shelfResults } from "./public-api/results";
import { type PluginTexts, pluginTexts } from "./public-api/translations";
import { type HistoryAnswers, historyProvider } from "./history/provider";
import { registerStatistics } from "./usage/providers";
import type { ShelfHistoryDay } from "./usage/statistics";
import {
  type Host,
  type Journal,
  journalOf,
  type Runtime,
  type RuntimeOptions,
  startRuntime,
} from "./public-api/runtime";
import { CORE } from "./registry/official";
import { createRegistry, type Registry } from "./registry/registry";
import { defaultSettings, migrate, type SettingsDocument } from "./settings/model";
import { type RecipeAnswers, recipeAnswers } from "./shelves/answers";
import { type RandomDraws, randomDraws } from "./shelves/draws";
import { definitionsOf } from "./shelves/aliases";
import { schemaOf } from "./shelves/schema";
import { type ArtBook, artBook } from "./shelves/art";
import { type FieldsInUse, fieldsInUse } from "./shelves/fields-in-use";
import { judgedTrees, ruleFields } from "./visibility/judged";
import { type Gather, gatherer } from "./shelves/gather";
import { type LiveShelves, liveShelves } from "./shelves/live";
import { type ShelfResolver, shelfResolver } from "./shelves/resolve";
import { sourceReason } from "./shelves/source-parameters";
import { type StoppedShelves, stoppedShelves } from "./shelves/stopped";
import { registerSharing, type Sharing } from "./sharing/register";
import { type Visibility, visibility } from "./visibility/visibility";

// The version of the contract package the core is built with.
declare const __CONTRACT_PACKAGE_VERSION__: string;

export const CONTRACT_VERSION = contractVersionOf(__CONTRACT_PACKAGE_VERSION__);

export interface ActivationOptions
  extends Pick<
    OfficialSources,
    | "lists"
    | "tags"
    | "prices"
    | "friendsAllowed"
    | "ratingHere"
    | "online"
    | "playedOffline"
    | "playedYears"
    | "languageLists"
  > {
  /** The global object the runtime installs its global on. */
  readonly host: Host;
  readonly environment: EnvironmentPort;
  readonly library: LibraryPort;
  /** The store's art kept on the device. */
  readonly images?: ArtCache;
  /** The account the shelves, their kept answers and the broker follow, by its key. */
  readonly account?: AccountPort;
  /** What a data provider is told of the account: a value derived for it. */
  readonly providerAccount?: (provider: string) => Promise<unknown>;
  readonly appEvents?: AppEventsPort;
  readonly document?: DocumentSource;
  /** Keeps the recipes' answers and the shelves' random draws across restarts. */
  readonly storage?: StoragePort;
  /** Where a random shelf looks for the order the earlier line drew for it. */
  readonly earlierRecords?: EarlierRecordsPort;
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
  /** The version shown now, read in place of `pluginVersion` when it can change after the start. */
  readonly shownVersion?: () => string;
  readonly locale?: string;
  /** Seeds the random orders, each draw a shelf keeps included; the activation's own and a new one
   *  per draw when left out. */
  readonly seed?: () => number;
  readonly contractVersion?: string;
  readonly journal?: Journal;
  /** The apps the client's own recents row shows now, for the core's search. */
  readonly recentsRow?: () => readonly number[];
  /** The shelf the recents row shows in place of the client's, and its games, for the search. */
  readonly recentsShelf?: () => { readonly title: string; readonly games: readonly number[] };
  /** The online feature: the wishlist and store sources, and the prices and catalog. */
  readonly onlineData?: Online;
  /** The shelves' days the history kept, for the statistics over time. */
  readonly shelfDays?: () => Promise<readonly ShelfHistoryDay[]>;
  /** What the history answers about a period, once it is open. */
  readonly history?: () => HistoryAnswers | undefined;
  /** Whether this copy holds the public API's global, and its changes; held without it. */
  readonly publicApi?: RuntimeOptions["held"];
  readonly log?: Logger;
}

/**
 * One activation of the domain over the ports: the registry, the shelves and the runtime, with what
 * the editions and screens read from them.
 */
export interface Activation {
  /** The registrations: official recipes and providers, and the plugins'. */
  readonly registry: Registry;
  /** The reads of the game data the shelves resolve over. */
  readonly broker: Broker;
  /** Resolves a shelf into its apps. */
  readonly shelves: ShelfResolver;
  /** One broker snapshot of the apps asked, as the shelves read them. */
  readonly gather: Gather;
  /** Shelves resolved while someone listens, with their changes. */
  readonly live: LiveShelves;
  /** The shelves stopped so they could not hold the client. */
  readonly stopped: StoppedShelves;
  /** What the shelves on show read, for the place; the editors' previews count too. */
  readonly fieldsInUse: FieldsInUse;
  /** The visibility and trigger rules over the device's readings. */
  readonly rules: Visibility;
  /** The public API's runtime: the registrations of plugins and the global. */
  readonly runtime: Runtime;
  /** The smart recipes' kept answers. */
  readonly answers: RecipeAnswers;
  /** The shelves' kept random draws. */
  readonly draws: RandomDraws;
  /** The core's search provider and the games the Home's rows publish to it. */
  readonly search: ShelfSearch;
  /** The saved filters as the Home's search finds them. */
  readonly filterSearch: FilterSearch;
  /** What this copy shares with the other copies of the plugin. */
  readonly sharing: Sharing;
  /** The card of the Home's area that holds the focus, which the area tells. */
  readonly focusedCard: FocusedCard;
  /** The apps' art the cards draw, which the public API reads too. */
  readonly art: ArtBook;
  /** The texts plugins gave, which the screens look up after their own. */
  readonly texts: PluginTexts;
  /** Why a game is or is not on a shelf, as the public API tells it. */
  readonly explain: ShelfExplain;
  /** The Recommended source's games and why each is there. */
  readonly recommended: Recommended;
  /** The recommendations put off with "Not now". */
  readonly snoozes: Snoozes;
  /** The badges plugins put on the cards. */
  readonly badges: CardBadges;
  /** Readings a developer simulates over the device's, for this activation. */
  readonly simulation: {
    current(): Partial<DeviceReadings>;
    set(readings: Partial<DeviceReadings>): void;
  };
  /** Stops everything the activation started; a second call does nothing. */
  teardown(): Promise<void>;
}

// "Not now" stays for the session where the place keeps nothing.
const NO_STORAGE: StoragePort = {
  read: () => Promise.resolve(undefined),
  write: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};

// The Recommended source with its put off games, and the cards' badges, each reading only the
// integrations left on.
function pluginMarks(o: ActivationOptions, registry: Registry, on: (owner: string) => boolean) {
  const putOff = snoozes({
    storage: o.storage ?? NO_STORAGE,
    clock: o.environment.clock,
    account: o.account,
  });
  return {
    snoozes: putOff,
    recommendations: recommended({ registry, snoozes: putOff, on }),
    badges: cardBadges({ registry, timers: o.environment.timers, on }),
  };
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

// The store details a sort asked for came: the broker reads those cells again, whoever listens.
function sortData(online: Online | undefined, broker: Broker) {
  if (!online) return undefined;
  return async (fields: ReadonlySet<string>, passing: () => readonly number[]) => {
    const came = await online.beforeSort(fields, passing);
    if (came.length)
      broker.invalidate("game", { fields: [...SCORE_FIELDS], entities: came.map(String) });
    return came.length > 0;
  };
}

const fixedDocument = (doc: SettingsDocument): DocumentSource => ({
  current: () => doc,
  subscribe: () => () => {},
});

// A library that says it is loaded can still be listing its apps; one that lists none this long
// after has none.
const EMPTY_LIBRARY_MS = 10_000;

interface Listing {
  readonly timers: EnvironmentPort["timers"];
  /** Told once the games are let go, so the shelves that resolved meanwhile resolve again. */
  readonly released: () => void;
  readonly log?: Logger;
}

// The library's cells read loading until it lists an app, so one still loading never reads empty.
function holdGamesUntilListed(library: LibraryPort, broker: Broker, listing: Listing) {
  const listed = () => library.loaded && library.apps().length > 0;
  if (listed()) return undefined;
  broker.hold("game");
  let empty: (() => void) | undefined;
  const release = () => {
    stop();
    empty?.();
    broker.release("game");
    listing.log?.debug("library: the shelves read its games", { apps: library.apps().length });
    listing.released();
  };
  const heard = () => {
    if (listed()) release();
    else if (library.loaded) empty ??= listing.timers.set(EMPTY_LIBRARY_MS, release);
  };
  const stop = library.subscribe(heard);
  heard();
  return () => {
    stop();
    empty?.();
  };
}

const customTagsChange = (broker: Broker) => (lists: readonly string[]) => {
  if (lists.includes("custom_tags")) broker.invalidate("game", { fields: ["game.customTags"] });
};

const suspendWith = (broker: Broker) => (event: AppEvent) => {
  if (event.kind === "suspend") broker.suspend();
  if (event.kind === "resume") broker.resume();
};

function heardBy() {
  const listeners = new Set<() => void>();
  return {
    add(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tell() {
      for (const listener of [...listeners]) listener();
    },
  };
}

/**
 * One activation of the domain over the library, the environment and the optional sources. Most
 * editions go through `startCore`, which adds the user's state; this is for one that needs only the
 * shelves and the public API.
 *
 * @example
 * ```ts
 * import { activate } from "@deck-shelves/core/integrations";
 *
 * const activation = activate({ host: window, environment, library });
 * // on unload
 * await activation.teardown();
 * ```
 */
export function activate(options: ActivationOptions): Activation {
  const o = withGameLists(options);
  const registry = createRegistry({
    dataProvider: dataProviderReason,
    source: sourceReason,
    contextSource: sourceReason,
  });
  const broker = createBroker({
    registry,
    environment: o.environment,
    account: o.account,
    providerAccount: o.providerAccount,
  });
  const released = heardBy();
  const stops = [
    holdGamesUntilListed(o.library, broker, {
      timers: o.environment.timers,
      released: released.tell,
      log: o.log,
    }),
    o.listChanges?.(customTagsChange(broker)),
    o.appEvents?.subscribe(suspendWith(broker)),
  ].filter((stop) => stop !== undefined);
  const startSeed = o.environment.clock.now();
  const seed = o.seed ?? (() => startSeed);
  const gather = gatherer(broker, () => o.library.apps().map((a) => a.appId));
  const answers = recipeAnswers({ storage: o.storage, environment: o.environment });
  const draws = randomDraws({ storage: o.storage, environment: o.environment, seed: o.seed });
  const stopped = stoppedShelves(o.log);
  const contractVersion = o.contractVersion ?? CONTRACT_VERSION;
  const document = o.document ?? fixedDocument(migrate(defaultSettings()));
  const online = {
    online: o.onlineData,
    library: o.library,
    document: () => document.current() as OwnedOptions | undefined,
  };
  const shelves = shelfResolver({
    registry,
    library: o.library,
    environment: o.environment,
    gather,
    seed,
    answers,
    draws,
    earlierRecords: o.earlierRecords,
    account: () => o.account?.current() ?? "",
    prefetch: o.onlineData?.prefetch,
    beforeSort: sortData(o.onlineData, broker),
    keptOnline: keptSources(online),
    languages: (read) => o.onlineData?.languages.ask(read),
    stopped,
  });
  const inUse = fieldsInUse({
    library: o.library,
    device: o.environment.device,
    definitions: () => definitionsOf(registry),
    schema: () => schemaOf(registry),
    ruleFields: (definitions) => ruleFields(judgedTrees(document.current()), definitions.rules),
  });
  const rulesMoved = () => inUse.rulesChanged();
  stops.push(
    document.subscribe(rulesMoved),
    document.subscribe(() => o.onlineData?.languages.switched()),
    registry.subscribe((entry) => {
      if (entry.kind === "dataProvider") rulesMoved();
    }),
  );
  rulesMoved();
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
    draws,
    fieldsInUse: inUse,
    stopped,
    released: released.add,
    languageChanges: o.onlineData?.languages.changes,
    log: o.log,
  });
  const focused = focusedCard();
  const art = artBook(o.library, { log: o.log, device: o.environment.device, images: o.images });
  const texts = pluginTexts();
  const journal = journalOf(o.journal);
  const judged = heardBy();
  const explanations = shelfExplanations({
    document: () => document.current(),
    shelves,
    focusedAppid: () => focused.current()?.appid ?? null,
  });
  const results = shelfResults({ document, held: live.held, follow: live.follow });
  const reads = documentReads({
    document,
    registry,
    refreshShelf: (id) => {
      o.refreshShelf?.(id);
      live.refresh(id);
    },
    results: { getShelfResult: results.read, subscribeShelfResult: results.follow },
    environment: () =>
      environmentOf(o.environment, {
        pluginVersion: o.shownVersion?.() ?? o.pluginVersion,
        locale: o.locale,
        contractVersion,
      }),
    focusedCard: focused,
    art,
    texts,
    integrations: { records: () => journal.records, subscribe: judged.add },
    explain: explanations,
  });
  // Who stands behind each owner in the public lists: Deck Shelves, or a mount's integration.
  const ownerNames = new Map<string, string>([[CORE, "deck-shelves"]]);
  const session = deviceSession({
    offlineMode: () => document.current()?.offlineModeEnabled === true,
    onDocument: (listener) => document.subscribe(listener),
    appEvents: o.appEvents,
    library: o.library,
  });
  const official = ownedApi(CORE, registry, reads, (owner) => ownerNames.get(owner));
  const now = () => o.environment.clock.now();
  registerOfficial(official.api, { ...o, ...gameOnline(o.onlineData, now), gather, seed, session });
  registerOnlineSources(official.api, online);
  const marks = pluginMarks(o, registry, (owner) => {
    const name = ownerNames.get(owner);
    return owner === CORE || name === undefined || integrationOn(document.current(), name);
  });
  const { snoozes: putOff, recommendations, badges } = marks;
  stops.push(
    registerRecommended(official.api, recommendations, (id) => live.refreshSource("source", id)),
    badges.end,
  );
  registerStatistics(official.api, { ...o, document });
  official.api.registerHistoryProvider(historyProvider(o.history, now));
  const search = shelfSearch({
    document: () => document.current() as Record<string, unknown> | undefined,
    recentsRow: o.recentsRow,
    recentsShelf: o.recentsShelf,
    name: (appId) => o.library.apps().find((a) => a.appId === appId)?.name,
  });
  official.api.registerSearchProvider(search.provider);
  official.api.registerSearchProvider(search.rows);
  const filters = filterSearch(() => document.current() as Record<string, unknown> | undefined);
  official.api.registerSearchProvider(filters.provider);
  const sharing = registerSharing(official.api, {
    document: () => document.current() as Record<string, unknown> | undefined,
    library: o.library,
    registry,
    random: o.environment.random ?? Math.random,
    pluginVersion: () => o.shownVersion?.() ?? o.pluginVersion ?? "",
  });
  const rules = visibility({ registry, broker, environment: o.environment });
  const runtime = startRuntime({
    host: o.host,
    registry,
    reads,
    environment: o.environment,
    contractVersion,
    journal,
    held: o.publicApi,
    changed: judged.tell,
    ownerNames,
    mountReads: (owner, name) =>
      mountReads({
        owner,
        registry,
        reads,
        on: () => integrationOn(document.current(), name),
        refreshSource: live.refreshSource,
        followResult: results.follow,
      }),
    log: o.log,
  });
  let ended: Promise<void> | undefined;
  return {
    registry,
    broker,
    shelves,
    gather,
    live,
    stopped,
    fieldsInUse: inUse,
    rules,
    runtime,
    answers,
    draws,
    search,
    filterSearch: filters,
    sharing,
    focusedCard: focused,
    art,
    texts,
    explain: explanations,
    recommended: recommendations,
    snoozes: putOff,
    badges,
    simulation: {
      current: () => session.simulated(),
      set: (readings) => session.simulate(readings),
    },
    teardown() {
      ended ??= (async () => {
        rules.teardown();
        live.teardown();
        inUse.end();
        answers.teardown();
        draws.teardown();
        // The integrations' unmounts are waited for after everything the place gave is released.
        const unmounted = runtime.teardown();
        for (const stop of stops) stop();
        session.teardown();
        broker.teardown();
        art.end();
        focused.set(null);
        await unmounted;
        official.invalidate();
        official.release();
      })();
      return ended;
    },
  };
}
