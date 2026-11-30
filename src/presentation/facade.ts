// What the screens use of one activation: the commands, the readings they can subscribe to and the
// ports the edition filled, so no screen reaches into the store, the registry or the broker. One
// facade per activation; it goes with the teardown.
import type { Result } from "@shelveslabs/resolver";
import type { Activation } from "../activation";
import type { Accounts } from "../accounts/accounts";
import type { Backups } from "../backups/backups";
import type { SettingsFiles } from "../backups/files";
import type { CatalogField } from "../broker/broker";
import { type EditorChoices, editorChoices } from "../editor/choices";
import type { GameLists } from "../game-lists/lists";
import type { ShelfSearch } from "../home/search";
import type { UpdateChecks } from "../panel/notice";
import type { Profiles } from "../profiles/profiles";
import type { Preferences } from "../settings/preferences";
import type { SavedFilters } from "../shelves/saved-filters";
import { CORE } from "../registry/official";
import type { Descriptor, Entry, Kind } from "../registry/registry";
import type { SettingsDocument } from "../settings/model";
import type { ShelfCommands } from "../shelves/commands";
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
import type { UsageCounts } from "../usage/usage";
import { type LocalImages, localImages } from "./images";

type Doc = Record<string, unknown>;

/** A value the screens read now and hear change. */
export interface Reading<T> {
  current(): T;
  subscribe(listener: () => void): () => void;
}

export interface Presentation {
  readonly pluginVersion: string;
  /** The shown document, and every change. */
  readonly document: Reading<SettingsDocument | undefined>;
  /** Reads the settings file again. */
  refresh(): Promise<void>;
  /** Whether the backend read the settings back from a copy at this start. */
  settingsRecovered(): Promise<boolean>;
  readonly commands: ShelfCommands;
  /** One preference at a time, checked against the settings table. */
  readonly preferences: Preferences;
  readonly savedFilters: SavedFilters;
  /** A shelf's or smart shelf's live result, by id; resolving while someone listens. */
  shelf(id: string): Reading<Result | undefined>;
  /** Drops a shelf's kept answers and draws its random order again. */
  refreshShelf(id: string): void;
  /** A draft shelf or smart shelf, resolved once, as an editor previews it. */
  preview(
    draft: Doc,
    options?: { readonly smart?: boolean; readonly signal?: AbortSignal },
  ): Promise<Result>;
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
  readonly profiles: Profiles;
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
  readonly backups: Backups;
  readonly files: SettingsFiles;
  resetAll(): Promise<boolean>;
  exportAndReset(path: string): Promise<boolean>;
  resetCategories(categories: readonly string[]): Promise<boolean>;
  /** The game lists, once the device id is read and the earlier line's lists are in; the play
   *  history follows once the account settles. */
  readonly gameLists: Promise<GameLists>;
  /** The panel's notice and the icon's mark. */
  readonly notice: CoreFeatures["notice"];
  readonly mounts: MountFailures;
  /** Safe Mode, and the boots the Home's area records. */
  readonly safeMode: CoreFeatures["safeMode"];
  /** The recents row filled with a shelf. */
  readonly recents: CoreFeatures["recents"];
  /** The core's search provider: the games the rows publish, and where its hits land. */
  readonly search: Pick<ShelfSearch, "publish" | "unpublish" | "landingOf" | "subscribe">;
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
  diagnostics(): CoreDiagnostics;
  /** The packs the assistant applies, and the default shelves. */
  readonly packs: PackCommands;
  /** What the plugin counts of its own use. */
  readonly usage: UsageCounts;
  readonly suggestionsSeen: SeenSuggestions;
  /** Every registered statistics provider's entries; one that fails gives none. */
  statistics(): Promise<readonly StatisticsGroup[]>;
  /** The cache groups whose records are the core's own. */
  readonly caches: Partial<Record<CacheGroupId, CacheGroup>>;
  /** The operating system and the hardware, through the backend. */
  readonly system: {
    info(): Promise<SystemInfo | undefined>;
    hardware(): Promise<HardwareInfo | undefined>;
  };
  readonly log: LogBook;
  readonly measures: Measures;
  /** How often the smart recipes found their answer kept. */
  recipeReuses(): { readonly hits: number; readonly misses: number };
  /** Readings simulated over the device's, for this activation only. */
  readonly simulation: Activation["simulation"];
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
    pluginVersion: start.pluginVersion,
    document: { current: () => store.current(), subscribe: (l) => store.subscribe(() => l()) },
    refresh: () => store.refresh(),
    settingsRecovered: () => store.wasRecovered(),
    commands: counting(
      features.commands,
      {
        add: "shelf_create",
        addSmart: "shelf_create",
        duplicate: "shelf_create",
        remove: "shelf_delete",
        compose: "shelf_compose",
      },
      usage,
    ),
    preferences: features.preferences,
    savedFilters: features.savedFilters,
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
    preview(draft, options = {}) {
      const globalDedupe = (store.current() as Doc | undefined)?.globalDedupeByName === true;
      const asked = { signal: options.signal, globalDedupe };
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
    backups: features.backups,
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
      },
      usage,
    ),
    resetAll: () => features.resetAll(),
    exportAndReset: (path) => features.exportAndReset(path),
    resetCategories: (categories) => features.resetCategories(categories),
    gameLists: features.gameLists,
    notice: features.notice,
    mounts: features.mounts,
    safeMode: features.safeMode,
    recents: features.recents,
    search: activation.search,
    updates: features.updates,
    subscribeNotices: (listener) => features.subscribeNotices(listener),
    registrations: {
      list: (kind) => registry.list(kind),
      find: (kind, id) => registry.find(kind, id),
      subscribe: (listener) => registry.subscribe(() => listener()),
    },
    fields: () => broker.fields(),
    choices: editorChoices(registry),
    images,
    diagnostics: () => start.diagnostics(),
    packs: counting(features.packs, { apply: "setup_pack" }, usage),
    usage,
    suggestionsSeen: features.suggestionsSeen,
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
    caches: {
      images: { size: () => images.size(), clear: () => images.clear() },
      smart_shelves: {
        size: () => activation.answers.size(),
        clear: () => activation.answers.clear(),
      },
    },
    system: {
      info: () => readSystem(ports.backend),
      hardware: () => readHardware(ports.backend),
    },
    log: start.log,
    measures: start.measures,
    recipeReuses: () => activation.answers.reuses(),
    simulation: activation.simulation,
    ports,
  };
}
