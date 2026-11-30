// What the public API reads from the settings document: shelves, smart shelves, saved filters,
// profiles and the settings snapshot, as plain data. Members whose feature has not started read
// empty.
import type {
  EnvironmentInfo,
  PublicSavedFilter,
  PublicSavedSmartFilter,
  PublicSettingsSnapshot,
  PublicShelf,
  PublicSmartShelf,
} from "@deck-shelves/api";
import type { Registry } from "../registry/registry";
import type { SettingsDocument } from "../settings/model";
import type { Reads } from "./api";

type Doc = Readonly<Record<string, unknown>>;

export interface DocumentSource {
  current(): SettingsDocument;
  /** Hears every new document. */
  subscribe(listener: () => void): () => void;
}

const list = (doc: SettingsDocument, name: string): Doc[] =>
  Array.isArray(doc[name]) ? (doc[name] as Doc[]) : [];
const flag = (value: unknown) => value === true;
const optional = <K extends string>(key: K, value: unknown) =>
  value === undefined ? {} : ({ [key]: value } as Record<K, never>);

const shelfOf = (s: Doc): PublicShelf => ({
  id: String(s.id),
  title: String(s.title ?? ""),
  enabled: s.enabled !== false,
  hidden: flag(s.hidden),
  source: s.source as PublicShelf["source"],
  ...optional("limit", s.limit),
  ...optional("sort", s.sort),
  ...optional("sortReverse", s.sortReverse),
});

const smartOf = (s: Doc): PublicSmartShelf => ({
  id: String(s.id),
  title: String(s.title ?? ""),
  mode: String(s.mode ?? ""),
  enabled: s.enabled !== false,
  hidden: flag(s.hidden),
  ...optional("limit", s.limit),
  ...optional("sort", s.sort),
  ...optional("sortReverse", s.sortReverse),
  ...optional("smartParams", s.smartParams),
});

const savedOf = (f: Doc): PublicSavedFilter => ({
  id: String(f.id),
  name: String(f.name ?? ""),
  ...optional("description", f.description),
  ...optional("condition", f.condition),
});

const savedSmartOf = (f: Doc): PublicSavedSmartFilter => ({
  ...savedOf(f),
  ...optional("mode", f.mode),
  ...optional("smartParams", f.smartParams),
  ...optional("sort", f.sort),
  ...optional("sortReverse", f.sortReverse),
  ...optional("limit", f.limit),
  ...optional("visibleHours", f.visibleHours),
  ...optional("visibleDaysOfWeek", f.visibleDaysOfWeek),
});

function settingsOf(doc: SettingsDocument): PublicSettingsSnapshot {
  const map = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, boolean>) : {});
  return {
    enabled: flag(doc.enabled),
    hideRecents: flag(doc.hideRecents),
    recentsReplaceSource: flag(doc.recentsReplaceSource),
    hideHomeTabs: flag(doc.hideHomeTabs),
    shelfHeroBackground: flag(doc.shelfHeroBackground),
    globalHeroEnabled: flag(doc.globalHeroEnabled),
    globalFullPageShelf: flag(doc.globalFullPageShelf),
    smartShelvesEnabled: flag(doc.smartShelvesEnabled),
    unifiedListEnabled: flag(doc.unifiedListEnabled),
    lightModeEnabled: flag(doc.lightModeEnabled),
    onlineFeaturesEnabled: flag(doc.onlineFeaturesEnabled),
    updateNotifyEnabled: flag(doc.updateNotifyEnabled),
    integrationsEnabled: map(doc.integrationsEnabled),
    featureToggles: map(doc.featureToggles),
    activeProfileName: typeof doc.activeProfileName === "string" ? doc.activeProfileName : null,
  };
}

export interface DocumentReadsOptions {
  readonly document: DocumentSource;
  readonly registry: Registry;
  readonly environment: () => EnvironmentInfo;
  /** Resolves a shelf again now. */
  readonly refreshShelf?: (id: string) => void;
}

export function documentReads(o: DocumentReadsOptions): Reads {
  const doc = () => o.document.current();
  const subscribeTo =
    <T>(read: () => T) =>
    (listener: (value: T) => void) =>
      o.document.subscribe(() => listener(read()));
  const shelves = () => list(doc(), "shelves").map(shelfOf);
  const smartShelves = () => list(doc(), "smartShelves").map(smartOf);
  const savedFilters = () => [
    ...list(doc(), "savedFilters").map(savedOf),
    ...o.registry.list<PublicSavedFilter & Doc>("savedFilter").map(savedOf),
  ];
  const profiles = () =>
    list(doc(), "profiles").map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      createdAt: String(p.createdAt ?? ""),
      // The document names the active profile by its name.
      active: p.name === doc().activeProfileName,
    }));
  return {
    getShelves: shelves,
    getSmartShelves: smartShelves,
    subscribeShelves: subscribeTo(shelves),
    subscribeSmartShelves: subscribeTo(smartShelves),
    refreshShelf: (id) => o.refreshShelf?.(id),
    getSavedFilters: savedFilters,
    getSavedSmartFilters: () => list(doc(), "savedSmartFilters").map(savedSmartOf),
    subscribeSavedFilters: subscribeTo(savedFilters),
    listTriggerCatalog: () => [],
    listShelfTemplates: () => [],
    listShortcuts: () => [],
    listKeyboardShortcuts: () => [],
    getFocusedCard: () => null,
    subscribeFocusedCard: () => () => {},
    getAssetUrls: () => [],
    getProfiles: profiles,
    getActiveProfile: () => profiles().find((p) => p.active) ?? null,
    subscribeProfiles: subscribeTo(profiles),
    getIntegrations: () => [],
    subscribeIntegrations: () => () => {},
    getSettingsSnapshot: () => settingsOf(doc()),
    subscribeSettingsSnapshot: subscribeTo(() => settingsOf(doc())),
    getEnvironment: o.environment,
    registerTranslations: () => {},
  };
}
