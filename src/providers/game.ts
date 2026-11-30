// The `game` data provider: the official fields of each game, from the Library port, the game lists
// and the online prices. A value the place does not give is unknown, never zero or false.
import type {
  DataCell,
  DataEnvelope,
  DataProviderDescriptor,
  FieldDescriptor,
} from "@deck-shelves/api";
import type { LibraryApp, LibraryPort } from "../ports";
import { OFFICIAL_ALIASES } from "./definitions";
import { groupsOf } from "./status";

/** Online prices of one game, in whole currency units. */
export interface Price {
  readonly price: number;
  readonly originalPrice?: number;
  readonly discount?: number;
}

export interface GameSources {
  readonly library: LibraryPort;
  /** The game lists' custom tags of a game. */
  readonly tags?: (appId: number) => readonly string[] | undefined;
  readonly prices?: (appId: number) => Price | undefined;
  /** Whether friends' activity may be read: it follows the online features. */
  readonly friendsAllowed?: () => boolean;
  /** The compatibility rating for this device's family; the Deck rating without one. */
  readonly ratingHere?: (app: LibraryApp) => string | undefined;
}

type Value = boolean | number | string | readonly string[];
type Read = (app: LibraryApp, s: GameSources) => Value | undefined;
type Declared<F> = F extends unknown ? Omit<F, "id" | "scope" | "displayName"> : never;
type Spec = Declared<FieldDescriptor> & { read: Read };

const RATING = {
  type: "enum",
  values: ["unknown", "unsupported", "playable", "verified"],
} as const;
const both = ["filter", "sort"] as const;
const KIND: Readonly<Record<string, string>> = { music: "soundtrack", application: "software" };

const flag =
  (pick: (a: LibraryApp) => boolean | undefined): Read =>
  (a) =>
    pick(a);
const positive = (n: number | undefined) => (typeof n === "number" && n > 0 ? n : undefined);
const shortcut = (a: LibraryApp) => a.kind === "shortcut";
const friends = (s: GameSources) =>
  s.friendsAllowed?.() === false ? undefined : s.library.friends?.();

