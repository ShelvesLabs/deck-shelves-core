// The start an edition calls once per activation with the ports it filled. Without Lifecycle or
// Environment nothing starts; any other port left out keeps only the features that need it off.
// With a backend the user's state starts too, each part after the ones it reads: the store, the
// earlier line's records, the account, the game lists, the sync, the domain over them, the rules,
// the profiles and their triggers. The teardown stops them in the reverse order.
import { type Activation, type ActivationOptions, activate } from "./activation";
import { type Accounts, accounts } from "./accounts/accounts";
import { type Backups, backups } from "./backups/backups";
import { type SettingsFiles, settingsFiles } from "./backups/files";
import {
  EARLIER_SYNC_KEY,
  earlierImportNotice,
  importEarlierLists,
  importEarlierRecords,
} from "./earlier-line/records";
import { type GameLists, gameLists, HISTORY_KEY, LIST_IDS } from "./game-lists/lists";
import { type Boots, boots } from "./home/boots";
import { type PanelNotice, panelNoticeOf, type UpdateChecks, updateChecks } from "./panel/notice";
import { type PortBindings, PORTS_VERSION, unavailable } from "./port-set";
import type {
  AccountPort,
  AppEventsPort,
  AppMenuPort,
  BackendPort,
  ClientSettingsPort,
  EarlierRecordsPort,
  EnvironmentPort,
  FilePickerPort,
  HomePort,
  HostPagePort,
  InputPort,
  LibraryPort,
  Logger,
  NavigationPort,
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
}

export interface CoreDiagnostics {
  readonly portsVersion: string;
  readonly activationId?: string;
  /** The ports and members the edition left out. */
  readonly unavailable: readonly string[];
  /** Every registration judged since the page loaded, in the order received. */
  readonly registrations: readonly RegistrationRecord[];
}

/** What the features tell the user, for the screens to word and show. */
export type CoreNotice =
  | { readonly area: "profiles"; readonly notice: ProfileNotice }
  | { readonly area: "triggers"; readonly notice: TriggerNotice }
  | { readonly area: "sync"; readonly notice: SyncNotice }
  | {
      readonly area: "earlier";
      readonly notice: { readonly rev?: number; readonly updatedAt?: number };
    };

export type MountArea = "home" | "recents";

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
    "ready" | "fromBoots" | "leave" | "subscribe" | "started" | "completed"
  > & {
    current(): boolean;
  };
  /** The recents row filled with a shelf; quiet until the controller starts. */
  readonly recents: Omit<Recents, "stop">;
  /** Drops a shelf's kept answers and resolves it again, as its Refresh does. */
  refreshShelf(shelfId: string): void;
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
}

