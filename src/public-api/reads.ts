// What the public API reads: the settings document's shelves and smart shelves as views of its
// canonical shelves, its saved filters, profiles and snapshot, the catalogs, the focused card, the
// art the cards hold, the integrations, the plugins' texts and the environment, as plain data.
// Nothing here runs before a plugin asks.
import type {
  AssetType,
  EnvironmentInfo,
  IntegrationInfo,
  PublicSavedFilter,
  PublicSavedSmartFilter,
  PublicSettingsSnapshot,
  PublicShelf,
  PublicSmartShelf,
} from "@deck-shelves/api";
import type { FocusedCard } from "../home/focused-card";
import { ENGLISH, languageOf } from "../languages";
import type { AppArt, EnvironmentPort, SystemName } from "../ports";
import type { Registry } from "../registry/registry";
import type { SettingsDocument } from "../settings/model";
import type { Stored } from "../settings/values";
import type { ArtBook } from "../shelves/art";
import { type CanonicalShelf, canonicalShelves } from "../shelves/canonical";
import type { Reads } from "./api";
import { capabilitiesOf } from "./capabilities";
import { keyboardShortcuts, shelfTemplates, shortcuts, triggerCatalog } from "./catalogs";
import type { RegistrationRecord, RegistrationState } from "./runtime";
import type { PluginTexts } from "./translations";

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

const shelfOf = ({ id, source, fields }: CanonicalShelf): PublicShelf => ({
  id: String(id),
  title: String(fields.title ?? ""),
  enabled: fields.enabled !== false,
  hidden: flag(fields.hidden),
  source: source as PublicShelf["source"],
  ...optional("limit", fields.limit),
  ...optional("unlimited", fields.unlimited),
  ...optional("sort", fields.sort),
  ...optional("sortReverse", fields.sortReverse),
});

// A smart shelf as a plugin reads one: its recipe and the recipe's parameters come from its source.
const smartOf = ({ id, source, fields }: CanonicalShelf): PublicSmartShelf => ({
  id: String(id),
  title: String(fields.title ?? ""),
  mode: String(source?.mode ?? ""),
  enabled: fields.enabled !== false,
  hidden: flag(fields.hidden),
  ...optional("limit", fields.limit),
  ...optional("unlimited", fields.unlimited),
  ...optional("sort", fields.sort),
  ...optional("sortReverse", fields.sortReverse),
  ...optional("smartParams", source?.smartParams),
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

const flagMap = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, boolean>) : {});

// What the core holds of the app's art, the cards' own. The ask reaches the port only when no ask
// stands since the Library's last change, so a later read answers what came.
function assetUrls(art: ArtBook, appid: number, type: AssetType): string[] {
  const kind = ART_KINDS.get(type);
  if (!kind) return [];
  void art.ask(appid);
  return [...(art.known(appid)?.[kind] ?? [])];
}

