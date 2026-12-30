// The start an edition calls once per activation with the ports it filled. Without Lifecycle or
// Environment nothing starts; any other port left out keeps only the features that need it off.
// With a backend the user's state starts too, each part after the ones it reads: the store, the
// earlier line's records, the account, the game lists, the sync, the domain over them, the rules,
// the profiles and their triggers. The teardown stops them in the reverse order, all in the turn
// it is called. With other copies of the plugin running, each effect waits until this copy holds
// it.
import { type Activation, type ActivationOptions, activate } from "./activation";
import { type Accounts, accounts } from "./accounts/accounts";
import { type Alerts, createAlerts } from "./alerts/alerts";
import { alertChecker, alertInputs } from "./alerts/check";
import { type AlertCommands, alertCommands } from "./alerts/commands";
import { RECORDS_KEY as ALERT_RECORDS_KEY } from "./alerts/records";
import type { AlertToast } from "./alerts/telling";
import { type Backups, backups } from "./backups/backups";
import {
  type Copies,
  type CopiesRead,
  copiesOf,
  type Effect,
  onGain,
  whileHeld,
} from "./coexistence/copies";
import { type SettingsFiles, settingsFiles } from "./backups/files";
import type { Imported } from "./backups/full-backup";
import { type RestorePointQuestion, restorePointQuestion } from "./backups/restore-point";
import {
  EARLIER_SYNC_KEY,
  type EarlierRecord,
  type EarlierSettings,
  earlierImport,
  earlierImportNotice,
  earlierSettings,
} from "./earlier-line/records";
import { type GameLists, gameLists, LIST_IDS } from "./game-lists/lists";
import { createHistory, type History, otherHistoryProviders } from "./history/history";
import type { HistorySample } from "./history/sample";
import { savingAs, showingAs, type Told } from "./history/saves";
import { type Boots, boots } from "./home/boots";
import { type KeptDescriptions, keptDescriptions } from "./online/kept-descriptions";
import { createOnline, type Online, type OnlineSwitches, onlineOn } from "./online/online";
import { type PanelNotice, panelNoticeOf, type UpdateChecks, updateChecks } from "./panel/notice";
import { NO_OWN_TAB, type OwnTab, ownTab } from "./panel/own-tab";
import { type PortBindings, PORTS_VERSION, unavailable } from "./port-set";
import type {
  AccountPort,
  AppEventsPort,
  AppMenuPort,
  AppearancePort,
  ArtCache,
  ArtCachePort,
  BackendPort,
  ClientSettingsPort,
  CoexistencePort,
  CopyState,
  EarlierRecordsPort,
  EnvironmentPort,
  FilePickerPort,
  HomePort,
  HostPagePort,
  InputPort,
  LibraryPort,
  Logger,
  NavigationPort,
  NetworkPort,
  NotificationsPort,
  PagesPort,
  QuickAccessPort,
  RecentsPort,
  RoamingStoragePort,
  SidecarPort,
  SteamCollectionsPort,
  StoragePort,
  TabSectionsPort,
  UiPort,
} from "./ports";
import { type ProfileNotice, type Profiles, profiles } from "./profiles/profiles";
import {
  BASELINE_KEY,
  type ProfileTriggers,
  profileTriggers,
  type TriggerNotice,
} from "./profiles/triggers";
import type { DocumentSource } from "./public-api/reads";
import type { RegistrationRecord } from "./public-api/runtime";
import {
  CATEGORIES,
  defaultSettings,
  migrate,
  resetAll,
  resetCategories,
  type SettingsDocument,
} from "./settings/model";
import { type Preferences, preferences } from "./settings/preferences";
import {
  CACHE_KEY,
  createSettingsStore,
  FIXTURE_TAG,
  LAST_SAVE_KEY,
  type SettingsStore,
} from "./settings/store";
import { ANSWERS_KEY } from "./shelves/answers";
import { storeArt } from "./shelves/art-cache";
import { isOnlineSource } from "./settings/sources";
import type { Stored } from "./settings/values";
import { type ShelfCommands, shelfCommands } from "./shelves/commands";
import { type SavedFilters, savedFilters } from "./shelves/saved-filters";
import { type RefusedSource, refusedSources } from "./shelves/source-parameters";
import { type Recents, recentsController } from "./recents/controller";
import { createRewind, type Rewind } from "./rewind/rewind";
import { LINKS_KEY } from "./steam-collections/links";
import { type CloudSync, cloudSync, LATEST_KEY, type SyncNotice } from "./sync/sync";
import { type HomeVisibility, homeVisibility } from "./visibility/home";
import { type LogBook, logBook } from "./diagnostics/log";
import { type Measures, measures } from "./diagnostics/measures";
import { type PackCommands, packCommands } from "./editor/packs";
import { type SeenSuggestions, seenSuggestions } from "./usage/seen";
import { type UsageCounts, usageCounts } from "./usage/usage";
import { steadyLibrary } from "./steady-library";
import { type Version, versionOf } from "./version";

/** How this activation of the plugin began. */
export interface LifecyclePort {
  /** New for every activation. */
  readonly activationId: string;
  /** The place asks for the Home and the other client-facing features to stay off. */
  readonly safeMode?: boolean;
  /** The first activation since the client started; boots are counted only then. */
  readonly newSession?: boolean;
}

/**
 * The ports an edition fills for its place. Every port is optional; the core leaves out what
 * depends on one that is missing.
 */