export interface CoreStart {
  readonly pluginVersion: string;
  readonly activation?: Activation;
  /** The user's state, when the edition gave a backend and a library. */
  readonly features?: CoreFeatures;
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
> & {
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
}

// The user's state over one store, with the domain's activation over the same document.
function compose({ bindings, options, backend }: Parts) {
  const { environment, library, storage, account, appEvents } = bindings;
  const fixtureBuild = options.fixtureBuild === true;
  const notices = listeners<CoreNotice>();
  const stops: (() => void)[] = [];
  let lists: GameLists | undefined;

  const store = createSettingsStore({
    backend,
    storage,
    environment,
    log: options.log,
    isActingCopy: () => true,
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
  const listChanges = listeners<readonly string[]>();
  const refreshed = listeners<string>();
  const activation = activate({
    ...options,
    environment,
    library,
    account,
    appEvents,
    storage,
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
    pluginVersion: options.pluginVersion,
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
  const sync = cloudSync({
    roaming: bindings.roamingStorage,
    store,
    account: people,
    environment,
    isActingCopy: () => true,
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
  const usage = usageCounts({ storage: fixtureBuild ? undefined : storage, environment });
  stops.push(() => usage.stop());
  const boot = boots({
    storage: fixtureBuild ? undefined : storage,
    newSession: bindings.lifecycle?.newSession,
    placeAsks: bindings.lifecycle?.safeMode === true,
  });
  const notice = panelNoticeOf({
    state: () => ({
      failed: mounts.failed(),
      safeMode: boot.safeMode(),
      update: updates.last(),
      document: store.current(),
    }),
    subscribers: [
      mounts.subscribe,
      updates.subscribe,
      boot.subscribe,
      (l) => store.subscribe(() => l()),
    ],
  });

  let ended = false;
  // The lists and the triggers start with the document, as the earlier line's do; only the play
  // history waits, for the account to settle on the record the earlier line left and for the
  // history copied under it. The sync waits for the account itself.
  const storeStarted = store.start();
  let accountsStarted = false;
  const startAccounts = () => {
    if (accountsStarted || ended) return;
    accountsStarted = true;
    stops.push(people.start());
  };
  const accountKnown = (async () => {
    await storeStarted;
    await importEarlierRecords({
      earlier: bindings.earlierRecords,
      storage,
      fixtureBuild,
      historyKey: async () => {
        startAccounts();
        await people.settled();
        return people.currentKey() ?? "";
      },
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
      account,
      accountKey: () => people.currentKey() ?? "",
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
    const lastLists = () =>
      void importEarlierLists({
        earlier: bindings.earlierRecords,
        store,
        deviceId: made.deviceId,
        fixtureBuild,
      });
    if (store.fileRead())
      await importEarlierLists({
        earlier: bindings.earlierRecords,
        store,
        deviceId: made.deviceId,
        fixtureBuild,
      });
    else stops.push(store.onFileRead(lastLists));
    return made;
  })();
  // The recents row needs only the document and the library, so it starts beside the lists.
  const rowStarted = (async () => {
    await storeStarted;
    await boot.ready;
    // Safe Mode keeps the recents row the client's own.
    if (ended || boot.safeMode()) return;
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
    });
    row = made;
    stops.push(
      made.subscribe(() => rowHeard.tell()),
      () => {
        made.stop();
        row = undefined;
      },
    );
  })();
  const started = (async () => {
    const made = await listsReady;
    if (ended) return;
    stops.push(sync.start());
    await rules.ready;
    if (ended) return;
    await triggers.start();
    stops.push(() => triggers.stop());
    const earlier = await earlierImportNotice({ backend, storage });
    if (earlier) notices.tell({ area: "earlier", notice: earlier });
    await made.ready;
  })();

  // The device id stays: it names this device's game-list entries to the others.
  async function resetEverything(): Promise<boolean> {
    const live = store.current();
    if (!live) return false;
    const records = [CACHE_KEY, LAST_SAVE_KEY, ANSWERS_KEY, BASELINE_KEY];
    records.push(`${HISTORY_KEY}:${people.currentKey() ?? ""}`);
    if (storage && !fixtureBuild)
      for (const key of records) await storage.remove(key).catch(() => {});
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
      leave: boot.leave,
      subscribe: boot.subscribe,
      started: boot.started,
      completed: boot.completed,
    },
    recents,
    refreshShelf(shelfId) {
      activation.live.refresh(shelfId);
      refreshed.tell(shelfId);
    },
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
    suggestionsSeen: seenSuggestions(fixtureBuild ? undefined : storage),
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

export function startCore(bindings: CoreBindings, options: StartOptions): CoreStart {
  const missing = unavailable(bindings);
  const { lifecycle, environment, library, backend } = bindings;
  const pluginVersion = options.pluginVersion ?? "";
  const now = () => environment?.clock.now() ?? 0;
  const book = logBook({ now });
  const measured = measures(now);
  if (!lifecycle || !environment) {
    return {
      pluginVersion,
      log: book,
      measures: measured,
      diagnostics: () => ({ portsVersion: PORTS_VERSION, unavailable: missing, registrations: [] }),
      teardown: async () => {},
    };
  }
  const began = now();
  const logged: StartOptions = { ...options, log: book.logger(options.log) };
  let activation: Activation | undefined;
  let features: CoreFeatures | undefined;
  let stop: () => Promise<void> = async () => {};
  if (library && backend) {
    const composed = compose({
      bindings: { ...bindings, environment, library },
      options: logged,
      backend,
    });
    ({ activation, features } = composed);
    stop = composed.teardown;
  } else if (library) {
    const only = activate({
      ...logged,
      environment,
      library,
      account: bindings.account,
      appEvents: bindings.appEvents,
      storage: bindings.storage,
    });
    activation = only;
    stop = () => only.teardown();
  }
  let ended: Promise<void> | undefined;
  let removeScreens = () => {};
  void features?.started.then(() => measured.started(now() - began));
  const start: CoreStart = {
    pluginVersion,
    activation,
    features,
    log: book,
    measures: measured,
    diagnostics: () => ({
      portsVersion: PORTS_VERSION,
      activationId: lifecycle.activationId,
      unavailable: missing,
      registrations: activation?.runtime.diagnostics() ?? [],
    }),
    teardown() {
      ended ??= (async () => {
        removeScreens();
        await stop();
      })();
      return ended;
    },
  };
  if (features && options.screens) removeScreens = options.screens(start, bindings);
  return start;
}
