// The start an edition calls once per activation with the ports it filled. Without Lifecycle or
// Environment nothing starts; any other port left out keeps only the features that need it off.
// With a backend the user's state starts too, each part after the ones it reads: the store, the
// earlier line's records, the account, the game lists, the sync, the domain over them, the rules,
// the profiles and their triggers. The teardown stops them in the reverse order. With other copies
// of the plugin running, each effect waits until this copy holds it.
import { type Activation, type ActivationOptions, activate } from "./activation";
import { type Accounts, accounts } from "./accounts/accounts";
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
import {
  EARLIER_SYNC_KEY,
  type EarlierRecord,
  type EarlierSettings,
  earlierImport,
  earlierImportNotice,
  earlierSettings,
} from "./earlier-line/records";
import { type GameLists, gameLists, LIST_IDS } from "./game-lists/lists";
import { type Boots, boots } from "./home/boots";
import { type KeptDescriptions, keptDescriptions } from "./online/kept-descriptions";
import { createOnline, type Online, type OnlineSwitches, onlineOn } from "./online/online";
import { type PanelNotice, panelNoticeOf, type UpdateChecks, updateChecks } from "./panel/notice";
import { type PortBindings, PORTS_VERSION, unavailable } from "./port-set";
import type {
  AccountPort,
  AppEventsPort,
  AppMenuPort,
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
  StoragePort,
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
import { isOnlineSource } from "./settings/sources";
import type { Stored } from "./settings/values";
import { type ShelfCommands, shelfCommands } from "./shelves/commands";
import { type SavedFilters, savedFilters } from "./shelves/saved-filters";
import { type Recents, recentsController } from "./recents/controller";
import { type CloudSync, cloudSync, type SyncNotice } from "./sync/sync";
import { type HomeVisibility, homeVisibility } from "./visibility/home";
import { type LogBook, logBook } from "./diagnostics/log";
import { type Measures, measures } from "./diagnostics/measures";
import { type PackCommands, packCommands } from "./editor/packs";
import { type SeenSuggestions, seenSuggestions } from "./usage/seen";
import { type UsageCounts, usageCounts } from "./usage/usage";
import { type Version, versionOf } from "./version";

export interface LifecyclePort {
  /** New for every activation. */
  readonly activationId: string;
  /** The place asks for the Home and the other client-facing features to stay off. */
  readonly safeMode?: boolean;
  /** The first activation since the client started; boots are counted only then. */
  readonly newSession?: boolean;
}

export interface CoreBindings extends PortBindings {
  readonly lifecycle?: LifecyclePort;
  readonly environment?: EnvironmentPort;
  readonly library?: LibraryPort;
  readonly storage?: StoragePort;
  readonly account?: AccountPort;
  readonly appEvents?: AppEventsPort;
  readonly backend?: BackendPort;
  readonly roamingStorage?: RoamingStoragePort;
  readonly earlierRecords?: EarlierRecordsPort;
  readonly ui?: UiPort;
  readonly quickAccess?: QuickAccessPort;
  readonly notifications?: NotificationsPort;
  readonly pages?: PagesPort;
  readonly hostPage?: HostPagePort;
  readonly clientSettings?: ClientSettingsPort;
  readonly sidecar?: SidecarPort;
  readonly filePicker?: FilePickerPort;
  readonly input?: InputPort;
  readonly home?: HomePort;
  readonly appMenu?: AppMenuPort;
  readonly navigation?: NavigationPort;
  readonly recents?: RecentsPort;
  readonly network?: NetworkPort;
  readonly coexistence?: CoexistencePort;
}

export interface CoreDiagnostics {
  readonly portsVersion: string;
  readonly activationId?: string;
  /** The ports and members the edition left out. */
  readonly unavailable: readonly string[];
  /** Every registration judged since the page loaded, in the order received. */
  readonly registrations: readonly RegistrationRecord[];
  /** This copy's state and the other running copies'. */
  readonly copies: { readonly self: CopyState; readonly others: readonly CopyState[] };
}

/** What the features tell the user, for the screens to word and show. */
export type CoreNotice =
  | { readonly area: "profiles"; readonly notice: ProfileNotice }
  | { readonly area: "triggers"; readonly notice: TriggerNotice }
  | { readonly area: "sync"; readonly notice: SyncNotice }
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
  readonly files: SettingsFiles;
  readonly home: HomeVisibility;
  readonly preferences: Preferences;
  readonly savedFilters: SavedFilters;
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
  /** Writes the full export, then resets only when it was written. */
  exportAndReset(path: string): Promise<boolean>;
  /** The categories back to their defaults; resetting every one also clears the Home's failure. */
  resetCategories(categories: readonly string[]): Promise<boolean>;
  subscribeNotices(listener: (notice: CoreNotice) => void): () => void;
  /** What the plugin counts of its own use, on this device. */
  readonly usage: UsageCounts;
  readonly packs: PackCommands;
  readonly suggestionsSeen: SeenSuggestions;
  /** The earlier line's settings on the Backup screen: where these came from, and its import. */
  readonly earlier: EarlierSettings;
}