export interface CoreBindings extends PortBindings {
  /** How this activation began. */
  readonly lifecycle?: LifecyclePort;
  /** The place's name, clock, timers and device readings; without it nothing starts. */
  readonly environment?: EnvironmentPort;
  /** The user's library; without it nothing starts. */
  readonly library?: LibraryPort;
  /** The plugin's private storage. */
  readonly storage?: StoragePort;
  /** The signed-in account. */
  readonly account?: AccountPort;
  /** App and device lifecycle events. */
  readonly appEvents?: AppEventsPort;
  /** The call into the Python backend; the user's state needs it. */
  readonly backend?: BackendPort;
  /** Storage that follows the user across devices, for the cloud sync. */
  readonly roamingStorage?: RoamingStoragePort;
  /** The changes to the user's Steam collections, each made on the user's press. */
  readonly steamCollections?: SteamCollectionsPort;
  /** The earlier line's records, read for the import. */
  readonly earlierRecords?: EarlierRecordsPort;
  /** What the screens draw with. */
  readonly ui?: UiPort;
  /** The plugin's panel in the Quick Access menu. */
  readonly quickAccess?: QuickAccessPort;
  /** Sections inside the client's own tabs. */
  readonly tabSections?: TabSectionsPort;
  /** Toasts and the log. */
  readonly notifications?: NotificationsPort;
  /** Full pages under the plugin's path. */
  readonly pages?: PagesPort;
  /** The place's own pages for the plugin. */
  readonly hostPage?: HostPagePort;
  /** The client's idle timeouts and screensaver. */
  readonly clientSettings?: ClientSettingsPort;
  /** Whether a theme of the client is on, and whether the user asked for less motion. */
  readonly appearance?: AppearancePort;
  /** The column beside the Quick Access menu. */
  readonly sidecar?: SidecarPort;
  /** The place's file and folder dialog. */
  readonly filePicker?: FilePickerPort;
  /** Controller and keyboard input. */
  readonly input?: InputPort;
  /** The client's Home. */
  readonly home?: HomePort;
  /** The place's app menu. */
  readonly appMenu?: AppMenuPort;
  /** Focus moves on the Home. */
  readonly navigation?: NavigationPort;
  /** The client's recents row. */
  readonly recents?: RecentsPort;
  /** Requests to the hosts in `NETWORK_HOSTS`. */
  readonly network?: NetworkPort;
  /** How running copies of the plugin find each other. */
  readonly coexistence?: CoexistencePort;
  /** The store's art kept on the device: what the core opens its cache from, or a cache. */
  readonly artCache?: ArtCachePort;
  /** A store of that art the edition opened itself, read only while `artCache` is left out. */
  readonly images?: ArtCache;
}

export interface CoreDiagnostics {
  readonly portsVersion: string;
  readonly activationId?: string;
  /** The ports and members the edition left out. */
  readonly unavailable: readonly string[];
  /** Every registration judged since the page loaded, in the order received. */
  readonly registrations: readonly RegistrationRecord[];
  /** The plugins' sources refused for the parameters they declare. */
  readonly refusedSources: readonly RefusedSource[];
  /** This copy's state and the other running copies'. */
  readonly copies: { readonly self: CopyState; readonly others: readonly CopyState[] };
}

/** What the features tell the user, for the screens to word and show. */
export type CoreNotice =
  | { readonly area: "profiles"; readonly notice: ProfileNotice }
  | { readonly area: "triggers"; readonly notice: TriggerNotice }
  | { readonly area: "sync"; readonly notice: SyncNotice }
  | { readonly area: "alerts"; readonly notice: AlertToast }
  | {
      readonly area: "earlier";
      readonly notice: EarlierRecord;
    };

export type MountArea = "home" | "recents";

/** What clearing the run state found, and whether the boots' record was written clear. */
export interface RunStateCleared {
  readonly boots: boolean;
  readonly home: boolean;
  readonly recents: boolean;
  readonly written: boolean;
}

/** The Home areas that failed to mount, which the panel's notice reports. */
export interface MountFailures {
  report(area: MountArea, failed: boolean, message?: string): void;
  failed(): boolean;
  /** The area's error while it is failed ("" without a message); undefined while it is not. */
  failure(area: MountArea): string | undefined;
  subscribe(listener: () => void): () => void;
}