function settingsOf(doc: SettingsDocument): PublicSettingsSnapshot {
  const map = flagMap;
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

const SYSTEMS: Readonly<Record<SystemName, string>> = {
  steamos: "SteamOS",
  linux: "Linux",
  windows: "Windows",
  macos: "macOS",
};

/** The environment a plugin reads: the edition's version, the contract, and the port's locale and
 *  system. */
export function environmentOf(
  port: EnvironmentPort,
  given: { readonly pluginVersion?: string; readonly locale?: string; contractVersion: string },
): EnvironmentInfo {
  const os = port.system && SYSTEMS[port.system];
  return {
    pluginVersion: given.pluginVersion ?? "",
    apiVersion: Number.parseInt(given.contractVersion, 10),
    contractVersion: given.contractVersion,
    locale: port.locale?.current() || given.locale || ENGLISH,
    // No port says which interface the client shows, and every surface the core draws is the
    // gamepad one's.
    isGamepadUi: true,
    ...(os ? { os } : {}),
  };
}

// The art kinds the Library port gives, by the name a plugin asks with.
const ART_KINDS = new Map<string, keyof AppArt>([
  ["hero", "hero"],
  ["portrait", "portrait"],
  ["landscape", "header"],
  ["logo", "logo"],
  ["icon", "icon"],
]);

export function tell<T>(listener: (value: T) => void, value: T) {
  try {
    listener(value);
  } catch {
    // A plugin's listener that throws stops only itself.
  }
}

/** Hears `listen`'s notices and passes on only an answer that differs from the last one passed. */
function changesOf<T>(read: () => T, listen: (heard: () => void) => () => void) {
  return (listener: (value: T) => void) => {
    let last = JSON.stringify(read());
    return listen(() => {
      const value = read();
      const key = JSON.stringify(value);
      if (key === last) return;
      last = key;
      tell(listener, value);
    });
  };
}

/** The registrations the runtime judged, and its notice of each change. */
export interface IntegrationsSource {
  records(): readonly RegistrationRecord[];
  subscribe(listener: () => void): () => void;
}

const standing = (r: RegistrationRecord) => r.state === "mounting" || r.state === "mounted";

// Whether the user left an integration on: each is, unless the document turns its name off.
export const integrationOn = (doc: SettingsDocument, name: string): boolean =>
  flagMap(doc.integrationsEnabled)[name] !== false;

// A name none of whose registrations stands takes the state of its last one.
const STATUS: Readonly<Record<RegistrationState, IntegrationInfo["status"]>> = {
  mounting: "ready",
  mounted: "ready",
  failed: "failing",
  refused: "absent",
  unmounted: "absent",
};

// One entry per name, in the order first received, installed while any of its registrations stands
// and named by the last that stands, else by the last.
function integrationsOf(
  records: readonly RegistrationRecord[],
  on: (name: string) => boolean,
  nameOf: (record: RegistrationRecord) => string,
): IntegrationInfo[] {
  const names = new Set(records.map((r) => r.name).filter(Boolean));
  return [...names].map((name) => {
    const named = records.filter((r) => r.name === name);
    const last = named.at(-1) as RegistrationRecord;
    const held = named.filter(standing).at(-1);
    return {
      id: name,
      displayName: nameOf(held ?? last),
      installed: held !== undefined,
      enabled: on(name),
      status: held ? "ready" : STATUS[last.state],
    };
  });
}

export interface DocumentReadsOptions {
  readonly document: DocumentSource;
  readonly registry: Registry;
  readonly environment: () => EnvironmentInfo;
  /** Resolves a shelf again now. */
  readonly refreshShelf?: (id: string) => void;
  /** The results of the shelves on show. */
  readonly results: Pick<Reads, "getShelfResult" | "subscribeShelfResult">;
  readonly focusedCard: FocusedCard;
  readonly art: ArtBook;
  readonly texts: PluginTexts;
  readonly integrations: IntegrationsSource;
  /** Why a game is or is not on a shelf; none answered without it. */
  readonly explain?: Reads["explainShelfGame"];
}

export function documentReads(o: DocumentReadsOptions): Reads {
  const doc = () => o.document.current();
  const subscribeTo = <T>(read: () => T) => changesOf(read, o.document.subscribe);
  const shelves = () => canonicalShelves(doc() as Stored, "shelf").map(shelfOf);
  const smartShelves = () => canonicalShelves(doc() as Stored, "smart").map(smartOf);
  const savedFilters = () => [
    ...list(doc(), "savedFilters").map(savedOf),
    ...o.registry.list<PublicSavedFilter & Doc>("savedFilter").map(savedOf),
  ];
  const nameOf = ({ name, displayName }: RegistrationRecord) => {
    const key = `integration_${name}`;
    const language = languageOf(o.environment().locale);
    return o.texts.find(language, key) ?? o.texts.find(ENGLISH, key) ?? displayName ?? name;
  };
  const integrations = () =>
    integrationsOf(o.integrations.records(), (name) => integrationOn(doc(), name), nameOf);
  const integrationChanges = (heard: () => void) => {
    const stops = [o.integrations.subscribe(heard), o.document.subscribe(heard)];
    return () => {
      for (const stop of stops) stop();
    };
  };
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
    // Only a mount refreshes a source, through its own reads.
    refreshShelfSource: () => {},
    ...o.results,
    getSavedFilters: savedFilters,
    getSavedSmartFilters: () => list(doc(), "savedSmartFilters").map(savedSmartOf),
    subscribeSavedFilters: subscribeTo(savedFilters),
    listTriggerCatalog: triggerCatalog,
    listShelfTemplates: shelfTemplates,
    listShortcuts: () => shortcuts(doc()),
    listKeyboardShortcuts: () => keyboardShortcuts(doc()),
    getFocusedCard: () => o.focusedCard.current(),
    subscribeFocusedCard(listener) {
      tell(listener, o.focusedCard.current());
      return o.focusedCard.subscribe(listener);
    },
    getAssetUrls: (appid, type) => assetUrls(o.art, appid, type),
    getProfiles: profiles,
    getActiveProfile: () => profiles().find((p) => p.active) ?? null,
    subscribeProfiles: subscribeTo(profiles),
    getIntegrations: integrations,
    subscribeIntegrations: changesOf(integrations, integrationChanges),
    getSettingsSnapshot: () => settingsOf(doc()),
    subscribeSettingsSnapshot: subscribeTo(() => settingsOf(doc())),
    getEnvironment: o.environment,
    getCapabilities: () => capabilitiesOf(o.environment().contractVersion),
    explainShelfGame: o.explain ?? (() => Promise.resolve(null)),
    registerTranslations: (locale, dict) => o.texts.add(locale, dict),
  };
}