export interface CoreStart {
  /** The version the screens, the public API and the files show: the one the start was given,
   *  until the edition refines it. */
  readonly version: Version;
  readonly activation?: Activation;
  /** The user's state, when the edition gave a backend. */
  readonly features?: CoreFeatures;
  /** Which effects this copy holds while other copies run, for the edition's own tab. */
  readonly copies: CopiesRead;
  diagnostics(): CoreDiagnostics;
  /** The last entries the core logged. */
  readonly log: LogBook;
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

/** The account by its key, never by the port's id; none while a round reads it. */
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

// The user's state over one store, with the domain's activation over the same document.
function compose({ bindings, options, backend, copies, version }: Parts) {
  const { environment, library, storage, account, appEvents } = bindings;
  const fixtureBuild = options.fixtureBuild === true;
  // What a fixture build stores never reaches the user's records.
  const userStorage = fixtureBuild ? undefined : storage;
  const notices = listeners<CoreNotice>();
  const stops: (() => void)[] = [];
  let lists: GameLists | undefined;

  const store = createSettingsStore({
    backend,
    storage,
    environment,
    log: options.log,
    isActingCopy: () => copies.holds("settings"),
    deviceId: () => lists?.deviceId() ?? "",
    fixtureBuild,
  });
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
      try {
        return store.save(doc);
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
  });

