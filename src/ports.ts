// What an edition passes the core for the place it runs in.

/** Extra fields of a log line, by name. */
export type LogFields = Readonly<Record<string, unknown>>;

/** Where the core writes its log lines, with optional fields. */
export interface Logger {
  /** Writes a debug line. */
  debug(message: string, fields?: LogFields): void;
  /** Writes an informational line. */
  info(message: string, fields?: LogFields): void;
  /** Writes a warning. */
  warn(message: string, fields?: LogFields): void;
  /** Writes an error. */
  error(message: string, fields?: LogFields): void;
}

/** Why a backend call failed: its side is not ready, it took too long, or it threw. */
export type BackendFailure = "not-ready" | "timed-out" | "failed";

/** What a backend call rejects with; `reason` says why. */
export class BackendError extends Error {
  /** Creates the error; `message` is the reason when left out. */
  constructor(
    readonly reason: BackendFailure,
    message: string = reason,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

/** The call into the plugin's Python backend. */
export interface BackendPort {
  /** Calls a method with named arguments; rejects with a `BackendError`. */
  call(method: string, args?: Readonly<Record<string, unknown>>): Promise<unknown>;
  /** Listens to a backend event; the result stops listening. */
  on?(event: string, listener: (payload: unknown) => void): () => void;
}

/** The hosts the online features ask; a Network binding refuses every other. */
export const NETWORK_HOSTS: readonly string[] = ["store.steampowered.com"];

/** No network, no answer in time, a request the binding refuses (another host, not HTTPS, or a
 *  time-out it does not take), or anything else. */
export type NetworkFailure = "offline" | "timed-out" | "refused" | "failed";

/** What a Network call rejects with; `reason` says why. */
export class NetworkError extends Error {
  /** Creates the error; `message` is the reason when left out. */
  constructor(
    readonly reason: NetworkFailure,
    message: string = reason,
  ) {
    super(message);
    this.name = "NetworkError";
  }
}

/** A GET, the only request the core sends. */
export interface NetworkRequest {
  /** The full address, HTTPS and on one of `NETWORK_HOSTS`. */
  readonly address: string;
  /** How long to wait for the answer, in milliseconds. */
  readonly timeoutMs?: number;
}

/** The answer, whatever its status; a redirect is an answer too, never followed. */
export interface NetworkResponse {
  /** The HTTP status. */
  readonly status: number;
  /** `Content-Type` when the answer has one, the only header the core reads. */
  readonly headers: Readonly<Record<string, string>>;
  /** The body as text. */
  readonly body: string;
}

/**
 * The core's only way onto the network: GET requests to the listed hosts, plus the user's wishlist
 * and store country when the place can read them.
 */
export interface NetworkPort {
  /** Sends an HTTPS GET with verified TLS to one of `NETWORK_HOSTS`; rejects with a
   *  `NetworkError`, unsent for any other address. */
  request(request: NetworkRequest): Promise<NetworkResponse>;
  /** The app ids on the user's wishlist, in its order, read with the user's own session; rejects
   *  with a `NetworkError`. */
  wishlist?(): Promise<readonly number[]>;
  /** The store country of the user's session, as two letters. */
  country?(): Promise<string | undefined>;
}

/** A copy of the core's line, or a running copy of the earlier line. */
export type CopyLine = "core" | "earlier";

/** What a copy is doing: acting, standing by, or giving up the acting role. */
export type CopyStanding = "active" | "standing-by" | "releasing";

/** Why a copy stands by: another acts, another is releasing, or that one never confirmed. */
export type StandByReason = "another-acts" | "teardown-pending" | "teardown-unconfirmed";

/** What one running copy of the plugin says of itself. */
export interface CopyState {
  /** The edition's name. */
  readonly edition: string;
  /** The edition's version. */
  readonly version: string;
  /** Whether the copy acts, rather than standing by. */
  readonly acts: boolean;
  /** `core` when left out. */
  readonly line?: CopyLine;
  /** What the copy is doing, when it says. */
  readonly state?: CopyStanding;
  /** When it began to act, in milliseconds since the epoch. */
  readonly since?: number;
  /** Why it stands by, when it does. */
  readonly reason?: StandByReason;
}

/** How running copies of the plugin find each other, so one acts while the others stand by. */
export interface CoexistencePort {
  /** Publishes this copy's state, in place of the one before; the answer withdraws it. */
  publish(state: CopyState): () => void;
  /** The states the other running copies publish, never this copy's own. */
  others(): readonly CopyState[];
  /** Hears the other copies' states change; the result stops listening. */
  subscribe(listener: () => void): () => void;
}

/** Key-value storage private to the plugin, holding JSON values. */
export interface StoragePort {
  /** The value under `key`, or undefined when there is none. */
  read(key: string): Promise<unknown>;
  /** Stores a JSON value under `key`. */
  write(key: string, value: unknown): Promise<void>;
  /** Deletes the value under `key`. */
  remove(key: string): Promise<void>;
}

/**
 * What the place reads of the device. Every member is optional: one the place cannot read is left
 * out.
 */
export interface DeviceReadings {
  /** The device family, such as a handheld's model line. */
  readonly family?: string;
  /** What the device is: `deck`, `machine`, `frame`, `desktop`, `handheld-arm` or `unknown`. */
  readonly kind?: string;
  /** From 0 to 100: the place's fraction times 100, only when there is a battery. */
  readonly batteryLevel?: number;
  /** Charging or full. */
  readonly charging?: boolean;
  /** The battery is discharging. */
  readonly discharging?: boolean;
  /** An external display is connected. */
  readonly externalDisplay?: boolean;
  /** The size of the screen the plugin draws on, in pixels. */
  readonly screenWidth?: number;
  /** The screen's height, in pixels. */
  readonly screenHeight?: number;
  /** A controller other than the device's own is connected. */
  readonly externalController?: boolean;
  /** `gamepad` or `pointer`, from the last input. */
  readonly inputMode?: string;
  /** The ids of the library folders mounted now, and their categories (`internal`, `external`,
   *  `network`), when the place can list them. */
  readonly mountedLibraries?: readonly string[];
  /** The categories of the library folders mounted now. */
  readonly mountedLibraryCategories?: readonly string[];
  /** A game is running. */
  readonly gameRunning?: boolean;
  /** True once the place has read the performance counters. */
  readonly performanceRead?: boolean;
  /** CPU use, from 0 to 100. */
  readonly cpuPercent?: number;
  /** Memory still available, from 0 to 100. */
  readonly memoryAvailablePercent?: number;
  /** Measured while asked for, over the last frames drawn. */
  readonly framesPerSecond?: number;
  /** The addresses of the connected Bluetooth devices, when the place can tell. */
  readonly bluetoothConnected?: readonly string[];
  /** The paired Bluetooth devices, for the user to pick one. */
  readonly bluetoothPaired?: readonly { readonly address: string; readonly name: string }[];
  /** Headphones are connected. */
  readonly headphones?: boolean;
  /** Space still free on the drive the library is on, from 0 to 100. */
  readonly storageFreePercent?: number;
  /** Whether the device reaches a network now. */
  readonly networkUp?: boolean;
}

/** The operating system the client runs on. */
export type SystemName = "steamos" | "linux" | "windows" | "macos";

/**
 * What the core needs of the place itself: its name and version, clock, timers, randomness and
 * device readings.
 */
export interface EnvironmentPort {
  /** The place's name, for a text that says where the plugin runs. */
  readonly label?: string;
  /** The place's version, for a text that says where the plugin runs. */
  readonly version?: string;
  /** The operating system the client runs on. */
  readonly system?: SystemName;
  /** The user's language as a BCP 47 tag, and its changes. */
  readonly locale?: {
    current(): string | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** The language the client's interface is in, as a BCP 47 tag, and its changes; undefined when
   *  the client does not name it. The user's own choice for the plugin is `locale`. */
  readonly clientLanguage?: {
    current(): string | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** The place's clock. */
  readonly clock: {
    now(): number;
    /** Minutes the local time is ahead of UTC at an instant, now without one; the device's own
     *  offset when the place does not say. */
    offsetMinutes?(at?: number): number;
    /** The time zone's IANA name, as "Europe/Lisbon"; local days follow the offset without it. */
    timeZoneName?(): string;
  };
  /** Runs `run` once after `ms`; the result cancels it. */
  readonly timers: { set(ms: number, run: () => void): () => void };
  /** A number from 0 up to 1. */
  readonly random?: () => number;
  /** `count` bytes from a source fit for secrets. */
  readonly randomBytes?: (count: number) => Uint8Array;
  /** The SHA-256 digest of a text's UTF-8 bytes, in lowercase hex. */
  readonly digest?: (text: string) => Promise<string>;
  /** The device's readings, each left out when the place cannot give it. */
  readonly device?: {
    read(): DeviceReadings;
    subscribe(listener: () => void): () => void;
    /** The official `device` fields the core's rules and shown shelves read, sorted, each time
     *  that set changes; the place may measure only these. */
    fieldsInUse?(fields: readonly string[]): void;
  };
}

/**
 * One app as the place lists it. Times are milliseconds since the epoch; a value the place cannot
 * give is left out.
 */
export interface LibraryApp {
  /** The app's id. */
  readonly appId: number;
  /** The app's name. */
  readonly name: string;
  /** The name to sort by, when it differs from `name`. */
  readonly sortAs?: string;
  /** `game`, `software`, `tool`, `demo`, `dlc`, `video`, `soundtrack`, `shortcut` and the rest. */
  readonly kind?: string;
  /** Installed on this device. */
  readonly installed?: boolean;
  /** Installed on another of the account's devices. */
  readonly installedElsewhere?: boolean;
  /** In the user's favorites. */
  readonly favorite?: boolean;
  /** Hidden from the library. */
  readonly hidden?: boolean;
  /** An update waits to be installed. */
  readonly updatePending?: boolean;
  /** Steam Cloud saves are on for it. */
  readonly cloudSaves?: boolean;
  /** A shortcut the place streams from the cloud. */
  readonly streamed?: boolean;
  /** Can run on this device's platform. */
  readonly availableHere?: boolean;
  /** Borrowed through family sharing. */
  readonly familyShared?: boolean;
  /** Owned by the account rather than borrowed or added. */
  readonly owned?: boolean;
  /** The client's display status number. */
  readonly displayStatus?: number;
  /** Steam Deck compatibility verdict, as the client names it. */
  readonly deckCompatibility?: string;
  /** SteamOS compatibility verdict, as the client names it. */
  readonly steamosCompatibility?: string;
  /** Steam Machine compatibility verdict, as the client names it. */
  readonly machineCompatibility?: string;
  /** Steam Frame compatibility verdict, as the client names it. */
  readonly frameCompatibility?: string;
  /** The level of controller support the store lists. */
  readonly controllerSupport?: string;
  /** The id of the library folder the app is installed in. */
  readonly libraryFolder?: string;
  /** The folder's kind: `internal`, `external` or `network`; a memory card is `external`. */
  readonly storage?: string;
  /** Total time played, in minutes. */
  readonly playtimeMinutes?: number;
  /** Time played in the last two weeks, in minutes. */
  readonly playtimeTwoWeeksMinutes?: number;
  /** When it was last played. */
  readonly lastPlayed?: number;
  /** When the account bought it. */
  readonly purchased?: number;
  /** The last activity the client records for the app, such as an update or a purchase. */
  readonly recentActivity?: number;
  /** When it entered the library. */
  readonly added?: number;
  /** When it was released. */
  readonly released?: number;
  /** Space it takes on disk, in bytes. */
  readonly sizeOnDiskBytes?: number;
  /** The Metacritic score, from 0 to 100. */
  readonly metacritic?: number;
  /** The share of positive store reviews, from 0 to 100. */
  readonly reviewPercent?: number;
  /** The share of achievements unlocked, from 0 to 100. */
  readonly achievementPercent?: number;
  /** How many achievements are unlocked. */
  readonly achievementsUnlocked?: number;
  /** The developers' names. */
  readonly developers?: readonly string[];
  /** The publishers' names. */
  readonly publishers?: readonly string[];
  /** The store's genres. */
  readonly genres?: readonly string[];
  /** The store's categories, by name. */
  readonly storeCategories?: readonly string[];
  /** The store's categories, by id. */
  readonly storeCategoryIds?: readonly string[];
  /** The store's user tags, as ids and as the client's names of each. */
  readonly storeTags?: readonly string[];
  /** `single`, `multi`, `coop`, `online`, `local`, `local_coop`, `local_versus`. */
  readonly playModes?: readonly string[];
  /** `none`, `supported` or `only`. */
  readonly vr?: string;
  /** The franchise the store lists, when it does. */
  readonly franchise?: string;
  /** The launcher a shortcut belongs to, and the tags its parser gave it. */
  readonly launcher?: string;
  /** The tags the shortcut's launcher parser gave it. */
  readonly launcherTags?: readonly string[];
}

/** A collection or a library tab: its apps in its own order. */
export interface LibraryList {
  /** The list's id. */
  readonly id: string;
  /** The list's name. */
  readonly name: string;
  /** The path the place opens it at, for a tab. */
  readonly path?: string;
  /** A collection the client fills by its own rules. */
  readonly dynamic?: boolean;
  /** The ids of its apps, in the list's own order. */
  readonly appIds: readonly number[];
}

/** What the user's friends play, by app. */
export interface FriendsActivity {
  /** Friends in each app now, by app id. */
  readonly playingNow: Readonly<Record<string, number>>;
  /** The ids of the apps friends played lately. */
  readonly playedRecently: readonly number[];
  /** The friends who own each app, by app id, as opaque account ids. */
  readonly owners?: Readonly<Record<string, readonly string[]>>;
  /** The last time any friend played each app, by app id, in milliseconds since the epoch; with
   *  it, the filter's days set the window, without it the apps played lately pass. */
  readonly lastPlayed?: Readonly<Record<string, number>>;
}

/** For each kind of an app's art, the addresses to try in order. */
export interface AppArt {
  /** The portrait capsule's addresses. */
  readonly portrait: readonly string[];
  /** The landscape header a featured card shows. */
  readonly header: readonly string[];
  /** The wide hero image's addresses. */
  readonly hero: readonly string[];
  /** The logo's addresses, drawn over the hero. */
  readonly logo: readonly string[];
  /** The small icon's addresses. */
  readonly icon: readonly string[];
}

/** An app's descriptions, as the place has them; a missing one is left out. */
export interface AppDescriptions {
  /** A line or two, for cards and the screensaver. */
  readonly short?: string;
  /** The long description. */
  readonly full?: string;
}

/** A friend in an app, as the place describes them. */
export interface FriendInApp {
  /** The avatar's address, when the place has one. */
  readonly avatar?: string;
}

/** What the quick action of an app does. */
export type QuickActionKind =
  "play" | "resume" | "install" | "update" | "pause" | "stream" | "uninstall";

/** What one press does for an app in its state now. */
export interface QuickAction {
  /** What it does. */
  readonly kind: QuickActionKind;
  /** Does it. */
  run(): void;
}

/** One of the user's screenshots, by the address its image loads from. */
export interface Screenshot {
  /** The app the screenshot is from. */
  readonly appId: number;
  /** The address its image loads from. */
  readonly address: string;
}

/** A library folder, named as the user knows it. */
export interface LibraryFolder {
  /** The folder's id, which `LibraryApp.libraryFolder` names. */
  readonly id: string;
  /** The folder's name as the user knows it. */
  readonly name: string;
  /** Where the folder lives. */
  readonly kind: "internal" | "external" | "network";
  /** Whether the drive is mounted now. */
  readonly mounted: boolean;
}

/** The store's lists of the languages an app comes in, by kind of support. */
export interface LanguageLists {
  /** When the store gave them, in milliseconds since the epoch. */
  readonly at: number;
  /** Whether a language a list leaves out is one the app does not have that way. */
  readonly complete: boolean;
  /** The languages of its interface, as the game criteria's tags. */
  readonly interface: readonly string[];
  /** The languages of its audio. */
  readonly audio: readonly string[];
  /** The languages of its subtitles. */
  readonly subtitles: readonly string[];
}

/** The languages apps come in, as the place and the store tell them. */
export interface AppLanguages {
  /** The languages an app comes in with any support, as the game criteria's tags; undefined when
   *  the place says nothing of it, never an empty list. It asks no network. */
  of(appId: number): readonly string[] | undefined;
  /** Asks the store for the lists of these apps, in the library or not. `arrived` hears each group
   *  as it comes, the signal ends the call, and it settles with no failure. The core calls it only
   *  with the online features on. */
  lists(
    appIds: readonly number[],
    options: {
      arrived(lists: ReadonlyMap<number, LanguageLists>): void;
      readonly signal?: AbortSignal;
    },
  ): Promise<void>;
}

/**
 * The user's library as the place lists it: apps, collections, tabs, friends and art. Optional
 * members are left out where the place cannot give them.
 */
export interface LibraryPort {
  /** False until the place has listed the library once. */
  readonly loaded: boolean;
  /** Every app the place lists now. */
  apps(): readonly LibraryApp[];
  /** The user's collections. */
  collections(): readonly LibraryList[];
  /** The library's tabs. */
  tabs(): readonly LibraryList[];
  /** Opens an app's page in the library. */
  openApp?(appId: number): void;
  /** Opens the library at a shelf's source, under the shelf's title. */
  openSource?(source: unknown, title: string): void;
  /** What friends play, when the place can tell. */
  friends?(): FriendsActivity;
  /** The friends in an app now, or now and recently. */
  friendsIn?(appId: number, recently: boolean): readonly FriendInApp[];
  /** Hears the official `game` fields the shelves on show read, sorted, each time they change; the
   *  place loads what they need and tells it through `subscribe`. */
  fieldsInUse?(fields: readonly string[]): void;
  /** The addresses of an app's art, by kind. */
  art?(appId: number): Promise<AppArt>;
  /** An app's descriptions. */
  descriptions?(appId: number): Promise<AppDescriptions>;
  /** What pressing the app's quick action does now, or undefined when it has none. */
  quickAction?(appId: number): QuickAction | undefined;
  /** The library folders, listed again on each call. */
  folders?(): Promise<readonly LibraryFolder[]>;
  /** Whether the place tells which apps the user hid; it does without the member. */
  tellsHidden?(): boolean;
  /** The client's own names of the Steam features, by the store's id. */
  featureNames?(): Readonly<Record<string, string>>;
  /** The client's recent games, newest first. */
  recent?(): Promise<readonly number[]>;
  /** The user's screenshots, at most 30, as many as the client's own screensaver settings allow. */
  screenshots?(): Promise<readonly Screenshot[]>;
  /** Of these apps, in their order, those the client's own screensaver settings let it show
   *  screenshots of; every one without the member. */
  screenshotsAllowed?(appIds: readonly number[]): readonly number[];
  /** Opens the store at an app's page, at the user's wishlist or at its specials. */
  openStore?(at: number | "wishlist" | "specials"): void;
  /** The languages apps come in. */
  readonly languages?: AppLanguages;
  /** Hears the library load and change, friends' activity included; `apps` names the apps that
   *  changed, all when left out. An empty `apps` tells that every app's art was renewed. The core
   *  adds `listed`, those of `apps` whose listing moved, to what it passes on. */
  subscribe(
    listener: (change: {
      readonly apps?: readonly number[];
      readonly listed?: readonly number[];
    }) => void,
  ): () => void;
}

/** Whether the place leaves the hidden apps out of what it tells. */
export const hiddenLeftOut = (library: LibraryPort | undefined): boolean =>
  library?.tellsHidden?.() === false;

/** The signed-in account, as the place knows it. */
export interface AccountPort {
  /** The signed-in account as an opaque id, or undefined when unknown. */
  current(): string | undefined;
  /** Hears the account change; the result stops listening. */
  subscribe(listener: () => void): () => void;
}

/** The device records the earlier line kept in the renderer's storage, read by name; it never writes. */
export interface EarlierRecordsPort {
  /** The record's stored text, or undefined when there is none. */
  read(name: string): Promise<string | undefined>;
}

/** Text values under keys in the user's per-account storage that follows them across devices. */
export interface RoamingStoragePort {
  /** The value under `key`; undefined when there is none, as after `remove`. It rejects only when
   *  the place could not read, and the core then takes nothing of the account as known. */
  read(key: string): Promise<string | undefined>;
  /** Stores a value under `key`. */
  write(key: string, value: string): Promise<void>;
  /** Removes `key` and its value; left out where the place cannot. */
  remove?(key: string): Promise<void>;
  /** The longest value, in characters, the place stores intact, when it knows. */
  readonly ceiling?: number;
}

/** Why the place left a collection as it was. */
export type SteamCollectionRefusal =
  | "unconfirmed-build"
  | "account-changed"
  | "not-offered"
  | "not-ready"
  | "not-found"
  | "clients"
  | "partners"
  | "dynamic"
  | "not-editable"
  | "bad-name"
  | "name-taken"
  | "bad-apps"
  | "bad-filter"
  | "not-exact"
  | "failed";

/** What a change to a collection came to; `left` names the apps that stayed as they were. */
export type SteamCollectionChange =
  | { readonly ok: true; readonly result: "done" | "no-effect"; readonly id: string }
  | {
      readonly ok: true;
      readonly result: "partial";
      readonly id: string;
      readonly left: readonly number[];
    }
  | { readonly ok: false; readonly reason: SteamCollectionRefusal };

/** What the place offers of the changes now. */
export interface SteamCollectionsReport {
  /** The client's collections are there to change. */
  readonly store: boolean;
  /** The collections are loaded. */
  readonly ready: boolean;
  /** The client is one the changes were checked on; left out until the place knows. */
  readonly confirmed?: boolean;
  /** The client is one the dynamic collections were checked on; left out until the place knows. */
  readonly confirmedDynamic?: boolean;
  /** Each change, by its member's name: true when the client takes it. */
  readonly create: boolean;
  readonly createDynamic?: boolean;
  readonly rename: boolean;
  readonly add: boolean;
  readonly remove: boolean;
  readonly delete: boolean;
}

/** Every one of the values, or any one of them. */
export type SteamCollectionChoice<T> =
  { readonly all: readonly T[] } | { readonly any: readonly T[] };

/** Where an app is, or whether it was ever played, as a dynamic collection asks it. */
export type SteamCollectionState = "installed" | "ready" | "played" | "never-played";

/** A feature a dynamic collection asks of an app; a rating also takes the ratings above it. */
export type SteamCollectionFeature =
  | "controller"
  | "local-multiplayer"
  | "deck-verified"
  | "deck-playable"
  | "deck-not-unsupported"
  | "steamos-compatible"
  | "steamos-not-unsupported"
  | "machine-verified"
  | "machine-playable"
  | "machine-not-unsupported"
  | "frame-verified"
  | "frame-playable"
  | "frame-not-unsupported";

/** What a dynamic collection holds: every app of the library that passes each part given. */
export interface SteamCollectionFilter {
  readonly states?: SteamCollectionChoice<SteamCollectionState>;
  readonly features?: SteamCollectionChoice<SteamCollectionFeature>;
  /** The store's tags, by id. */
  readonly tags?: SteamCollectionChoice<number>;
  /** The languages the store lists, as language tags such as `pt-BR`. */
  readonly languages?: SteamCollectionChoice<string>;
  /** The store's categories, by id. */
  readonly categories?: SteamCollectionChoice<number>;
}

/**
 * The changes to the user's own collections. Each goes to the user's account, so the core calls
 * one only on the user's press; the place asks no confirmation and repeats nothing.
 */
export interface SteamCollectionsPort {
  /** Makes a collection of `appIds`; a name another one has, in any letter case, is refused. */
  create(name: string, appIds?: readonly number[]): Promise<SteamCollectionChange>;
  /**
   * Makes a collection the client fills by `filter`; one it cannot keep to the letter is refused.
   * The client fills it from its whole library, so a place offers this only when its Library port
   * lists every app the client's library holds, of every kind.
   */
  createDynamic?(name: string, filter: SteamCollectionFilter): Promise<SteamCollectionChange>;
  /** Gives the collection another name. */
  rename(id: string, name: string): Promise<SteamCollectionChange>;
  /** Puts the apps in the collection. */
  add(id: string, appIds: readonly number[]): Promise<SteamCollectionChange>;
  /** Takes the apps out of the collection. */
  remove(id: string, appIds: readonly number[]): Promise<SteamCollectionChange>;
  /** Deletes the collection; its games stay in the library. */
  delete(id: string): Promise<SteamCollectionChange>;
  /** What the place offers now, read again each time. */
  report(): SteamCollectionsReport;
}

/** Something that happened to the device or an app, with the time it was seen. */
export type AppEvent = {
  /** `idle` and `active` tell the user's activity as the place sees it. */
  readonly kind: "suspend" | "resume" | "start" | "stop" | "idle" | "active";
  /** When it happened, in milliseconds since the epoch. */
  readonly at: number;
  /** The app that started or stopped. */
  readonly appId?: number;
};

/** The device's and the apps' lifecycle, as the place reports it. */
export interface AppEventsPort {
  /** Hears every event; the result stops listening. */
  subscribe(listener: (event: AppEvent) => void): () => void;
}

/** What the screens draw with. Nodes are the place's React elements. */
export interface UiPort {
  /** The client's components and helpers, in the shape the UI library's host port takes. */
  readonly components: object;
  /** The place's React. */
  readonly react: unknown;
  /** Where to draw, for a place that draws nothing of the plugin's itself. */
  readonly root?: unknown;
  /** The place's portal function, for a place that draws the plugin's overlays through one. */
  readonly portal?: unknown;
}

/** How serious the mark on the panel's icon is. */
export type PanelMarkState = "danger" | "warning" | "update";

/** A mark drawn on the panel's icon, with the words that describe it. */
export interface PanelMark {
  /** How serious the mark is. */
  readonly state: PanelMarkState;
  /** The mark's meaning in words, for the tab's accessible name. */
  readonly label: string;
}

/** What the plugin puts in the Quick Access menu: its title, icon and content. */
export interface QuickAccessPanel {
  /** The panel's title, in the user's language. */
  readonly title: string;
  /** The plugin's icon as SVG markup, for a place that takes markup. */
  readonly iconMarkup: string;
  /** The icon as a node, with the mark drawn into it when the port has no mark member. */
  readonly icon: () => unknown;
  /** The title row, drawn above the body or apart from it as the place does. */
  readonly titleRow: () => unknown;
  /** Draws the panel's body. */
  readonly content: () => unknown;
}

/** The plugin's own panel in the Quick Access menu. */
export interface QuickAccessPort {
  /** Puts the plugin's panel in the Quick Access menu; the answer takes it out. */
  panel(panel: QuickAccessPanel): () => void;
  /** Hears the panel appear and go away; the result stops listening. */
  subscribeShown(listener: (shown: boolean) => void): () => void;
  /** Puts a mark on the panel's icon, or takes it off with undefined. */
  mark?(mark: PanelMark | undefined): void;
}

/** What a toast is about, which the place may draw an icon or a color for. */
export type ToastKind =
  | "update"
  | "suggestion"
  | "success"
  | "error"
  | "warning"
  | "info"
  | "export"
  | "import"
  | "reset"
  | "copy"
  | "profile"
  | "delete"
  /** A new edition of the yearly recap. */
  | "rewind";

/** A short message the place shows the user. */
export interface Toast {
  /** The heading. */
  readonly title: string;
  /** The message. */
  readonly body: string;
  /** How long to show it, in milliseconds; the place's default when left out. */
  readonly durationMs?: number;
  /** What it is about. */
  readonly kind: ToastKind;
  /** The kind's icon as a node, for a place that draws one. */
  readonly icon?: unknown;
  /** A picture of the toast's own, as a node, that a place drawing a large picture shows in place
   *  of the plugin's mark. */
  readonly picture?: unknown;
  /** Runs when the user presses the toast, for a place that lets them. */
  readonly onActivate?: () => void;
}

/** How the plugin tells the user something: a toast and the log. */
export interface NotificationsPort {
  /** Shows a toast. */
  toast(toast: Toast): void;
  /** The log the plugin writes to. */
  readonly log: Logger;
}

/** Full pages the plugin registers under its own path in the place. */
export interface PagesPort {
  /** Registers a full page under the plugin's own path; the answer removes it. */
  register(path: string, page: () => unknown): () => void;
  /** Opens a registered page by its path. */
  open(path: string): void;
  /** Goes back from the page. */
  back(): void;
}

/** The place's own pages for the plugin. */
export type HostPage = "plugin" | "logs" | "updates";

/** The place's own pages for the plugin, opened by name. */
export interface HostPagePort {
  /** Opens one of the place's pages for the plugin. */
  open(page: HostPage): void;
  /** Opens an address in the system's browser. */
  openAddress?(address: string): void;
  /** The pages this place opens; every one without the member. */
  readonly pages?: readonly HostPage[];
}

/** The client's idle timeouts, in seconds; one the client does not set is left out. */
export interface IdleTimeouts {
  /** Seconds of idle time before the client acts, on mains power. */
  readonly onPower?: number;
  /** Seconds of idle time before the client acts, on battery. */
  readonly onBattery?: number;
}

/** The client's own settings the plugin reads and changes: its idle timeouts and screensaver. */
export interface ClientSettingsPort {
  /** The client's idle timeouts now. */
  readIdle(): Promise<IdleTimeouts>;
  /** Sets the client's idle timeouts; a timeout left out stays as it is. */
  writeIdle(timeouts: IdleTimeouts): Promise<void>;
  /** Whether the client's own screensaver shows now. */
  screensaverShown?(): boolean;
}

/** What the place answers now, and its changes; undefined while it cannot tell. */
export interface PlaceAnswer {
  current(): boolean | undefined;
  subscribe(listener: () => void): () => void;
}

/**
 * How the client looks and moves beyond its own defaults. An answer left out or undefined is never
 * read as a no: the screens stay as they are without the port.
 */
export interface AppearancePort {
  /** Whether a visual theme other than the client's own look is on. */
  readonly theme?: PlaceAnswer;
  /** Whether the user asked for less motion, in the client or in the system. */
  readonly reducedMotion?: PlaceAnswer;
}

/** The client's own Quick Access tabs, in the strip's order. */
export const QAM_TABS = [
  "notifications",
  "friends",
  "quick-settings",
  "performance",
  "soundtrack",
  "help",
] as const;

/** One of the client's Quick Access tabs, by name. */
export type QamTab = (typeof QAM_TABS)[number];

/** A place among a tab's rows: below what the tab keeps in place, before or after the control that
 *  sets the performance overlay's level, or after the last row. */
export type QamSectionAnchor = "top" | "before-overlay-level" | "after-overlay-level" | "end";

/** Each tab's anchors in on-screen order. */
export const QAM_SECTION_ANCHORS: Readonly<Record<QamTab, readonly QamSectionAnchor[]>> = {
  notifications: ["top", "end"],
  friends: ["top", "end"],
  "quick-settings": ["top", "end"],
  performance: ["top", "before-overlay-level", "after-overlay-level", "end"],
  soundtrack: ["top", "end"],
  help: ["top", "end"],
};

/** Why an anchor is not offered on this device. */
export type QamAnchorReason =
  "unsupported" | "not-found" | "conflict" | "turned-off" | "paused" | "failed" | "pending";

/** What one tab offers now: the anchors in on-screen order, and why each other one is not. */
export interface QamAnchors {
  /** The anchors the tab offers, in on-screen order. */
  readonly anchors: readonly QamSectionAnchor[];
  /** Why each anchor that is not offered is not. */
  readonly reasons: Readonly<Partial<Record<QamSectionAnchor, QamAnchorReason>>>;
}

/** Either status ends the section. */
export type QamSectionStatus =
  | {
      readonly kind: "failed";
      readonly failure: "thrown" | "not-found" | "other";
      readonly detail: string;
    }
  | { readonly kind: "unavailable" };

/** One of the plugin's sections inside a client tab, under a title the place draws from `label`. */
export interface QamSection {
  /** The section's id, unique among the plugin's sections. */
  readonly id: string;
  /** The tab it goes in. */
  readonly tab: QamTab;
  /** Where in the tab it goes. */
  readonly anchor: QamSectionAnchor;
  /** The title the place draws over it. */
  readonly label: string;
  /** A node, or a function giving one, called only while the section shows. */
  readonly content: unknown;
  /** True when the section is ready as it is added; otherwise `markReady` says so later. */
  readonly ready?: boolean;
  /** Told when the section fails or the place can no longer show it. */
  onStatus?(status: QamSectionStatus): void;
}

/** A section placed inside one of the client's tabs. */
export interface QamSectionHandle {
  /** Replaces the content; false once the section ended. */
  update(content: unknown): boolean;
  /** Tells the place the section is ready to show. */
  markReady(): void;
  /** Takes the section out; later calls do nothing. */
  remove(): void;
}

/** The plugin's sections inside the client's own tabs. */
export interface TabSectionsPort {
  /** The tab's offered anchors and a reason for each other one; never throws. */
  anchors(tab: QamTab): QamAnchors;
  /** Hears each change of a tab's answer. */
  onChange(listener: (tab: QamTab, answer: QamAnchors) => void): () => void;
  /** Adds a section; throws when the anchor is not offered or the section is refused. */
  add(section: QamSection): QamSectionHandle;
}

/** One of the plugin's tabs in the column beside the Quick Access menu. */
export interface SidecarTab {
  /** The tab's id. */
  readonly id: string;
  /** The tab's title, in the user's language. */
  readonly title: string;
  /** Draws the tab's body. */
  readonly content: () => unknown;
}

/** What the plugin gives the column itself. */
export interface SidecarColumn {
  /** The label of the column's back control, in the user's language. */
  readonly backLabel?: string;
}

/** The column beside the Quick Access menu, where the plugin puts its own tabs. */
export interface SidecarPort {
  /** Puts the plugin's tabs in the column, in place of the ones it put before; the answer takes
   *  them out. */
  tabs(tabs: readonly SidecarTab[], column?: SidecarColumn): () => void;
  /** Opens the column on a tab, or the first, right after the user's press in the panel. */
  open?(tab?: string): void;
  /** Closes the column. */
  close?(): void;
  /** Hears the column open and close. */
  subscribeOpen(listener: (open: boolean) => void): () => void;
}

/** The place's dialog for picking a file or a folder. */
export interface FilePickerPort {
  /** A file the user picks, from `start` and among `extensions` when given; undefined when they
   *  cancel. */
  pickFile(options?: {
    readonly start?: string;
    readonly extensions?: readonly string[];
  }): Promise<string | undefined>;
  /** A folder the user picks, from `start` when given; undefined when they cancel. */
  pickFolder(options?: { readonly start?: string }): Promise<string | undefined>;
}

/** Which modifier keys are held as a keyboard event happens. */
export interface KeyModifiers {
  /** Control is held. */
  readonly ctrl: boolean;
  /** Shift is held. */
  readonly shift: boolean;
  /** Alt is held. */
  readonly alt: boolean;
  /** The meta key is held. */
  readonly meta: boolean;
}

/** The controller buttons a place names. */
export type ControllerButton =
  | "A"
  | "B"
  | "X"
  | "Y"
  | "L1"
  | "R1"
  | "L2"
  | "R2"
  | "L3"
  | "R3"
  | "L4"
  | "R4"
  | "L5"
  | "R5"
  | "VIEW"
  | "MENU"
  | "DPAD_UP"
  | "DPAD_DOWN"
  | "DPAD_LEFT"
  | "DPAD_RIGHT"
  | "STEAM"
  | "QAM";

/** A controller button, by the place's number for it and its name when the place knows it, or a
 *  keyboard key, by its code, going down or up. */
export type InputEvent =
  | {
      readonly device: "controller";
      readonly button: number;
      readonly name?: ControllerButton;
      readonly pressed: boolean;
    }
  | {
      readonly device: "keyboard";
      readonly code: string;
      readonly pressed: boolean;
      readonly repeat: boolean;
      readonly modifiers: KeyModifiers;
    };

/** The client's on-screen keyboard. */
export interface OnScreenKeyboard {
  /** Shows it as the client does, or, given the field, as a touch on that field does. */
  show(field?: unknown): void;
  /** Hides it. */
  hide(): void;
  /** Takes the keys it sends, by their names, until the answer gives them back. */
  take?(listener: (key: string) => void): () => void;
}

/** The controller and keyboard input the plugin hears while no game runs. */
export interface InputPort {
  /** Hears every press and release while no game runs. */
  subscribe(listener: (event: InputEvent) => void): () => void;
  /** The client's on-screen keyboard, where the place has one. */
  readonly keyboard?: OnScreenKeyboard;
}

/** The client's own Home cards, measured in pixels. */
export interface CardMeasures {
  /** A card's width, in pixels. */
  readonly width: number;
  /** A card's height, in pixels. */
  readonly height: number;
  /** The art's height, when the card draws text under it. */
  readonly artHeight?: number;
  /** The space between cards, in pixels. */
  readonly gap: number;
  /** A featured card's width, in pixels. */
  readonly featuredWidth?: number;
  /** A featured card's height, in pixels. */
  readonly featuredHeight?: number;
  /** A featured card's art height, in pixels. */
  readonly featuredArtHeight?: number;
}

/** The class names the client's themes reach its rows and cards by. */
export interface CardClasses {
  /** The class of a row. */
  readonly row?: string;
  /** The class of a row's title. */
  readonly title?: string;
  /** The class of a card. */
  readonly card?: string;
  /** The class of a card's art box. */
  readonly art?: string;
  /** The class of the art's image. */
  readonly image?: string;
}

/** How the client draws its own Home cards, for the plugin's cards to look the same. */
export interface CardAppearance {
  /** The card sizes, when the place measured them. */
  readonly measures?: CardMeasures;
  /** A CSS length. */
  readonly radius?: string;
  /** The class names the client's themes reach its cards by. */
  readonly classes?: CardClasses;
  /**
   * The client's own compatibility mark, drawn in place of the plugin's: a component given the
   * verdict as `category` (1 unsupported, 2 playable, 3 verified) and a `className`.
   */
  readonly compatibilityMark?: unknown;
}

/** The plugin's area on the Home, once mounted. */
export interface HomeAreaHandle {
  /** Shows the area; nothing of it is drawn before. */
  ready(): void;
  /** Takes the area off the Home. */
  remove(): void;
}

/** A block of the client's own Home the plugin may hide. */
export type HomeBlock = "recents" | "tabs";

/** Where the focus goes as the overlay closes: an app's card in one of the plugin's rows, or the
 *  client's recents row, at an app's tile when given. */
export type OverlayFocus =
  | { readonly row: string; readonly appId: number }
  | { readonly recents: true; readonly appId?: number };

/** Why the overlay closed by itself: B, an input, the Home leaving, another taking it, a failure. */
export type OverlayClosed = "back" | "input" | "left" | "taken" | "failed";

/** What an overlay over the Home draws and how input reaches it. */
export interface HomeOverlayOptions {
  /** Draws the overlay's content. */
  readonly content: () => unknown;
  /** Any input closes it and goes no further. */
  readonly dismissOnInput?: boolean;
  /** It takes no focus, and every input goes on to the Home under it while the plugin closes it; a
   *  place that cannot let input through closes it on any input. */
  readonly passInput?: boolean;
  /** Told why the overlay closed by itself. */
  readonly closed?: (reason: OverlayClosed) => void;
}

/** The overlay open over the Home. */
export interface HomeOverlay {
  /** Closes it, the focus going to `focus` or back where it was; later calls do nothing. */
  close(focus?: OverlayFocus): void;
}

/** The client's Home: where the plugin's area goes, what it hides and how it opens an overlay. */
export interface HomePort {
  /** Puts the plugin's area on the Home, after the recents row; `failed` hears that the place could
   *  not draw it. */
  mount(content: () => unknown, failed: (detail: string) => void): HomeAreaHandle;
  /** Puts a block of the plugin's at the top of the Home, above the client's recents row, in any
   *  arrangement of the rows under it, with room for its whole height so no row under it is cut,
   *  and its focus stops on the D-pad's way from the Home's top to the rows; `failed` hears that
   *  the place could not draw it. */
  mountTop?(content: () => unknown, failed: (detail: string) => void): HomeAreaHandle;
  /** Puts a layer of the plugin's over the client's focus ring, over the whole page the Home is on
   *  and taking no input, for as long as the Home is on screen; none where the place has no such
   *  layer. `failed` hears that the place could not draw it. */
  aboveFocus?(content: () => unknown, failed: (detail: string) => void): HomeAreaHandle | undefined;
  /** Something of the client's lies over the Home now, as a menu, a dialog or a side menu, and its
   *  changes. */
  readonly covered?: {
    current(): boolean;
    subscribe(listener: () => void): () => void;
  };
  /** Hides one of the client's blocks while the area is on the Home; the answer shows it again. */
  hideNative?(block: HomeBlock): () => void;
  /** Hears the client build its Home again, as when it comes back to it. */
  subscribeRebuilt?(listener: () => void): () => void;
  /** Opens the one overlay, holding the focus while open, in place of an earlier one: over the
   *  whole Home, or, for one that any input closes, over whichever page of the gamepad interface is
   *  in front while no game runs; none where it cannot. */
  overlay?(options: HomeOverlayOptions): HomeOverlay | undefined;
  /** The apps the client's own recents row shows now, in its order. */
  recentsRow?(): readonly number[];
  /** How the client draws its own cards now, and its changes. */
  readonly cardAppearance?: {
    current(): CardAppearance | undefined;
    subscribe(listener: () => void): () => void;
  };
}

/** One entry of an app's menu: an action, or a submenu of entries. */
export interface AppMenuEntry {
  /** Stable id of the entry. */
  readonly id: string;
  /** The text shown, in the user's language. */
  readonly label: string;
  /** Shown but not selectable. */
  readonly disabled?: boolean;
  /** Runs when the user picks the entry. */
  readonly onSelect?: () => void;
  /** The entries of a submenu, when this one opens one. */
  readonly children?: readonly AppMenuEntry[];
  /** The focus starts on this entry when its submenu opens; on the first when none says so. */
  readonly initial?: boolean;
}

/** The menu asked for: an app's, and the card it opened from when it did. */
export interface AppMenuContext {
  /** The app the menu is for. */
  readonly appId: number;
  /** The plugin's card the menu opened from: its shelf and the card's index there. */
  readonly card?: { readonly shelfId: string; readonly index: number };
}

/** The place's app menu, which the plugin adds entries to and opens for its own cards. */
export interface AppMenuPort {
  /** Gives the place the plugin's entries for each app's menu; the answer takes them back. */
  entries?(provider: (context: AppMenuContext) => readonly AppMenuEntry[]): () => void;
  /** Opens the place's app menu for one of the plugin's own cards. An answer of `false` says it
   *  opened nothing, and the core opens its own; any other answer, none included, that it did. */
  openForCard?(appId: number, shelfId: string, index?: number): unknown;
}

/**
 * Why the recents row's slot was not given: the place cannot, the plugin did not declare it, or
 * another holds it.
 */
export type RecentsDenial = "unavailable" | "not-declared" | "taken";

/** Who holds the recents row's slot. */
export type RecentsHolder = "self" | "other" | "none";

/**
 * What the plugin shows in the client's recents row: its apps, heading and whether the first tile
 * is large.
 */
export interface RecentsContent {
  /** The apps to show, in order. */
  readonly appIds: readonly number[];
  /** Empty keeps the client's heading. */
  readonly title: string;
  /** Draws the first tile larger, as the client does. */
  readonly largeFirstTile: boolean;
}

/** The source of what the recents row shows. */
export interface RecentsProvider {
  /** The content now, from memory, or none for the client's own row. */
  content(): RecentsContent | undefined;
  /** Told that one of the apps' tiles took the focus. */
  onTileFocus(appId: number): void;
}

/** How the live recents provision is doing. */
export type RecentsStatus =
  | { readonly kind: "applied" }
  | { readonly kind: "failed"; readonly detail: string }
  | { readonly kind: "unavailable" }
  | { readonly kind: "taken" };

/** The client's recents row: claiming its slot, filling it and rendering it again. */
export interface RecentsPort {
  /** Claims the row's slot: true while held, or why it is not. */
  claim(): true | RecentsDenial;
  /** Who holds the slot, its changes, and giving it up. */
  readonly holder: {
    current(): RecentsHolder;
    subscribe(listener: () => void): () => void;
    release(): void;
  };
  /** Starts a provision, ending an earlier one; the answer ends it, or says why it was refused. */
  provide(provider: RecentsProvider): (() => void) | "taken" | "unavailable";
  /** Hears the live provision's statuses. */
  statuses(listener: (status: RecentsStatus) => void): () => void;
  /** Asks for one render of the row; false when none can happen now. */
  requestRender(): boolean;
}

/** Where the focus goes on the Home, for the plugin's rows and cards. */
export interface NavigationPort {
  /** Moves the focus to a Home row, or to an app's card inside it. */
  focusRow(rowId: string): void;
  /** Moves the focus to an app's card inside a Home row. An answer of `false` says the card did not
   *  take it, and the core may ask again; any other answer, none included, that there is no more
   *  to ask. */
  focusApp(rowId: string, appId: number): unknown;
  /** Puts the focus back where it was before a navigation or a reload. */
  restore(): void;
  /** Closes the client's open menus. */
  closeMenus(): void;
  /** Moves the focus to the client's own recents row, at an app's tile when given. */
  focusRecents?(appId?: number): void;
  /** Whether the Quick Access menu or another of the client's side menus is open now. */
  menusOpen?(): boolean;
}

/** An image's bytes as the place holds them. */
interface ArtImage {
  readonly size: number;
  /** The media type, such as `image/jpeg`. */
  readonly type: string;
}

/** A response, read for whether it succeeded, its headers and its body. */
interface ArtResponse {
  readonly ok: boolean;
  readonly headers: { get(name: string): string | null };
  blob(): Promise<ArtImage>;
}

/** One box of responses on disk, by address. */
interface ArtBox {
  match(address: string): Promise<ArtResponse | undefined>;
  put(address: string, response: ArtResponse): Promise<void>;
  delete(address: string): Promise<boolean>;
  keys(): Promise<readonly { readonly url: string }[]>;
}

/**
 * What a place gives the art cache the core opens: its download, its object addresses and its
 * responses, and where it has them its boxes on disk and a timer. A page's own `fetch`, `URL`,
 * `Response`, `caches` and `setTimeout` do each part.
 */
export interface ArtPlatform {
  /** Downloads an image, without credentials. */
  readonly fetch: (address: string, init: { readonly credentials: "omit" }) => Promise<ArtResponse>;
  /** Gives an address to an image held in memory, and frees it. */
  readonly urls: {
    createObjectURL(image: ArtImage): string;
    revokeObjectURL(address: string): void;
  };
  /** Makes a response that carries an image and headers, to keep in a box. */
  readonly respond: (image: ArtImage, headers: Readonly<Record<string, string>>) => ArtResponse;
  /** The named boxes on disk; without them the art is held in memory only. */
  readonly boxes?: {
    open(name: string): Promise<ArtBox>;
    delete(name: string): Promise<boolean>;
  };
  /** Calls a function after a delay; without it an address is freed as soon as its image goes. */
  readonly later?: (call: () => void, milliseconds: number) => void;
}

/** What a call of an art cache answers: its value, or that it failed. */
type ArtAnswer<T = undefined> = { readonly ok: true; readonly value: T } | { readonly ok: false };

/** An open cache of the store's art: images held in memory and kept on the device. */
export interface ArtCache {
  /** The address that draws an image held in memory, at once; none while it is not held. */
  peek(address: string): string | undefined;
  /** The address to draw an image by: its copy's once the cache holds one, else the address
   *  itself. Never rejects. */
  ask(address: string): Promise<string>;
  /** Keeps an image in the background. */
  keep(address: string): void;
  /** Holds the newest kept images in memory, up to `count`; answers how many. */
  warm(count?: number): Promise<number>;
  /** Removes the kept images that are too old or past the cache's limits; answers how many. */
  expire(): Promise<ArtAnswer<number>>;
  /** Lets go of every image, in memory and on the device. */
  clear(): Promise<ArtAnswer>;
  /** How many images the cache holds in memory and keeps on the device, and their bytes. */
  measure(): Promise<
    ArtAnswer<{
      readonly held: number;
      readonly heldBytes: number;
      readonly kept: number;
      readonly keptBytes: number;
    }>
  >;
  /** Lets go of the memory and stops: every later call gives the address back. */
  end(): void;
}

/**
 * The store's art kept on the device, in one of two forms: the origins its images come from, such
 * as `https://images.example.com`, with the place's platform or none where the place holds nothing,
 * for the core to open the cache itself; or a cache the place already opened.
 */
export type ArtCachePort =
  | { readonly origins: readonly string[]; readonly platform: ArtPlatform | undefined }
  | { readonly cache: ArtCache };
