// One owner's view of the public API: what it registers and subscribes through it is its own, and
// ends with it. After `invalidate` the view registers nothing, delivers nothing and reads empty.
import type { DeckShelvesPublicAPI, ImportTarget } from "@deck-shelves/api";
import type { Descriptor, Entry, Kind, Registry } from "../registry/registry";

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
  | "getCapabilities"
  | "explainShelfGame"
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
  registerBadgeProvider: "badgeProvider",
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
  getRegisteredBadgeProviders: "badgeProvider",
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
};
// A snapshot has no empty form: the inert view still reads the plugin's settings and place.
const STILL_READ = new Set(["getSettingsSnapshot", "getEnvironment", "getCapabilities"]);
// Reads that give something the view holds until it ends, as a registration does.
const HELD = new Set(["registerTranslations"]);
const NO_EXPLANATION = Promise.resolve(null);

function inertAnswer(name: string, read: () => unknown): unknown {
  if (name === "explainShelfGame") return NO_EXPLANATION;
  if (name in INERT_READS) return INERT_READS[name];
  return STILL_READ.has(name) ? read() : [];
}

/** The public name of an owner in the registry: an integration's, or none. */
export type OwnerName = (owner: string) => string | undefined;

// What a list hands out: the descriptor as registered, with its owner's name on a copy that keeps
// its prototype. One copy per entry, so two reads give the same object.
const copies = new WeakMap<Entry, Descriptor>();

function listed(entry: Entry | undefined, nameOf: OwnerName): Descriptor | undefined {
  if (!entry) return undefined;
  const name = nameOf(entry.owner);
  if (name === undefined) return entry.descriptor;
  const held = copies.get(entry);
  if (held) return held;
  const { descriptor } = entry;
  const copy = Object.assign(Object.create(Object.getPrototypeOf(descriptor)), descriptor, {
    owner: name,
  });
  copies.set(entry, copy);
  return copy;
}

const listOf = (registry: Registry, kind: Kind, nameOf: OwnerName) =>
  registry.list(kind).map((d) => listed(registry.find(kind, d.id), nameOf) ?? d);

type Call = (...args: unknown[]) => unknown;
const nothing = () => {};

interface View {
  valid: boolean;
  inertCalls: number;
}

// A member that answers while the view is valid, and after that only counts the call and answers
// what an inert view does.
const guarded =
  (view: View, live: Call, inert: Call): Call =>
  (...args) => {
    if (view.valid) return live(...args);
    view.inertCalls += 1;
    return inert(...args);
  };

// The listener comes last, after what the subscription is to, and hears nothing once inert.
const subscription =
  (view: View, read: Call) =>
  (...args: unknown[]) => {
    const listener = args.pop() as (value: unknown) => void;
    return read(...args, (value: unknown) => view.valid && listener(value));
  };

function readMember(view: View, name: string, read: Call, keep: (stop: () => void) => () => void) {
  if (HELD.has(name))
    return guarded(
      view,
      (...a) => keep(read(...a) as () => void),
      () => nothing,
    );
  if ((SUBSCRIPTIONS as readonly string[]).includes(name))
    return guarded(
      view,
      (...a) => keep(subscription(view, read)(...a) as () => void),
      () => nothing,
    );
  return guarded(view, read, () => inertAnswer(name, read));
}

export function ownedApi(
  owner: string,
  registry: Registry,
  reads: Reads,
  nameOf: OwnerName = () => undefined,
): OwnedApi {
  const view: View = { valid: true, inertCalls: 0 };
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
  const none = () => [];
  for (const [name, kind] of Object.entries(REGISTRATIONS)) {
    const register = (d: unknown) => keep(registry.register(kind, owner, d as Descriptor));
    members[name] = guarded(view, register as Call, () => nothing);
  }
  for (const [name, kind] of Object.entries(LISTS))
    members[name] = guarded(view, () => listOf(registry, kind, nameOf), none);
  const forTarget = (target: unknown) =>
    listOf(registry, "importType", nameOf).filter(
      (d) => ((d as { target?: ImportTarget }).target ?? "shelves") === target,
    );
  members.getRegisteredImportTypesForTarget = guarded(view, forTarget as Call, none);
  for (const [name, read] of Object.entries(reads))
    if (typeof read === "function") members[name] = readMember(view, name, read as Call, keep);

  return {
    api: members as unknown as Api,
    release() {
      for (const release of [...held]) release();
    },
    invalidate() {
      view.valid = false;
    },
    get inertCalls() {
      return view.inertCalls;
    },
  };
}