  const saved = backups({
    backend,
    environment,
    show: (doc) => store.show(doc),
    log: options.log,
    fixtureBuild,
  });
  const files = settingsFiles({
    current: () => store.current(),
    save: (doc) => store.save(doc),
    snapshot: (kind) => saved.safety(kind),
    writeJson: saved.writeJson,
    readJson: saved.readJson,
    now: () => environment.clock.now(),
    version: version.current,
  });
  const sync = cloudSync({
    roaming: bindings.roamingStorage,
    store,
    account: people,
    environment,
    isActingCopy: () => copies.holds("sync"),
    gained: (listener) => onGain(copies, "sync", listener),
    earlierCopy: async () => bindings.roamingStorage?.read(EARLIER_SYNC_KEY),
    notify: (notice) => notices.tell({ area: "sync", notice }),
    log: options.log,
    fixtureBuild,
  });
  const profileActions = profiles({
    store,
    environment,
    snapshot: (kind) => saved.safety(kind),
    files: { write: saved.writeJson, read: saved.readJson },
    copyWord: options.copyWord,
    notify: (notice) => notices.tell({ area: "profiles", notice }),
  });
  const rules = activation.rules;
  const triggers = profileTriggers({
    store,
    rules: {
      matches: (trigger, now) => rules.triggers(trigger, now),
      nextFlip: (trigger, now) => rules.nextChange(trigger, now),
      subscribe: (listener) => rules.subscribe(listener),
    },
    environment,
    storage,
    notify: (notice) => notices.tell({ area: "triggers", notice }),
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
  const updates = updateChecks();
  const mounts = mountFailures();
  // The earlier line's device records, once: the counts read after their copy.
  const earlier = earlierImport({ earlier: bindings.earlierRecords, storage, fixtureBuild });
  const usage = usageCounts({ storage: userStorage, environment, readAfter: earlier.ledgers });
  stops.push(() => usage.stop());
  const descriptions = keptDescriptions(userStorage, environment);
  stops.push(() => descriptions.stop());
  const boot = boots({
    storage: userStorage,
    newSession: bindings.lifecycle?.newSession,
    placeAsks: bindings.lifecycle?.safeMode === true,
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
    for (const key of [CACHE_KEY, LAST_SAVE_KEY, ANSWERS_KEY, BASELINE_KEY])
      await storage?.remove(key).catch(() => {});
    await (await listsReady).forgetHistory();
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
    await descriptions.clear();
    mounts.report("home", false);
    mounts.report("recents", false);
    // The 3.x reset wrote the showcase's panning off where the defaults have it on.
    return store.save({ ...resetAll(live), showcasePanCards: false } as SettingsDocument);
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
    files,
    home,
    preferences: preferences(store),
    savedFilters: savedFilters(store, environment.random),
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
      completed: boot.completed,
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
    notice,
    started: Promise.all([started, rowStarted]).then(
      () => {},
      () => {},
    ),
    resetAll: resetEverything,
    exportAndReset: (path) => saved.exportAndReset(path, resetEverything),
    async resetCategories(categories) {
      const live = store.current();
      if (!live) return false;
      const ok = await store.save(resetCategories(live, categories) as SettingsDocument);
      if (ok && CATEGORIES.every((c) => categories.includes(c))) mounts.report("home", false);
      return ok;
    },
    subscribeNotices: (listener) => notices.add(listener),
    usage,
    suggestionsSeen: seenSuggestions(userStorage, earlier.ledgers),
    earlier: earlierSettings({ backend, show: (doc) => store.show(doc), fixtureBuild }),
    packs: packCommands(store, environment.random ?? Math.random, () => environment.clock.now()),
  };

  async function teardown(): Promise<void> {
    ended = true;
    for (const stop of stops.splice(0).reverse()) stop();
    home.teardown();
    await activation.teardown();
    store.stop();
  }

  return { activation, features, teardown };
}

// Stands in for a Library port the edition does not give: the panel draws, no shelf gives a game.
const NO_LIBRARY: LibraryPort = {
  loaded: true,
  apps: () => [],
  collections: () => [],
  tabs: () => [],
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

export function startCore(bindings: CoreBindings, options: StartOptions): CoreStart {
  const missing = unavailable(bindings);
  const { lifecycle, environment, library, backend } = bindings;
  const version = versionOf(options.pluginVersion ?? "");
  const now = () => environment?.clock.now() ?? 0;
  const book = logBook({ now });
  const measured = measures(now);
  if (!lifecycle || !environment) {
    return {
      version,
      log: book,
      measures: measured,
      copies: NOTHING_STARTED,
      diagnostics: () => ({
        portsVersion: PORTS_VERSION,
        unavailable: missing,
        registrations: [],
        copies: copiesRead(NOTHING_STARTED),
      }),
      teardown: async () => {},
    };
  }
  const began = now();
  const logged: StartOptions = { ...options, log: book.logger(options.log) };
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
  void features?.started.then(() => measured.started(now() - began));
  const start: CoreStart = {
    version,
    activation,
    features,
    copies,
    log: book,
    measures: measured,
    diagnostics: () => ({
      portsVersion: PORTS_VERSION,
      activationId: lifecycle.activationId,
      unavailable: missing,
      registrations: activation?.runtime.diagnostics() ?? [],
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
