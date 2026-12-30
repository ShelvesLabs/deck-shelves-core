// What the screens use of one activation: the commands, the readings they can subscribe to and the
// ports the edition filled, so no screen reaches into the store, the registry or the broker. One
// facade per activation; it goes with the teardown.
import type { Result } from "@santojon/resolver";
import type { Activation } from "../activation";
import type { FieldsInUse } from "../shelves/fields-in-use";
import type { Accounts } from "../accounts/accounts";
import type { Alerts } from "../alerts/alerts";
import type { AlertCommands } from "../alerts/commands";
import type { Backups } from "../backups/backups";
import type { RestorePointQuestion } from "../backups/restore-point";
import type { CopiesRead } from "../coexistence/copies";
import type { SettingsFiles } from "../backups/files";
import type { EarlierSettings } from "../earlier-line/records";
import type { CloudSync } from "../sync/sync";
import type { CatalogField } from "../broker/broker";
import { type EditorChoices, editorChoices } from "../editor/choices";
import type { GameLists } from "../game-lists/lists";
import type { FocusedCard } from "../home/focused-card";
import type { FilterSearch } from "../home/filter-search";
import type { Sharing } from "../sharing/register";
import type { ShelfSearch } from "../home/search";
import type { UpdateChecks } from "../panel/notice";
import type { Profiles } from "../profiles/profiles";
import type { PluginTexts } from "../public-api/translations";
import type { Preferences } from "../settings/preferences";
import type { SavedFilters } from "../shelves/saved-filters";
import { CORE } from "../registry/official";
import { statisticsChanges } from "../usage/statistics-changes";
import type { CardBadges } from "../badges/badges";
import type { ShelfExplain } from "../public-api/explain";
import type { Recommended } from "../recommendations/recommended";
import type { Snoozes } from "../recommendations/snoozes";
import type { Descriptor, Entry, Kind } from "../registry/registry";
import type { SettingsDocument } from "../settings/model";
import { isOnlineSource } from "../settings/sources";
import type { ArtBook } from "../shelves/art";
import { canonicalShelf } from "../shelves/canonical";
import { namesSource } from "../shelves/named-source";
import type { ShelfCommands } from "../shelves/commands";
import type { ShelfResult } from "../shelves/resolve";
import type {
  CoreBindings,
  CoreDiagnostics,
  CoreFeatures,
  CoreNotice,
  CoreStart,
  MountFailures,
} from "../start";
import type { HomeRow, HomeVisibility } from "../visibility/home";
import type { SmartEntry } from "../visibility/visibility";
import type { CacheGroup, CacheGroupId } from "../diagnostics/caches";
import type { LogBook } from "../diagnostics/log";
import type { Measures } from "../diagnostics/measures";
import {
  type HardwareInfo,
  readHardware,
  readSystem,
  type SystemInfo,
} from "../diagnostics/system";
import type { PackCommands } from "../editor/packs";
import type { SeenSuggestions } from "../usage/seen";
import type { StatisticsEntry } from "../usage/statistics";
import type { History } from "../history/history";
import { type RewindPictures, rewindPictures } from "../rewind/pictures";
import type { Rewind } from "../rewind/rewind";
import type { UsageCounts } from "../usage/usage";
import { describer } from "../online/describe";
import { type Discoveries, discoveries } from "../discovery/discovery";
import { localNow } from "../local-time";
import type { AppDescriptions, ArtCache, Logger } from "../ports";
import { type SteamCollections, steamCollections } from "../steam-collections/collections";
import { type Folders, folders } from "./folders";
import { type LocalImages, localImages } from "./images";
import type { Discounted } from "./shelf/badge";

type Doc = Record<string, unknown>;

// An editor's draft as the shelf its list would store.
const drafted = (draft: Doc, smart: boolean) => canonicalShelf(draft, smart ? "smart" : "shelf");

/** A value the screens read now and hear change. */
export interface Reading<T> {
  /** The value now. */
  current(): T;
  /** Hears the value change; the result stops listening. */
  subscribe(listener: () => void): () => void;
}

const noStop = () => {};

/**
 * What the screens read and call, over one start: the settings and their commands, the Home's rows,
 * the registrations, the history and the diagnostics. Each member is a view of the core, never a
 * copy.
 */