export interface CoreFeatures {
  readonly store: SettingsStore;
  readonly accounts: Accounts;
  readonly gameLists: Promise<GameLists>;
  readonly sync: CloudSync;
  readonly profiles: Profiles;
  readonly triggers: ProfileTriggers;
  readonly commands: ShelfCommands;
  readonly backups: Backups;
  /** Asks, through the screen showing, whether an import or a restore goes on without its
   *  restore point. */
  readonly restorePoint: RestorePointQuestion;
  readonly files: SettingsFiles;
  readonly home: HomeVisibility;
  readonly preferences: Preferences;
  readonly savedFilters: SavedFilters;
  /** The alerts' checks, states and history, and their commands. */
  readonly alerts: Alerts;
  readonly alertCommands: AlertCommands;
  readonly updates: UpdateChecks;
  readonly mounts: MountFailures;
  /** Safe Mode, the place's or after starts that never drew the Home, and the boots it counts. */
  readonly safeMode: Pick<
    Boots,
    "ready" | "fromBoots" | "marks" | "leave" | "subscribe" | "started" | "completed"
  > & {
    current(): boolean;
    /** Clears the boots' record and the Home's and the recents row's failures, leaving Safe Mode
     *  from the boots; the settings, lists, profiles, snapshots, accounts and caches stay. */
    clearRunState(): Promise<RunStateCleared>;
  };
  /** The recents row filled with a shelf; quiet until the controller starts. */
  readonly recents: Omit<Recents, "stop">;
  /** Drops a shelf's kept answers and random draw and resolves it again, as its Refresh does; on
   *  an online shelf, the online records go first. */
  refreshShelf(shelfId: string): void;
  /** The online feature: its records' cache groups and the cards of outside games. */
  readonly online: Online;
  /** The short descriptions the screens got, kept between starts. */
  readonly descriptions: KeptDescriptions;
  /** The cache of the store's art the core opened or was given; none without the Art cache. */
  readonly storeArt?: ArtCache;
  readonly notice: {
    current(): PanelNotice | undefined;
    marked(): boolean;
    subscribe(listener: () => void): () => void;
  };
  /** Settles once every part has started. */
  readonly started: Promise<void>;
  /** Resets as "Export and reset" does after its export: this line's records but the account's
   *  and the earlier line's import marks, the Home's failures, and the document to the defaults. */
  resetAll(): Promise<boolean>;
  /** Writes the full backup (the full export where the data library keeps nothing), then
   *  resets only once it and the `pre-reset` snapshot were kept. */
  exportAndReset(path: string): Promise<boolean>;
  /** Brings a full backup in after its restore point, the settings merged as a full export's
   *  import merges them; undefined when nothing changed. */
  importBackup(path: string, mode: "merge" | "replace"): Promise<Imported | undefined>;
  /** Removes this line's settings, history, archive and restore points of every account on the
   *  device, the shared folder's included, and this line's records; exported files stay. */
  eraseAll(): Promise<boolean>;
  /** The categories back to their defaults; resetting every one also clears the Home's failure. */
  resetCategories(categories: readonly string[]): Promise<boolean>;
  subscribeNotices(listener: (notice: CoreNotice) => void): () => void;
  /** What the plugin counts of its own use, on this device. */
  readonly usage: UsageCounts;
  /** How the plugin was used over time, kept on the device. */
  readonly history: History;
  /** The yearly recap's editions, generated from the history. */
  readonly rewind: Rewind;
  readonly packs: PackCommands;
  readonly suggestionsSeen: SeenSuggestions;
  /** The earlier line's settings on the Backup screen: where these came from, and its import. */
  readonly earlier: EarlierSettings;
}

/**
 * What `startCore` gives back: the version, the activation and the user's state, the diagnostics,
 * and `teardown`.
 */
export interface CoreStart {
  /** The version the screens, the public API and the files show: the one the start was given,
   *  until the edition refines it. */
  readonly version: Version;
  /** The activation, once the place gave an environment and a lifecycle. */
  readonly activation?: Activation;
  /** The user's state, when the edition gave a backend. */
  readonly features?: CoreFeatures;
  /** Which effects this copy holds while other copies run, for the edition's own tab. */
  readonly copies: CopiesRead;
  /** Whether the panel's own tab is asked for, for an edition that shows the panel in one. */
  readonly ownTab: OwnTab;
  /** The ports version, the ports left out, the registrations and the copies' states, now. */
  diagnostics(): CoreDiagnostics;
  /** The last entries the core logged. */
  readonly log: LogBook;
  /** Writes into the book and on to the edition's logger, as the core does. */
  readonly logger: Logger;
  /** The core's own timings and counts, for the diagnostics. */
  readonly measures: Measures;
  /** Stops everything this activation started; a second call does nothing. */
  teardown(): Promise<void>;
}

export type StartOptions = Omit<
  ActivationOptions,
  | "environment"
  | "library"
  | "account"
  | "appEvents"
  | "storage"
  | "document"
  | "gameLists"
  | "lists"
  | "tags"
  | "listChanges"
  | "shelfDocument"
  | "shelfChanges"
  | "online"
  | "publicApi"
  | "shownVersion"
> & {
  /** The edition's name, as the other copies list this one. */
  readonly edition?: string;
  readonly log?: Logger;
  /** A development build on fixture data: nothing it stores reaches the user's records. */
  readonly fixtureBuild?: boolean;
  /** A simulator build's invented year of history, from the reference entry. */
  readonly sampleHistory?: HistorySample;
  /** The word duplicates take, in the user's language. */
  readonly copyWord?: () => string;
  /** Draws the screens once the features are up; what it answers removes them before the
   *  features stop. The presentation entry gives it. */
  readonly screens?: Screens;
};

export type Screens = (start: CoreStart, bindings: CoreBindings) => () => void;

function listeners<T>() {
  const set = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void) {
      set.add(listener);
      return () => set.delete(listener);
    },
    tell(value: T) {
      for (const listener of [...set]) {
        try {
          listener(value);
        } catch {
          // A listener that throws stops only itself.
        }
      }
    },
  };
}

// A shelf or smart shelf of the document, by id.
function shelfOf(doc: SettingsDocument | undefined, id: string): Stored | undefined {
  const { shelves = [], smartShelves = [] } = (doc ?? {}) as Stored;
  return [...shelves, ...smartShelves].find((s) => s.id === id);
}

