// One owner's view of the public API: what it registers and subscribes through it is its own, and
// ends with it. After `invalidate` the view registers nothing, delivers nothing and reads empty.
import type { DeckShelvesPublicAPI, ImportTarget } from "@deck-shelves/api";
import type { Descriptor, Kind, Registry } from "../registry/registry";

type Api = DeckShelvesPublicAPI;

/** The members that read Deck Shelves' state rather than register into it. */
export type Reads = Pick<
  Api,
  | "getShelves"
  | "getSmartShelves"
  | "subscribeShelves"
  | "subscribeSmartShelves"
  | "refreshShelf"
  | "refreshShelfSource"
  | "getShelfResult"
  | "subscribeShelfResult"
  | "getSavedFilters"
  | "getSavedSmartFilters"
  | "subscribeSavedFilters"
  | "listTriggerCatalog"
  | "listShelfTemplates"
  | "listShortcuts"
  | "listKeyboardShortcuts"
  | "getFocusedCard"
  | "subscribeFocusedCard"
  | "getAssetUrls"
  | "getProfiles"
  | "getActiveProfile"
  | "subscribeProfiles"
  | "getIntegrations"
  | "subscribeIntegrations"
  | "getSettingsSnapshot"
  | "subscribeSettingsSnapshot"
  | "getEnvironment"
  | "registerTranslations"
>;

const REGISTRATIONS = {
  registerShelfSource: "source",
  registerSmartShelfSource: "smartSource",
  registerContextAwareShelfSource: "contextSource",
  registerSavedFilter: "savedFilter",
  registerOrderProvider: "orderProvider",
  registerDataProvider: "dataProvider",
  registerHistoryProvider: "historyProvider",
  registerImportType: "importType",
  registerExportHandler: "exportHandler",
  registerImportHandler: "importHandler",
  registerSearchProvider: "searchProvider",
  registerSideMenuProvider: "sideMenuProvider",
  registerContextProvider: "contextProvider",
  registerWidgetProvider: "widgetProvider",
  registerShelfRenderer: "shelfRenderer",
  registerStatisticsProvider: "statisticsProvider",
  registerRecommendationProvider: "recommendationProvider",
} as const satisfies Partial<Record<keyof Api, Kind>>;

const LISTS = {
  getRegisteredSources: "source",
  getRegisteredSmartSources: "smartSource",
  getRegisteredContextAwareShelfSources: "contextSource",
  getRegisteredOrderProviders: "orderProvider",
  getRegisteredDataProviders: "dataProvider",
  getRegisteredHistoryProviders: "historyProvider",
  getRegisteredImportTypes: "importType",
  getRegisteredExportHandlers: "exportHandler",
  getRegisteredImportHandlers: "importHandler",
  getRegisteredSearchProviders: "searchProvider",
  getRegisteredSideMenuProviders: "sideMenuProvider",
  getRegisteredContextProviders: "contextProvider",
  getRegisteredWidgetProviders: "widgetProvider",
  getRegisteredShelfRenderers: "shelfRenderer",
  getRegisteredStatisticsProviders: "statisticsProvider",
  getRegisteredRecommendationProviders: "recommendationProvider",
} as const satisfies Partial<Record<keyof Api, Kind>>;

const SUBSCRIPTIONS = [
  "subscribeShelves",
  "subscribeSmartShelves",
  "subscribeShelfResult",
  "subscribeSavedFilters",
  "subscribeFocusedCard",
  "subscribeProfiles",
  "subscribeIntegrations",
  "subscribeSettingsSnapshot",
] as const;

export interface OwnedApi {
  readonly api: Api;
  /** Ends everything registered and subscribed through `api`; a second call does nothing. */
  release(): void;
  /** Makes `api` inert from now on. */
  invalidate(): void;
  /** Calls made through `api` once it was inert. */
  readonly inertCalls: number;
}

const once = (run: () => void) => {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
};

// What an inert view answers where an empty list would not do: nothing registered, nothing to
// read.
const INERT_READS: Readonly<Record<string, unknown>> = {
  getFocusedCard: null,
  getActiveProfile: null,
  getShelfResult: null,
  refreshShelf: undefined,
  refreshShelfSource: undefined,
  registerTranslations: undefined,
};
// A snapshot has no empty form: the inert view still reads the plugin's settings and place.
const STILL_READ = new Set(["getSettingsSnapshot", "getEnvironment"]);

function inertAnswer(name: string, read: () => unknown): unknown {
  if (name in INERT_READS) return INERT_READS[name];
  return STILL_READ.has(name) ? read() : [];
}

export function ownedApi(owner: string, registry: Registry, reads: Reads): OwnedApi {
  let valid = true;
  let inertCalls = 0;
  const held = new Set<() => void>();
  const keep = (stop: () => void) => {
    const release = once(() => {
      held.delete(release);
      stop();
    });
    held.add(release);
    return release;
  };
  const members: Record<string, unknown> = { version: 5 };

  for (const [name, kind] of Object.entries(REGISTRATIONS)) {
    members[name] = (descriptor: Descriptor) => {
      if (!valid) {
        inertCalls += 1;
        return () => {};
      }
      return keep(registry.register(kind, owner, descriptor));
    };
  }
  for (const [name, kind] of Object.entries(LISTS)) {
    members[name] = () => {
      if (valid) return registry.list(kind);
      inertCalls += 1;
      return [];
    };
  }
  members.getRegisteredImportTypesForTarget = (target: ImportTarget) => {
    if (!valid) {
      inertCalls += 1;
      return [];
    }
    return registry
      .list<Descriptor & { target?: ImportTarget }>("importType")
      .filter((d) => (d.target ?? "shelves") === target);
  };
  for (const [name, read] of Object.entries(reads)) {
    if (typeof read !== "function") continue;
    if ((SUBSCRIPTIONS as readonly string[]).includes(name)) {
      // The listener comes last, after what the subscription is to.
      members[name] = (...args: unknown[]) => {
        if (!valid) {
          inertCalls += 1;
          return () => {};
        }
        const listener = args.pop() as (value: unknown) => void;
        const heard = (value: unknown) => {
          if (valid) listener(value);
        };
        return keep((read as (...a: unknown[]) => () => void)(...args, heard));
      };
    } else {
      members[name] = (...args: unknown[]) => {
        if (valid) return (read as (...a: unknown[]) => unknown)(...args);
        inertCalls += 1;
        return inertAnswer(name, read as () => unknown);
      };
    }
  }

  return {
    api: members as unknown as Api,
    release() {
      for (const release of [...held]) release();
    },
    invalidate() {
      valid = false;
    },
    get inertCalls() {
      return inertCalls;
    },
  };
}