const SPECS: Readonly<Record<string, Spec>> = {
  appId: { type: "number", uses: both, dependsOnAccount: false, read: (a) => a.appId },
  name: { type: "string", uses: ["filter"], dependsOnAccount: false, read: (a) => a.name },
  sortName: {
    type: "string",
    uses: ["sort"],
    dependsOnAccount: false,
    read: (a) => a.sortAs ?? a.name,
  },
  // A shortcut is installed when it takes space on the disk.
  installed: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: (a) =>
      shortcut(a) && a.installed === undefined
        ? (a.sizeOnDiskBytes ?? 0) > 0
        : a.installed === true,
  },
  installedElsewhere: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: flag((a) => a.installedElsewhere),
  },
  favorite: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.favorite === true,
  },
  hidden: { type: "boolean", uses: both, dependsOnAccount: false, read: (a) => a.hidden === true },
  nonSteam: { type: "boolean", uses: both, dependsOnAccount: false, read: shortcut },
  updatePending: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.updatePending === true,
  },
  cloudSaves: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.cloudSaves === true,
  },
  familyShared: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: flag((a) => a.familyShared),
  },
  owned: { type: "boolean", uses: both, dependsOnAccount: false, read: flag((a) => a.owned) },
  availableHere: {
    type: "boolean",
    uses: both,
    dependsOnAccount: false,
    read: flag((a) => a.availableHere),
  },
  friendsPlayedRecently: {
    type: "boolean",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => friends(s)?.playedRecently.includes(a.appId),
  },
  kind: {
    type: "enum",
    values: [
      "game",
      "software",
      "tool",
      "demo",
      "dlc",
      "video",
      "soundtrack",
      "config",
      "beta",
      "other",
      "shortcut",
    ],
    uses: both,
    dependsOnAccount: false,
    read: (a) => (a.kind === undefined ? undefined : (KIND[a.kind] ?? a.kind)),
  },
  // The client rates every app, its unknown category included.
  deckCompatibility: {
    ...RATING,
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.deckCompatibility ?? "unknown",
  },
  steamosCompatibility: {
    ...RATING,
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.steamosCompatibility ?? "unknown",
  },
  machineCompatibility: {
    ...RATING,
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.machineCompatibility ?? "unknown",
  },
  frameCompatibility: {
    ...RATING,
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.frameCompatibility ?? "unknown",
  },
  deviceCompatibility: {
    ...RATING,
    uses: both,
    dependsOnAccount: false,
    read: (a, s) => (s.ratingHere ? s.ratingHere(a) : a.deckCompatibility) ?? "unknown",
  },
  controllerSupport: {
    type: "enum",
    values: ["none", "partial", "full"],
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.controllerSupport,
  },
  vr: {
    type: "enum",
    values: ["none", "supported", "only"],
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.vr,
  },
  storage: {
    type: "enum",
    values: ["internal", "sd", "external"],
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.storage,
  },
  libraryFolder: {
    type: "string",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.libraryFolder,
  },
  playtime: {
    type: "duration",
    unit: "minutes",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.playtimeMinutes,
  },
  playtimeTwoWeeks: {
    type: "duration",
    unit: "minutes",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.playtimeTwoWeeksMinutes,
  },
  // A time of 0 is the client's way of saying it has none.
  lastPlayed: {
    type: "datetime",
    uses: both,
    dependsOnAccount: false,
    read: (a) => positive(a.lastPlayed),
  },
  purchaseDate: {
    type: "datetime",
    uses: both,
    dependsOnAccount: false,
    read: (a) => positive(a.purchased),
  },
  recentActivity: {
    type: "datetime",
    uses: ["filter"],
    dependsOnAccount: false,
    read: (a) => positive(a.recentActivity),
  },
  added: {
    type: "datetime",
    uses: both,
    dependsOnAccount: false,
    read: (a) => positive(a.purchased) ?? positive(a.added),
  },
  releaseDate: {
    type: "datetime",
    uses: both,
    dependsOnAccount: false,
    read: (a) => positive(a.released),
  },
  // A size of 0 on an app not installed is no size.
  sizeOnDisk: {
    type: "number",
    unit: "MiB",
    uses: both,
    dependsOnAccount: false,
    read: (a) => {
      const bytes = a.sizeOnDiskBytes;
      if (bytes === undefined || (bytes === 0 && a.installed !== true)) return undefined;
      return bytes / 1_048_576;
    },
  },
  metacritic: { type: "number", uses: both, dependsOnAccount: false, read: (a) => a.metacritic },
  reviewPercent: {
    type: "percentage",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.reviewPercent,
  },
  achievementPercent: {
    type: "percentage",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.achievementPercent,
  },
  achievementsUnlocked: {
    type: "number",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.achievementsUnlocked,
  },
  friendsPlayingNow: {
    type: "number",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => {
      const known = friends(s);
      return known ? (known.playingNow[String(a.appId)] ?? 0) : undefined;
    },
  },
  friendsOwning: {
    type: "number",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => {
      const owners = friends(s)?.owners;
      return owners ? (owners[String(a.appId)]?.length ?? 0) : undefined;
    },
  },
  // Ten for each friend playing it now, one for each friend who owns it.
  friendsTrend: {
    type: "number",
    uses: ["sort"],
    dependsOnAccount: true,
    read: (a, s) => {
      const known = friends(s);
      if (!known) return undefined;
      const id = String(a.appId);
      return (known.playingNow[id] ?? 0) * 10 + (known.owners?.[id]?.length ?? 0);
    },
  },
  // True while the place has price data at all; unknown without it.
  pricesKnown: {
    type: "boolean",
    uses: ["filter"],
    dependsOnAccount: true,
    read: (_a, s) => (s.prices ? true : undefined),
  },
  price: {
    type: "number",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => s.prices?.(a.appId)?.price,
  },
  originalPrice: {
    type: "number",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => s.prices?.(a.appId)?.originalPrice,
  },
  discount: {
    type: "percentage",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => {
      const price = s.prices?.(a.appId);
      return price ? (price.discount ?? 0) : undefined;
    },
  },
  genres: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.genres },
  storeCategories: {
    type: "set",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.storeCategories,
  },
  storeCategoryIds: {
    type: "set",
    uses: both,
    dependsOnAccount: false,
    read: (a) => a.storeCategoryIds,
  },
  storeTags: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.storeTags },
  playModes: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.playModes },
  franchise: { type: "string", uses: both, dependsOnAccount: false, read: (a) => a.franchise },
  launcher: { type: "string", uses: both, dependsOnAccount: false, read: (a) => a.launcher },
  developers: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.developers },
  publishers: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.publishers },
  collections: {
    type: "set",
    uses: both,
    dependsOnAccount: false,
    read: (a, s) =>
      s.library
        .collections()
        .filter((c) => c.appIds.includes(a.appId))
        .map((c) => c.id),
  },
  statusGroups: {
    type: "set",
    uses: both,
    dependsOnAccount: false,
    // A shortcut the client gives no status for is idle once installed.
    read: (a, s) => {
      if (a.displayStatus !== undefined) return groupsOf(a.displayStatus);
      if (!shortcut(a)) return undefined;
      return SPECS.installed?.read(a, s) === true ? ["installed_idle"] : ["not_installed"];
    },
  },
  displayStatus: {
    type: "number",
    uses: ["sort"],
    dependsOnAccount: false,
    read: (a) => a.displayStatus,
  },
  friendOwners: {
    type: "set",
    uses: ["filter"],
    dependsOnAccount: true,
    read: (a, s) => {
      const owners = friends(s)?.owners;
      return owners ? [...new Set(owners[String(a.appId)] ?? [])] : undefined;
    },
  },
  customTags: {
    type: "set",
    uses: both,
    dependsOnAccount: true,
    read: (a, s) => (s.tags ? [...(s.tags(a.appId) ?? [])] : undefined),
  },
  launcherTags: { type: "set", uses: both, dependsOnAccount: false, read: (a) => a.launcherTags },
};