export interface Presentation {
  /** The version shown, and its refinement by the edition. */
  readonly version: Reading<string>;
  /** The shown document, and every change. */
  readonly document: Reading<SettingsDocument | undefined>;
  /** Reads the settings file again. */
  refresh(): Promise<void>;
  /** Whether the backend read the settings back from a copy at this start. */
  settingsRecovered(): Promise<boolean>;
  /** Changes to the shelves and the settings, each checked before it is written. */
  readonly commands: ShelfCommands;
  /** One preference at a time, checked against the settings table. */
  readonly preferences: Preferences;
  /** The user's saved filters. */
  readonly savedFilters: SavedFilters;
  /** The alerts' states and history, and checking one now. */
  readonly alerts: Omit<Alerts, "teardown">;
  /** Creates, changes and removes alerts. */
  readonly alertCommands: AlertCommands;
  /** A shelf's or smart shelf's live result, by id; resolving while someone listens. */
  shelf(id: string): Reading<Result | undefined>;
  /** Drops a shelf's kept answers and draws its random order again. */
  refreshShelf(id: string): void;
  /** A draft shelf or smart shelf, resolved once, as an editor previews it. */
  preview(
    draft: Doc,
    options?: {
      readonly smart?: boolean;
      readonly signal?: AbortSignal;
      /** Asks the store nothing: online sources give what their records hold. */
      readonly kept?: boolean;
    },
  ): Promise<ShelfResult>;
  /** An open preview counts as a shelf on show for the fields the place loads, and hears a
   *  change of the data its draft reads and a refresh of a source it names. Its refresh draws a
   *  random order again and, on an online draft, drops the online records, then says `again`. */
  readonly previewing: Pick<FieldsInUse, "hide"> & {
    show(key: string, draft: Doc, smart: boolean): void;
    follow(draft: Doc, smart: boolean, listener: () => void): () => void;
    refresh(key: string, draft: Doc, smart: boolean, again: () => void): void;
  };
  /** The Home's rows in order, and what the rules say of each shelf. */
  readonly home: Reading<readonly HomeRow[]> &
    Pick<HomeVisibility, "pinned" | "collapsed" | "smartShown">;
  /** A tree or smart shelf judged now, for the shelf nav, the search, the showcase and editors. */
  readonly rules: {
    holds(tree: unknown): boolean;
    shows(entry: SmartEntry, onHome?: boolean): boolean;
    known(kind: string): boolean;
    subscribe(listener: () => void): () => void;
  };
  /** The user's profiles and what triggers them. */
  readonly profiles: Profiles;
  /** What the screens read of the accounts and the sync between them. */
  readonly accounts: Pick<
    Accounts,
    | "question"
    | "answer"
    | "setPerAccount"
    | "otherAccounts"
    | "switchSeen"
    | "subscribe"
    | "syncHeld"
    | "resumeSync"
    | "onSyncResumed"
  >;
  /** The copies earlier versions left in the account's roaming storage, and their cleaning. */
  readonly syncCopies: CloudSync["copies"];
  /** The backups and restore points of the settings. */
  readonly backups: Backups;
  /** The question whether an import or a restore goes on without a restore point. */
  readonly restorePoint: RestorePointQuestion;
  /** The settings files the user exports and imports. */
  readonly files: SettingsFiles;
  /** Where the settings came from in the earlier line, and its import again. */
  readonly earlier: EarlierSettings;
  /** Resets every setting; false when it was not done. */
  resetAll(): Promise<boolean>;
  /** Saves everything to `path` and then resets; false when it was not done. */
  exportAndReset(path: string): Promise<boolean>;
  /** Imports a backup file. */
  importBackup: CoreFeatures["importBackup"];
  /** Erases the plugin's records, after the user confirms; false when it was not done. */
  eraseAll(): Promise<boolean>;
  /** The signed-in account's key, which a full backup of one account names. */
  accountKey(): string | undefined;
  /** Resets the named categories of settings; false when it was not done. */
  resetCategories(categories: readonly string[]): Promise<boolean>;
  /** The game lists, once the device id is read and the earlier line's lists are in; the play
   *  history follows once the account settles. */
  readonly gameLists: Promise<GameLists>;
  /** The panel's notice and the icon's mark. */
  readonly notice: CoreFeatures["notice"];
  /** The Home areas that failed to mount. */
  readonly mounts: MountFailures;
  /** Safe Mode, and the boots the Home's area records. */
  readonly safeMode: CoreFeatures["safeMode"];
  /** The recents row filled with a shelf. */
  readonly recents: CoreFeatures["recents"];
  /** The saved filters the Home's search finds, and the picks of them. */
  readonly filterSearch: FilterSearch;
  /** What this copy shares with the others. */
  readonly sharing: Sharing;
  /** The core's search provider: the games the rows publish, and where its hits land. */
  readonly search: Pick<
    ShelfSearch,
    "publish" | "unpublish" | "landingOf" | "subscribe" | "subtitleRows"
  >;
  /** Where the Home's area tells the card that holds the focus, for the public API. */
  readonly focusedCard: Pick<FocusedCard, "set">;
  /** The apps' art the cards draw, asked once per app and again after a Library change. */
  readonly art: ArtBook;
  /** The texts plugins gave, looked up after the screens' own. */
  readonly texts: PluginTexts;
  /** The update checks and what the last one found. */
  readonly updates: UpdateChecks;
  /** What the features tell the user, for the screens to word and show. */
  subscribeNotices(listener: (notice: CoreNotice) => void): () => void;
  /** The registrations, as the screens list them: the core's and the plugins'. */
  readonly registrations: {
    list<T extends Descriptor>(kind: Kind): readonly T[];
    find<T extends Descriptor>(kind: Kind, id: string): Entry<T> | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** The fields the providers declare, for the editors' generated rows. */
  fields(): ReadonlyMap<string, CatalogField>;
  /** What the shelf editors offer to pick, the plugins' registrations among it. */
  readonly choices: EditorChoices;
  /** The user's own images, for the decoration cards. */
  readonly images: LocalImages;
  /** The folders the core's file picker lists. */
  readonly folders: Folders;
  /** The ports version, the ports left out, the registrations and the copies' states, now. */
  diagnostics(): CoreDiagnostics;
  /** Which effects this copy holds while other copies of the plugin run. */
  readonly copies: CopiesRead;
  /** The packs the assistant applies, and the default shelves. */
  readonly packs: PackCommands;
  /** What the plugin counts of its own use. */
  readonly usage: UsageCounts;
  /** The play history: what it keeps, its notice, and the removals the user asks for. */
  readonly history: History;
  /** The yearly recap's editions as the archive holds them, and saving its pictures. */
  readonly rewind: Pick<
    Rewind,
    | "editions"
    | "read"
    | "regenerate"
    | "seen"
    | "remove"
    | "subscribe"
    | "today"
    | "toldOnce"
    | "highlight"
    | "putAway"
    | "preview"
    | "previewed"
  > & { readonly pictures: RewindPictures };
  /** Which suggestions the user has seen. */
  readonly suggestionsSeen: SeenSuggestions;
  /** The discoveries of the Suggestions tab, resolved when a screen asks. */
  readonly discoveries: Discoveries;
  /** Every registered statistics provider's entries; one that fails gives none. */
  statistics(): Promise<readonly StatisticsGroup[]>;
  /** Hears a statistics provider tell its entries changed; returns its cancel. */
  statisticsChanges(listener: () => void): () => void;
  /** Why a game is or is not on a shelf. */
  readonly explain: ShelfExplain;
  /** The Recommended source's games and why each is there. */
  readonly recommended: Recommended;
  /** The recommendations put off with "Not now". */
  readonly snoozes: Snoozes;
  /** The badges plugins put on the cards. */
  readonly badges: CardBadges;
  /** The cache groups whose records are the core's own. */
  readonly caches: Partial<Record<CacheGroupId, CacheGroup>>;
  /** A game's descriptions for the hero, the cards and the screensaver: the place's, else the
   *  store's short one. */
  describe(appId: number): Promise<AppDescriptions>;
  /** What the cards of an online shelf read: a game's discount and kept name, and the asking of
   *  both for the outside games shown; and the store's screenshots for the screensaver. */
  readonly online: {
    discount(appId: number): Discounted | undefined;
    name(appId: number): string | undefined;
    show(appIds: readonly number[]): void;
    screenshots(appIds: readonly number[]): Promise<ReadonlyMap<number, readonly string[]>>;
    version(): number;
    subscribe(listener: () => void): () => void;
  };
  /** The languages of games, for the editor: whether the place gives them, the client's own, how
   *  many games' lists the store is being asked for, and how many it gave none for. */
  readonly languages: {
    readonly available: boolean;
    readonly client: Reading<string | undefined>;
    readonly pending: Reading<number>;
    readonly unanswered: Reading<number>;
  };
  /** The operating system and the hardware, through the backend. */
  readonly system: {
    info(): Promise<SystemInfo | undefined>;
    hardware(): Promise<HardwareInfo | undefined>;
  };
  /** The core's recent log lines. */
  readonly log: LogBook;
  /** Writes a line into them and on to the edition's logger. */
  readonly logger: Logger;
  /** The core's own timings and counts. */
  readonly measures: Measures;
  /** The shelves the core stopped so they could not hold the client. */
  stoppedShelves(): readonly string[];
  /** How often the smart recipes found their answer kept. */
  recipeReuses(): { readonly hits: number; readonly misses: number };
  /** Readings simulated over the device's, for this activation only. */
  readonly simulation: Activation["simulation"];
  /** Steam collections made from shelves; none unless the edition fills their port and Storage. */
  readonly steamCollections?: SteamCollections;
  /** The ports the edition filled, for the screens to draw and act through. */
  readonly ports: CoreBindings;
}

export interface StatisticsGroup {
  readonly id: string;
  readonly name: string;
  /** Whether the core registered it. */
  readonly own: boolean;
  readonly entries: readonly StatisticsEntry[];
}

interface StatisticsDescriptor extends Descriptor {
  readonly displayName?: string;
  resolve(): readonly StatisticsEntry[] | Promise<readonly StatisticsEntry[]>;
}

// Each call counts its feature once before it runs.
function counting<T extends object>(
  target: T,
  uses: Partial<Record<keyof T, string>>,
  usage: UsageCounts,
): T {
  const out = { ...target } as Record<string, unknown>;
  for (const [name, feature] of Object.entries(uses) as [string, string][]) {
    const call = (target as Record<string, (...args: unknown[]) => unknown>)[name];
    if (typeof call !== "function") continue;
    out[name] = (...args: unknown[]) => {
      usage.featureUsed(feature);
      return call.apply(target, args);
    };
  }
  return out as T;
}

function rewindOf(rewind: Rewind, ports: CoreBindings): Presentation["rewind"] {
  return {
    editions: () => rewind.editions(),
    read: (year, which) => rewind.read(year, which),
    regenerate: (year) => rewind.regenerate(year),
    seen: (year) => rewind.seen(year),
    remove: (year) => rewind.remove(year),
    subscribe: (listener) => rewind.subscribe(listener),
    today: () => rewind.today(),
    toldOnce: (entry) => rewind.toldOnce(entry),
    highlight: () => rewind.highlight(),
    putAway: (entry) => rewind.putAway(entry),
    preview: () => rewind.preview(),
    previewed: () => rewind.previewed(),
    pictures: rewindPictures(ports.backend),
  };
}

// Sized in bytes: the store keeps image files, the other groups keep text.
function storeArtGroup(store: ArtCache): CacheGroup {
  return {
    size: async () => {
      const measured = await store.measure();
      return measured.ok ? measured.value.keptBytes : 0;
    },
    clear: async () => {
      await store.clear();
    },
  };
}

// The group of the cache the core reads; none while there is no cache.
function storeArtGroups(store: ArtCache | undefined): { store_art?: CacheGroup } {
  return store ? { store_art: storeArtGroup(store) } : {};
}

function collectionsOf(ports: CoreBindings, account: () => string | undefined) {
  const { steamCollections: port, storage, library, environment } = ports;
  if (!port || !storage) return undefined;
  const now = () => environment?.clock.now() ?? Date.now();
  return steamCollections({ port, storage, library, account, now });
}

/** The facade over a start with its features; none without them. */
export function presentation(start: CoreStart, ports: CoreBindings): Presentation | undefined {
  const { activation, features } = start;
  if (!activation || !features) return undefined;
  const { store, home, usage } = features;
  const images = localImages(ports.backend);
  const seen = new Map<string, Result | undefined>();
  const { live, shelves, registry, broker, rules } = activation;
  // The same rows answer the same array, so a screen that reads them draws only when they move.
  let rows: readonly HomeRow[] = [];
  let rowsText = "[]";
  const homeRows = () => {
    const next = home.order();
    const text = JSON.stringify(next);
    if (text !== rowsText) {
      rows = next;
      rowsText = text;
    }
    return rows;
  };
  return {
    version: { current: start.version.current, subscribe: start.version.subscribe },
    document: { current: () => store.current(), subscribe: (l) => store.subscribe(() => l()) },
    refresh: () => store.refresh(),
    settingsRecovered: () => store.wasRecovered(),
    commands: counting(
      features.commands,
      {
        add: "shelf_create",
        addFirst: "shelf_create",
        addSmart: "shelf_create",
        duplicate: "shelf_create",
        remove: "shelf_delete",
        compose: "shelf_compose",
      },
      usage,
    ),
    preferences: features.preferences,
    savedFilters: features.savedFilters,
    alerts: features.alerts,
    alertCommands: features.alertCommands,
    shelf: (id) => ({
      current: () => live.current(id),
      subscribe(listener) {
        const away = start.measures.listening();
        const stop = live.subscribe(id, () => {
          const result = live.current(id);
          if (result !== seen.get(id)) {
            seen.set(id, result);
            start.measures.resolved();
          }
          listener();
        });
        return () => {
          away();
          stop();
        };
      },
    }),
    refreshShelf: (id) => features.refreshShelf(id),
    previewing: {
      show: (key, draft, smart) => activation.fieldsInUse.show(key, drafted(draft, smart)),
      hide: activation.fieldsInUse.hide,
      follow(draft, smart, listener) {
        const shelf = drafted(draft, smart);
        const refreshed = live.sourceRefreshed((kind, id) => {
          if (namesSource(shelf.source, kind, id)) listener();
        });
        const fields = activation.fieldsInUse.readBy(shelf);
        if (fields.length === 0) return refreshed;
        const entities = (ports.library?.apps() ?? []).map((a) => String(a.appId));
        const changed = broker.subscribe({ scope: "game", entities, fields }, () => listener());
        return () => {
          refreshed();
          changed();
        };
      },
      refresh(key, draft, smart, again) {
        features.refreshShelf(key);
        if (isOnlineSource(drafted(draft, smart).source))
          void features.online.refresh().then(again);
        else again();
      },
    },
    preview(draft, options = {}) {
      const globalDedupe = (store.current() as Doc | undefined)?.globalDedupeByName === true;
      const asked = { signal: options.signal, kept: options.kept, globalDedupe, draft: true };
      return options.smart
        ? shelves.resolveSmartShelf(draft, asked)
        : shelves.resolveShelf(draft, asked);
    },
    home: {
      current: homeRows,
      subscribe: (listener) => home.subscribe(listener),
      pinned: (shelf) => home.pinned(shelf),
      collapsed: (shelf) => home.collapsed(shelf),
      smartShown: () => home.smartShown(),
    },
    rules: {
      holds: (tree) => rules.holds(tree),
      shows: (entry, onHome) => rules.shows(entry, onHome),
      known: (kind) => rules.known(kind),
      subscribe: (listener) => rules.subscribe(listener),
    },
    profiles: counting(features.profiles, { apply: "profile", applyFactory: "profile" }, usage),
    accounts: features.accounts,
    syncCopies: features.sync.copies,
    backups: features.backups,
    restorePoint: features.restorePoint,
    earlier: features.earlier,
    files: counting(
      features.files,
      {
        exportAll: "export",
        exportState: "export",
        exportShelves: "export",
        exportSmartShelves: "export",
        exportBundle: "export",
        exportThrough: "export",
        importAll: "import",
        importShelves: "import",
        importSmartShelves: "import",
        importBundle: "import",
        importThrough: "import",
        importPreview: "import",
        writeText: "export",
      },
      usage,
    ),
    resetAll: () => features.resetAll(),
    exportAndReset: (path) => features.exportAndReset(path),
    importBackup: (path, mode) => features.importBackup(path, mode),
    eraseAll: () => features.eraseAll(),
    accountKey: () => features.accounts.currentKey(),
    resetCategories: (categories) => features.resetCategories(categories),
    gameLists: features.gameLists,
    notice: features.notice,
    mounts: features.mounts,
    safeMode: features.safeMode,
    recents: features.recents,
    search: activation.search,
    filterSearch: activation.filterSearch,
    sharing: activation.sharing,
    focusedCard: activation.focusedCard,
    art: activation.art,
    texts: activation.texts,
    updates: features.updates,
    subscribeNotices: (listener) => features.subscribeNotices(listener),
    registrations: {
      list: (kind) => registry.list(kind),
      find: (kind, id) => registry.find(kind, id),
      subscribe: (listener) => registry.subscribe(() => listener()),
    },
    fields: () => broker.fields(),
    choices: editorChoices(registry, () => ports.environment?.clientLanguage?.current()),
    images,
    folders: folders(ports.backend),
    diagnostics: () => start.diagnostics(),
    copies: start.copies,
    packs: counting(features.packs, { apply: "setup_pack" }, usage),
    usage,
    history: features.history,
    rewind: rewindOf(features.rewind, ports),
    suggestionsSeen: features.suggestionsSeen,
    discoveries: discoveries({
      resolver: shelves,
      gather: activation.gather,
      apps: () => (ports.library?.apps() ?? []).map((a) => a.appId),
      clock: () => localNow(ports.environment),
    }),
    statistics: () =>
      Promise.all(
        registry.list<StatisticsDescriptor>("statisticsProvider").map(async (d) => {
          const entries = await Promise.resolve()
            .then(() => d.resolve())
            .catch(() => []);
          return {
            id: d.id,
            name: d.displayName || d.id,
            own: registry.find("statisticsProvider", d.id)?.owner === CORE,
            entries: Array.isArray(entries) ? entries : [],
          };
        }),
      ),
    statisticsChanges: (listener) => statisticsChanges(registry, listener),
    explain: activation.explain,
    recommended: activation.recommended,
    snoozes: activation.snoozes,
    badges: activation.badges,
    caches: {
      images: { size: () => images.size(), clear: () => images.clear() },
      ...storeArtGroups(features.storeArt ?? ports.images),
      smart_shelves: {
        size: () => activation.answers.size(),
        clear: () => activation.answers.clear(),
      },
      ...features.online.groups,
    },
    describe: describer(
      ports.library,
      features.online,
      () => ports.environment?.clock.now() ?? Date.now(),
      features.descriptions,
    ),
    online: {
      discount: (appId) => features.online.discount(appId),
      name: (appId) => features.online.names.get(appId, Date.now(), true),
      show: (appIds) => void features.online.show(appIds),
      screenshots: (appIds) => features.online.screenshots(appIds),
      version: () => features.online.version(),
      subscribe: (listener) => features.online.subscribe(() => listener()),
    },
    languages: {
      available: ports.library?.languages !== undefined,
      client: {
        current: () => ports.environment?.clientLanguage?.current(),
        subscribe: (listener) => ports.environment?.clientLanguage?.subscribe(listener) ?? noStop,
      },
      pending: {
        current: () => features.online.languages.pending(),
        subscribe: (listener) => features.online.languages.subscribe(listener),
      },
      unanswered: {
        current: () => features.online.languages.unanswered(),
        subscribe: (listener) => features.online.languages.subscribe(listener),
      },
    },
    system: {
      info: () => readSystem(ports.backend),
      hardware: () => readHardware(ports.backend),
    },
    log: start.log,
    logger: start.logger,
    measures: start.measures,
    stoppedShelves: () => activation.stopped.list(),
    recipeReuses: () => activation.answers.reuses(),
    simulation: activation.simulation,
    steamCollections: collectionsOf(ports, () => features.accounts.currentKey()),
    ports,
  };
}