function mountFailures(): MountFailures {
  const failed = new Map<MountArea, string>();
  const heard = listeners<void>();
  return {
    report(area, now, message = "") {
      if (failed.has(area) === now && (!now || failed.get(area) === message)) return;
      if (now) failed.set(area, message);
      else failed.delete(area);
      heard.tell();
    },
    failed: () => failed.size > 0,
    failure: (area) => failed.get(area),
    subscribe: (listener) => heard.add(listener),
  };
}

interface Parts {
  readonly bindings: CoreBindings & { environment: EnvironmentPort; library: LibraryPort };
  readonly options: StartOptions;
  readonly backend: BackendPort;
  readonly copies: Copies;
  readonly version: Version;
}

/** How long after the Home's first draw the recap's editions due are generated. */
const REWIND_DELAY_MS = 5_000;
const KEPT_ART_DELAY_MS = 5_000;
const KEPT_ART_HELD = 64;

// The newest kept art comes into memory a while after the Home's first draw, then the old goes.
function holdKeptArt(environment: EnvironmentPort, images: ArtCache | undefined): () => void {
  if (!images) return () => {};
  return environment.timers.set(KEPT_ART_DELAY_MS, () => {
    void images.warm(KEPT_ART_HELD).then(() => images.expire());
  });
}

/** The account by its key, never by the port's id; none while it is read. */
const byKey = (people: Accounts): AccountPort => ({
  current: () => people.currentKey(),
  subscribe: (listener) => people.subscribeRounds(listener),
});

/** The key the play history is kept under: none while a round runs, "" once one settles unknown. */
const historyAccount = (people: Accounts): AccountPort => ({
  current: () => (people.round() === undefined ? undefined : (people.currentKey() ?? "")),
  subscribe: (listener) => people.subscribeRounds(listener),
});

/** Each data provider's own value for the account: the first 16 hex characters of the digest of
 *  the key followed by the provider's id; none without a key or a digest. */
function providerAccounts(people: Accounts, environment: EnvironmentPort) {
  const made = new Map<string, Promise<string | null>>();
  return (provider: string): Promise<string | null> => {
    const key = people.currentKey();
    if (!key || !environment.digest) return Promise.resolve(null);
    const text = key + provider;
    const value =
      made.get(text) ??
      environment.digest(text).then(
        (digest) => digest.slice(0, 16),
        () => null,
      );
    made.set(text, value);
    return value;
  };
}

/** Whether this copy holds the effect, and its changes, as one reading. */
const heldOf = (copies: CopiesRead, effect: Effect) => ({
  current: () => copies.holds(effect),
  subscribe: copies.subscribe,
});

/** Storage held in memory only, empty at the start and gone with the session. */
function sessionStore(): StoragePort {
  const entries = new Map<string, unknown>();
  return {
    read: async (key) => structuredClone(entries.get(key)),
    write: async (key, value) => {
      entries.set(key, structuredClone(value));
    },
    remove: async (key) => {
      entries.delete(key);
    },
  };
}