const displayName = (name: string) =>
  name.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

export const GAME_FIELDS: readonly FieldDescriptor[] = Object.entries(SPECS).map(
  ([name, { read: _read, ...field }]) =>
    ({
      ...field,
      id: `game.${name}`,
      scope: "game",
      displayName: displayName(name),
    }) as FieldDescriptor,
);

export function gameProvider(sources: GameSources): DataProviderDescriptor {
  return {
    id: "game",
    displayName: "Games",
    fields: GAME_FIELDS,
    aliases: OFFICIAL_ALIASES,
    async resolve(query): Promise<DataEnvelope> {
      const apps = new Map(sources.library.apps().map((a) => [String(a.appId), a] as const));
      const cells: Record<string, Record<string, DataCell>> = {};
      for (const entity of query.entities) {
        const app = apps.get(entity);
        const row: Record<string, DataCell> = {};
        for (const field of query.fields) {
          const spec = SPECS[field.slice("game.".length)];
          // The id is known for any app asked, the ones the library does not list included.
          const value =
            field === "game.appId"
              ? Number(entity)
              : app && spec
                ? spec.read(app, sources)
                : undefined;
          row[field] = value === undefined ? { known: false } : { known: true, value };
        }
        cells[entity] = row;
      }
      return { cells, complete: true };
    },
    subscribe(onChange) {
      return sources.library.subscribe((change) =>
        onChange(change.apps ? { entities: change.apps.map(String) } : {}),
      );
    },
  };
}