// The user's state over one store, with the domain's activation over the same document.
function compose({ bindings, options, backend, copies, version }: Parts) {
  const { environment, library, storage, account, appEvents } = bindings;
  const fixtureBuild = options.fixtureBuild === true;
  // What a fixture build stores never reaches the user's records.
  const userStorage = fixtureBuild ? undefined : storage;
  const notices = listeners<CoreNotice>();
  const stops: (() => void)[] = [];
  const art = storeArt(bindings.artCache, environment.clock, options.log);
  // The edition's own store is read only while the Art cache is left out.
  const images = art.cache ?? bindings.images;
  let lists: GameLists | undefined;
  let history: History | undefined;
  const told: Told = (before, after, origin) => history?.shelvesChanged(before, after, origin);

  const store = createSettingsStore({
    backend,
    storage,
    environment,
    log: options.log,
    isActingCopy: () => copies.holds("settings"),
    deviceId: () => lists?.deviceId() ?? "",
    fixtureBuild,
  });
  const tab = ownTab({ store, copies, timers: environment.timers });
  const fallback = migrate(defaultSettings());
  const document: DocumentSource = {
    current: () => store.current() ?? fallback,
    subscribe: (listener) => store.subscribe(() => listener()),
  };
  // A command's save reaches the live shelves as its event, not as a document to read again.
  let commanding = false;
  const commandStore = {
    current: () => store.current(),
    save(doc: SettingsDocument) {
      commanding = true;
      const before = store.current();
      try {
        return store.save(doc).then((ok) => {
          if (ok) told(before, doc, "user");
          return ok;
        });
      } finally {
        commanding = false;
      }
    },
  };
  const shelfDocument: DocumentSource = {
    current: document.current,
    subscribe: (listener) =>
      store.subscribe(() => {
        if (!commanding) listener();
      }),
  };
  const commands = shelfCommands({
    store: commandStore,
    environment,
    snapshot: () => saved.create(),
  });
  const people = accounts({
    account,
    storage,
    backend,
    environment,
    store,
    snapshot: (kind) => saved.safety(kind),
    log: options.log,
  });
  const listChanges = listeners<readonly string[]>();
  const refreshed = listeners<string>();
  const ranOffline = listeners<void>();
  const playedIn = listeners<void>();
  const online = createOnline({
    network: bindings.network,
    storage: userStorage,
    library,
    environment,
    document: () => document.current() as OnlineSwitches,
    log: options.log,
  });
  const activation = activate({
    ...options,
    onlineData: online,
    // The friends recipe follows the online switches; the friends fields do not.
    online: () => onlineOn(document.current() as OnlineSwitches),
    environment,
    library,
    images,
    account: byKey(people),
    providerAccount: providerAccounts(people, environment),
    appEvents,
    storage,
    earlierRecords: fixtureBuild ? undefined : bindings.earlierRecords,
    document,
    shelfDocument,
    shelfChanges: (listener) =>
      commands.subscribe((event) => {
        if (event.change !== "order") listener(event.shelf);
      }),
    lists: (id) => lists?.list(id),
    tags: (appId) => lists?.tagsOf(appId) ?? [],
    listChanges: (listener) => listChanges.add(listener),
    refreshShelf: (id) => refreshed.tell(id),
    recentsRow: bindings.home?.recentsRow?.bind(bindings.home),
    recentsShelf: () => ({ title: recents.title(), games: recents.games() }),
    publicApi: heldOf(copies, "publicApi"),
    shownVersion: version.current,
    shelfDays: async () => (await history?.shelfDays()) ?? [],
    history: () => history?.periods,
    playedOffline: {
      has: (appId) => history?.offline.has(appId) === true,
      subscribe: (listener) => ranOffline.add(listener),
    },
    playedYears: {
      of: (appId) => history?.playedYears.of(appId),
      subscribe: (listener) => playedIn.add(listener),
    },
  });

  const restorePoint = restorePointQuestion();
  const saved = backups({
    backend,
    environment,
    show: showingAs((doc) => store.show(doc), store.current, "restore", told),
    log: options.log,
    fixtureBuild,
    goOnWithout: restorePoint.ask,
    historyRestored: async () => {
      await history?.restarted();
    },
  });
  // An import goes on without its restore point only once the user chose to.
  const importSnapshot = (kind: "import") =>
    saved.safety(kind).then((kept) => kept || restorePoint.ask());
  const files = settingsFiles({
    ...savingAs(store, "import", told),
    snapshot: importSnapshot,
    writeJson: saved.writeJson,
    readJson: saved.readJson,
    now: () => environment.clock.now(),
    version: version.current,
    log: options.log,
  });
  const sync = cloudSync({
    roaming: bindings.roamingStorage,
    store: savingAs(store, "sync", told),
    account: people,
    environment,
    storage: userStorage,
    isActingCopy: () => copies.holds("sync"),
    gained: (listener) => onGain(copies, "sync", listener),
    earlierCopy: async () => bindings.roamingStorage?.read(EARLIER_SYNC_KEY),
    notify: (notice) => notices.tell({ area: "sync", notice }),
    log: options.log,
    fixtureBuild,
  });
  const profileActions = profiles({
    store: savingAs(store, "profile", told),
    environment,
    snapshot: importSnapshot,
    files: { write: saved.writeJson, read: saved.readJson },
    copyWord: options.copyWord,
    notify: (notice) => notices.tell({ area: "profiles", notice }),
    log: options.log,
  });
  const rules = activation.rules;
  const triggers = profileTriggers({
    store: savingAs(store, "profile", told),
    rules: {
      matches: (trigger, now) => rules.triggers(trigger, now),
      nextFlip: (trigger, now) => rules.nextChange(trigger, now),
      subscribe: (listener) => rules.subscribe(listener),
    },
    environment,
    storage,
    notify: (notice) => {
      options.log?.info("profiles: a trigger switched the profile", { kind: notice.kind });
      notices.tell({ area: "triggers", notice });
    },
    fixtureBuild,
    fixtureTag: FIXTURE_TAG,
  });
  let row: Recents | undefined;
  const rowHeard = listeners<void>();
  const recents: Omit<Recents, "stop"> = {
    inUse: () => row?.inUse() ?? false,
    shelf: () => row?.shelf(),
    menuApp: () => row?.menuApp(),
    title: () => row?.title() ?? "",
    games: () => row?.games() ?? [],
    wouldShow: () => row?.wouldShow(),
    blocked: () => row?.blocked() ?? false,
    subscribe: (listener) => rowHeard.add(listener),
  };
  const home = homeVisibility({
    document,
    rules,
    environment,
    onBoundary: (ids) => activation.live.turnHour(ids),
    recents,
  });
  activation.live.placeBy(() => home.order().map((row) => row.id));
  const updates = updateChecks();
  const mounts = mountFailures();
  // The earlier line's device records, once: the counts read after their copy.
  const earlier = earlierImport({ earlier: bindings.earlierRecords, storage, fixtureBuild });
  const descriptions = keptDescriptions(userStorage, environment);
  stops.push(() => descriptions.stop());
  const boot = boots({
    storage: userStorage,
    newSession: bindings.lifecycle?.newSession,
    placeAsks: bindings.lifecycle?.safeMode === true,
    log: options.log,
  });
  const notice = panelNoticeOf({
    state: () => ({
      failed: mounts.failed(),
      safeMode: boot.safeMode(),
      update: updates.last(),
      document: store.current(),
      standingBy: !copies.holds("settings"),
    }),
    subscribers: [
      mounts.subscribe,
      updates.subscribe,
      boot.subscribe,
      (l) => store.subscribe(() => l()),
      copies.subscribe,
    ],
  });
  const alerts = startAlerts();
  stops.push(() => alerts.teardown());

  // A game's name for the alerts: the library's, else the store's kept one.
  function gameName(appId: number): string | undefined {
    const listed = library.apps().find((a) => a.appId === appId)?.name;
    return listed ?? online.names.get(appId, environment.clock.now(), true);
  }

  function startAlerts() {
    return createAlerts({
      document: { current: () => store.current(), subscribe: (l) => store.subscribe(() => l()) },
      // A fixture build's alerts keep records of their own, for the session only.
      storage: fixtureBuild ? sessionStore() : storage,
      account: { current: () => people.currentKey(), subscribe: (l) => people.subscribeRounds(l) },
      safeMode: { current: () => boot.safeMode(), subscribe: (l) => boot.subscribe(l) },
      held: heldOf(copies, "alerts"),
      environment,
      appEvents,
      checker: alertChecker({
        resolver: activation.shelves,
        broker: activation.broker,
        fieldsInUse: activation.fieldsInUse,
        document: () => store.current(),
      }),
      inputs: alertInputs({
        registry: activation.registry,
        broker: activation.broker,
        library,
        listChanges: (listener) => listChanges.add(listener),
        online: (listener) => online.subscribe(() => listener()),
      }),
      fieldsInUse: activation.fieldsInUse,
      online: () => onlineOn(document.current() as OnlineSwitches),
      name: gameName,
      notify: (toast) => notices.tell({ area: "alerts", notice: toast }),
      startedAt: environment.clock.now(),
    });
  }

  let ended = false;
  // The lists and the triggers start with the document, as the earlier line's do; only the play
  // history waits, for the account to settle on the record the earlier line left and for the
  // history copied under it. The sync waits for the account itself.
  const storeStarted = store.start();
  // A copy that comes to act reads the file the copy before it wrote.
  stops.push(onGain(copies, "settings", () => void store.refresh()));
  let accountsStarted = false;
  const startAccounts = () => {
    if (accountsStarted || ended) return;
    accountsStarted = true;
    stops.push(people.start());
  };
  const accountKnown = (async () => {
    await storeStarted;
    await earlier.records(async () => {
      startAccounts();
      await people.settled();
      return people.currentKey() ?? "";
    });
    startAccounts();
    await people.settled();
  })();
  const listsReady = (async () => {
    await storeStarted;
    const made = gameLists({
      store,
      storage,
      environment,
      appEvents,
      account: historyAccount(people),
      historyAfter: accountKnown,
    });
    lists = made;
    stops.push(
      made.subscribe((changed) => listChanges.tell(changed)),
      () => made.teardown(),
    );
    await made.idRead;
    // The shelves on the lists resolved before the lists were there.
    listChanges.tell(LIST_IDS);
    // After the file read, so this line's own lists are known and kept.
    const earlierLists = () => earlier.lists(store, made.deviceId);
    if (store.fileRead()) await earlierLists();
    else stops.push(store.onFileRead(() => void earlierLists()));
    return made;
  })();
  history = startHistory();
  stops.push(history.offline.subscribe(() => ranOffline.tell()));
  stops.push(history.playedYears.subscribe(() => playedIn.tell()));
  const rewind = createRewind({
    history,
    periods: activation.broker.periods,
    environment,
    library,
    document: () => store.current() as Stored | undefined,
    storage: userStorage,
    held: () => copies.holds("history"),
    log: options.log,
  });
  // The editions due are generated a while after the Home's first draw and after each switch of
  // account, never during a draw.
  let drawn = false;
  let rewindTimer: (() => void) | undefined;
  const rewindSoon = () => {
    if (!drawn) return;
    rewindTimer?.();
    rewindTimer = environment.timers.set(REWIND_DELAY_MS, () => void rewind.check());
  };
  stops.push(
    historyAccount(people).subscribe(rewindSoon),
    () => rewindTimer?.(),
    () => rewind.stop(),
  );
  const usage = usageCounts({ source: history.usage, environment, log: options.log });
  stops.push(() => usage.stop());
  stops.push(
    activation.search.subscribe((landing) => {
      if (landing.appId !== undefined) history?.searched(landing.appId);
    }),
  );

  function startHistory() {
    return createHistory({
      backend,
      storage: userStorage,
      environment,
      library,
      appEvents,
      account: historyAccount(people),
      accountKnown,
      earlierCopied: Promise.all([earlier.ledgers, accountKnown]),
      held: heldOf(copies, "history"),
      enabled: () => (store.current() as Stored | undefined)?.historyEnabled !== false,
      deviceId: () => lists?.deviceId() ?? "",
      filesOn: async () => (await saved.full.state()).on,
      document: () => store.current() as Stored | undefined,
      games: (shelfId) => activation.live.current(shelfId)?.ids.length,
      inRecents: (appId) => recents.inUse() && recents.games().includes(appId),
      providers: () => otherHistoryProviders(activation.registry),
      sample: options.sampleHistory,
      log: options.log,
    });
  }

  // The recents row, while this copy holds it.
  const startRow = () => {
    const made = recentsController({
      port: bindings.recents,
      document,
      rules,
      resolver: activation.shelves,
      library,
      appEvents,
      environment,
      failures: {
        report: (failed, detail) => mounts.report("recents", failed, detail),
        failed: () => mounts.failure("recents") !== undefined,
        subscribe: mounts.subscribe,
      },
      refreshes: (listener) => refreshed.add(listener),
      fieldsInUse: activation.fieldsInUse,
      log: options.log,
    });
    row = made;
    const unheard = made.subscribe(() => rowHeard.tell());
    return () => {
      unheard();
      made.stop();
      row = undefined;
      rowHeard.tell();
    };
  };
  // The recents row needs only the document and the library, so it starts beside the lists.
  // Safe Mode keeps the recents row the client's own until the user leaves it.
  let rowFollowed = false;
  const followRow = () => {
    if (rowFollowed || ended || boot.safeMode()) return;
    rowFollowed = true;
    stops.push(whileHeld(copies, "recents", startRow));
  };
  const rowStarted = (async () => {
    await storeStarted;
    await boot.ready;
    if (ended) return;
    stops.push(boot.subscribe(followRow));
    followRow();
  })();
  // Triggers switch profiles, so they run on the copy that saves.
  async function startTriggers() {
    if (copies.holds("settings")) await triggers.start();
    stops.push(
      whileHeld(copies, "settings", () => {
        void triggers.start();
        return () => triggers.stop();
      }),
    );
  }
  // The backend's import of the earlier line's settings, told once.
  async function tellEarlierImport() {
    const imported = await earlierImportNotice({ backend, storage });
    if (imported) notices.tell({ area: "earlier", notice: imported });
  }
  const started = (async () => {
    const made = await listsReady;
    if (ended) return;
    stops.push(sync.start());
    await rules.ready;
    if (ended) return;
    await startTriggers();
    await tellEarlierImport();
    await made.ready;
  })();

  // This line's renderer records, every account's play history among them. The device id stays:
  // it names this device's game-list entries to the others.
  async function clearRecords() {
    const keys = [
      CACHE_KEY,
      LAST_SAVE_KEY,
      ANSWERS_KEY,
      BASELINE_KEY,
      ALERT_RECORDS_KEY,
      LINKS_KEY,
      LATEST_KEY,
    ];
    for (const key of keys) await storage?.remove(key).catch(() => {});
    await (await listsReady).forgetHistory();
  }

  async function importBackup(path: string, mode: "merge" | "replace") {
    const brought = await saved.full.importFile(path, mode, restorePoint.ask);
    if (!brought) return undefined;
    await history?.restarted();
    if (brought.settings && !(await files.mergeState(brought.settings))) return undefined;
    return brought;
  }

  async function eraseAll(): Promise<boolean> {
    await history?.erase();
    if (!(await saved.full.eraseAll())) return false;
    if (storage) await clearRecords();
    await rewind.forget();
    await descriptions.clear();
    store.show(fallback);
    return true;
  }

  async function clearRunState(): Promise<RunStateCleared> {
    const found = {
      boots: boot.held(),
      home: mounts.failure("home") !== undefined,
      recents: mounts.failure("recents") !== undefined,
    };
    mounts.report("home", false);
    mounts.report("recents", false);
    return { ...found, written: await boot.leave() };
  }

  async function resetEverything(): Promise<boolean> {
    const live = store.current();
    if (!live) return false;
    if (storage && !fixtureBuild) await clearRecords();
    await history?.forget();
    await descriptions.clear();
    mounts.report("home", false);
    mounts.report("recents", false);
    // The 3.x reset wrote the showcase's panning off where the defaults have it on.
    return store.save({
      ...resetAll(live),
      showcasePanCards: false,
      cloudSyncKeepLatestOnly: undefined,
    } as SettingsDocument);
  }

  const features: CoreFeatures = {
    store,
    accounts: people,
    gameLists: listsReady,
    sync,
    profiles: profileActions,
    triggers,
    commands,
    backups: saved,
    restorePoint,
    files,
    home,
    preferences: preferences(store, options.log),
    savedFilters: savedFilters(store, environment.random),
    alerts,
    alertCommands: alertCommands(store, environment.random),
    updates,
    mounts,
    safeMode: {
      ready: boot.ready,
      current: boot.safeMode,
      fromBoots: boot.fromBoots,
      marks: boot.marks,
      leave: boot.leave,
      clearRunState,
      subscribe: boot.subscribe,
      started: boot.started,
      completed() {
        boot.completed();
        history?.homeDrawn();
        if (!drawn) {
          drawn = true;
          rewindSoon();
          stops.push(holdKeptArt(environment, images));
        }
      },
    },
    recents,
    refreshShelf(shelfId) {
      activation.draws.drop(shelfId);
      const again = () => {
        activation.live.refresh(shelfId);
        refreshed.tell(shelfId);
      };
      if (isOnlineSource(shelfOf(store.current(), shelfId)?.source))
        void online.refresh().then(again);
      else again();
    },
    online,
    descriptions,
    storeArt: art.cache,
    notice,
    started: Promise.all([started, rowStarted]).then(
      () => {},
      () => {},
    ),
    resetAll: resetEverything,
    exportAndReset: (path) =>
      saved.exportAndReset(path, resetEverything, people.currentKey() ?? undefined),
    importBackup,
    eraseAll,
    async resetCategories(categories) {
      const live = store.current();
      if (!live) return false;
      const ok = await store.save(resetCategories(live, categories) as SettingsDocument);
      if (ok && CATEGORIES.every((c) => categories.includes(c))) mounts.report("home", false);
      return ok;
    },
    subscribeNotices: (listener) => notices.add(listener),
    usage,
    history,
    rewind,
    suggestionsSeen: seenSuggestions(userStorage, earlier.ledgers),
    earlier: earlierSettings({
      backend,
      show: showingAs((doc) => store.show(doc), store.current, "import", told),
      fixtureBuild,
      goOnWithout: restorePoint.ask,
    }),
    packs: packCommands(savingAs(store, "pack", told), environment.random ?? Math.random, () =>
      environment.clock.now(),
    ),
  };

  // A place may end the view as soon as this returns: everything it gave is released and the
  // history's write is sent before the first wait. The copy withdraws only once that write and
  // the integrations' unmounts are done, so the next one reads what this one gathered.
  function teardown(): Promise<void> {
    ended = true;
    const written = history?.close();
    tab.stop();
    for (const stop of stops.splice(0).reverse()) stop();
    home.teardown();
    const unmounted = activation.teardown();
    const kept = online.end();
    images?.end();
    store.stop();
    return Promise.all([written, unmounted, kept]).then(() => {});
  }

  return { activation, features, teardown, unavailable: art.unavailable, ownTab: tab.tab };
}

// Stands in for a Library port the edition does not give: the panel draws, no shelf gives a game.
// The same empty list every time, so a screen reading it as a store sees no change.
const NONE: readonly never[] = [];
const NO_LIBRARY: LibraryPort = {
  loaded: true,
  apps: () => NONE,
  collections: () => NONE,
  tabs: () => NONE,
  subscribe: () => () => {},
};

// A start that started nothing holds every effect and publishes nothing.
const NOTHING_STARTED: CopiesRead = {
  holds: () => true,
  self: () => ({ edition: "", version: "", acts: true }),
  others: () => [],
  subscribe: () => () => {},
};

const copiesRead = (copies: CopiesRead) => ({ self: copies.self(), others: copies.others() });

/**
 * Starts the core over the ports an edition filled. A port left out turns off what needs it;
 * `unavailable` and the diagnostics list them. Without an environment or a lifecycle nothing
 * starts, and the result only logs.
 *
 * @example
 * ```ts
 * import { startCore } from "@deck-shelves/core/integrations";
 * import { screens } from "@deck-shelves/core/presentation";
 *
 * const start = startCore(bindings, { host: window, edition: "My edition", screens: screens() });
 * // on unload
 * await start.teardown();
 * ```
 */
export function startCore(bindings: CoreBindings, options: StartOptions): CoreStart {
  const missing = unavailable(bindings);
  const { lifecycle, environment, backend } = bindings;
  const library = steadyLibrary(bindings.library);
  const version = versionOf(options.pluginVersion ?? "");
  const now = () => environment?.clock.now() ?? 0;
  const book = logBook({ now });
  const measured = measures(now);
  const logger = book.logger(options.log);
  if (!lifecycle || !environment) {
    return {
      version,
      log: book,
      logger,
      measures: measured,
      copies: NOTHING_STARTED,
      ownTab: NO_OWN_TAB,
      diagnostics: () => ({
        portsVersion: PORTS_VERSION,
        unavailable: missing,
        registrations: [],
        refusedSources: [],
        copies: copiesRead(NOTHING_STARTED),
      }),
      teardown: async () => {},
    };
  }
  const began = now();
  const logged: StartOptions = { ...options, log: logger };
  // Before any effect starts, so the copy knows which ones it holds.
  const copies = copiesOf({
    port: bindings.coexistence,
    edition: options.edition,
    version: version.current(),
    environment,
    log: logged.log,
  });
  version.subscribe(() => copies.refined(version.current()));
  let activation: Activation | undefined;
  let features: CoreFeatures | undefined;
  let stop: () => Promise<void> = async () => {};
  let tab = NO_OWN_TAB;
  if (backend) {
    const composed = compose({
      bindings: { ...bindings, environment, library: library ?? NO_LIBRARY },
      options: logged,
      backend,
      copies,
      version,
    });
    ({ activation, features } = composed);
    stop = composed.teardown;
    missing.push(...composed.unavailable);
    tab = composed.ownTab;
  } else if (library) {
    // Without a backend there is no salt, so no account reaches the shelves or the providers.
    const only = activate({
      ...logged,
      environment,
      library,
      appEvents: bindings.appEvents,
      storage: bindings.storage,
      publicApi: heldOf(copies, "publicApi"),
      shownVersion: version.current,
    });
    activation = only;
    stop = () => only.teardown();
  }
  let ended: Promise<void> | undefined;
  let removeScreens = () => {};
  void features?.started.then(() => {
    const ms = now() - began;
    measured.started(ms);
    logged.log?.info("start: every part started", { ms, version: version.current() });
  });
  const start: CoreStart = {
    version,
    activation,
    features,
    copies,
    ownTab: tab,
    log: book,
    logger,
    measures: measured,
    diagnostics: () => ({
      portsVersion: PORTS_VERSION,
      activationId: lifecycle.activationId,
      unavailable: missing,
      registrations: activation?.runtime.diagnostics() ?? [],
      refusedSources: activation ? refusedSources(activation.registry) : [],
      copies: copiesRead(copies),
    }),
    teardown() {
      // The others read the copy as releasing until every effect has stopped.
      ended ??= (async () => {
        copies.release();
        removeScreens();
        await stop();
        copies.withdraw();
      })();
      return ended;
    },
  };
  if (features && options.screens) removeScreens = options.screens(start, bindings);
  return start;
}
