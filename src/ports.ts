// What an edition passes the core for the place it runs in.

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export type BackendFailure = "not-ready" | "timed-out" | "failed";

export class BackendError extends Error {
  constructor(
    readonly reason: BackendFailure,
    message: string = reason,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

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

export class NetworkError extends Error {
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
  readonly address: string;
  readonly timeoutMs?: number;
}

/** The answer, whatever its status; a redirect is an answer too, never followed. */
export interface NetworkResponse {
  readonly status: number;
  /** `Content-Type` when the answer has one, the only header the core reads. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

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

export type CopyStanding = "active" | "standing-by" | "releasing";

/** Why a copy stands by: another acts, another is releasing, or that one never confirmed. */
export type StandByReason = "another-acts" | "teardown-pending" | "teardown-unconfirmed";

/** What one running copy of the plugin says of itself. */
export interface CopyState {
  readonly edition: string;
  readonly version: string;
  /** Whether the copy acts, rather than standing by. */
  readonly acts: boolean;
  /** `core` when left out. */
  readonly line?: CopyLine;
  readonly state?: CopyStanding;
  /** When it began to act, in milliseconds since the epoch. */
  readonly since?: number;
  readonly reason?: StandByReason;
}

export interface CoexistencePort {
  /** Publishes this copy's state, in place of the one before; the answer withdraws it. */
  publish(state: CopyState): () => void;
  /** The states the other running copies publish, never this copy's own. */
  others(): readonly CopyState[];
  subscribe(listener: () => void): () => void;
}

/** Key-value storage private to the plugin, holding JSON values. */
export interface StoragePort {
  /** The value under `key`, or undefined when there is none. */
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface DeviceReadings {
  /** The device family, such as a handheld's model line. */
  readonly family?: string;
  /** What the device is: `deck`, `machine`, `frame`, `desktop`, `handheld-arm` or `unknown`. */
  readonly kind?: string;
  /** From 0 to 100: the place's fraction times 100, only when there is a battery. */
  readonly batteryLevel?: number;
  /** Charging or full. */
  readonly charging?: boolean;
  readonly discharging?: boolean;
  readonly externalDisplay?: boolean;
  /** The size of the screen the plugin draws on, in pixels. */
  readonly screenWidth?: number;
  readonly screenHeight?: number;
  /** A controller other than the device's own is connected. */
  readonly externalController?: boolean;
  /** `gamepad` or `pointer`, from the last input. */
  readonly inputMode?: string;
  /** The ids of the library folders mounted now, and their categories (`internal`, `external`,
   *  `network`), when the place can list them. */
  readonly mountedLibraries?: readonly string[];
  readonly mountedLibraryCategories?: readonly string[];
  readonly gameRunning?: boolean;
  /** True once the place has read the performance counters. */
  readonly performanceRead?: boolean;
  readonly cpuPercent?: number;
  readonly memoryAvailablePercent?: number;
  /** Measured while asked for, over the last frames drawn. */
  readonly framesPerSecond?: number;
  /** The addresses of the connected Bluetooth devices, when the place can tell. */
  readonly bluetoothConnected?: readonly string[];
  /** The paired Bluetooth devices, for the user to pick one. */
  readonly bluetoothPaired?: readonly { readonly address: string; readonly name: string }[];
  readonly headphones?: boolean;
  /** Whether the device reaches a network now. */
  readonly networkUp?: boolean;
}

/** The operating system the client runs on. */
export type SystemName = "steamos" | "linux" | "windows" | "macos";

export interface EnvironmentPort {
  /** The place's name, for a text that says where the plugin runs. */
  readonly label?: string;
  readonly version?: string;
  readonly system?: SystemName;
  /** The user's language as a BCP 47 tag, and its changes. */
  readonly locale?: {
    current(): string | undefined;
    subscribe(listener: () => void): () => void;
  };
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
  readonly appId: number;
  readonly name: string;
  readonly sortAs?: string;
  /** `game`, `software`, `tool`, `demo`, `dlc`, `video`, `soundtrack`, `shortcut` and the rest. */
  readonly kind?: string;
  readonly installed?: boolean;
  /** Installed on another of the account's devices. */
  readonly installedElsewhere?: boolean;
  readonly favorite?: boolean;
  readonly hidden?: boolean;
  readonly updatePending?: boolean;
  readonly cloudSaves?: boolean;
  /** A shortcut the place streams from the cloud. */
  readonly streamed?: boolean;
  readonly availableHere?: boolean;
  readonly familyShared?: boolean;
  /** Owned by the account rather than borrowed or added. */
  readonly owned?: boolean;
  /** The client's display status number. */
  readonly displayStatus?: number;
  readonly deckCompatibility?: string;
  readonly steamosCompatibility?: string;
  readonly machineCompatibility?: string;
  readonly frameCompatibility?: string;
  readonly controllerSupport?: string;
  readonly libraryFolder?: string;
  /** The folder's kind: `internal`, `external` or `network`; a memory card is `external`. */
  readonly storage?: string;
  readonly playtimeMinutes?: number;
  readonly playtimeTwoWeeksMinutes?: number;
  readonly lastPlayed?: number;
  readonly purchased?: number;
  /** The last activity the client records for the app, such as an update or a purchase. */
  readonly recentActivity?: number;
  readonly added?: number;
  readonly released?: number;
  readonly sizeOnDiskBytes?: number;
  readonly metacritic?: number;
  readonly reviewPercent?: number;
  readonly achievementPercent?: number;
  readonly achievementsUnlocked?: number;
  readonly developers?: readonly string[];
  readonly publishers?: readonly string[];
  readonly genres?: readonly string[];
  readonly storeCategories?: readonly string[];
  readonly storeCategoryIds?: readonly string[];
  readonly storeTags?: readonly string[];
  /** `single`, `multi`, `coop`, `online`, `local`, `local_coop`, `local_versus`. */
  readonly playModes?: readonly string[];
  /** `none`, `supported` or `only`. */
  readonly vr?: string;
  readonly franchise?: string;
  /** The launcher a shortcut belongs to, and the tags its parser gave it. */
  readonly launcher?: string;
  readonly launcherTags?: readonly string[];
}

/** A collection or a library tab: its apps in its own order. */
export interface LibraryList {
  readonly id: string;
  readonly name: string;
  /** The path the place opens it at, for a tab. */
  readonly path?: string;
  /** A collection the client fills by its own rules. */
  readonly dynamic?: boolean;
  readonly appIds: readonly number[];
}

export interface FriendsActivity {
  /** Friends in each app now, by app id. */
  readonly playingNow: Readonly<Record<string, number>>;
  readonly playedRecently: readonly number[];
  /** The friends who own each app, by app id, as opaque account ids. */
  readonly owners?: Readonly<Record<string, readonly string[]>>;
}

/** For each kind of an app's art, the addresses to try in order. */
export interface AppArt {
  readonly portrait: readonly string[];
  /** The landscape header a featured card shows. */
  readonly header: readonly string[];
  readonly hero: readonly string[];
  readonly logo: readonly string[];
  readonly icon: readonly string[];
}

export interface AppDescriptions {
  readonly short?: string;
  readonly full?: string;
}

export interface FriendInApp {
  /** The avatar's address, when the place has one. */
  readonly avatar?: string;
}

export type QuickActionKind =
  | "play"
  | "resume"
  | "install"
  | "update"
  | "pause"
  | "stream"
  | "uninstall";

/** What one press does for an app in its state now. */
export interface QuickAction {
  readonly kind: QuickActionKind;
  run(): void;
}

/** One of the user's screenshots, by the address its image loads from. */
export interface Screenshot {
  readonly appId: number;
  readonly address: string;
}

/** A library folder, named as the user knows it. */
export interface LibraryFolder {
  readonly id: string;
  readonly name: string;
  readonly kind: "internal" | "external" | "network";
  readonly mounted: boolean;
}

export interface LibraryPort {
  /** False until the place has listed the library once. */
  readonly loaded: boolean;
  apps(): readonly LibraryApp[];
  collections(): readonly LibraryList[];
  tabs(): readonly LibraryList[];
  openApp?(appId: number): void;
  /** Opens the library at a shelf's source, under the shelf's title. */
  openSource?(source: unknown, title: string): void;
  friends?(): FriendsActivity;
  /** The friends in an app now, or now and recently. */
  friendsIn?(appId: number, recently: boolean): readonly FriendInApp[];
  /** Hears the official `game` fields the shelves on show read, sorted, each time they change; the
   *  place loads what they need and tells it through `subscribe`. */
  fieldsInUse?(fields: readonly string[]): void;
  art?(appId: number): Promise<AppArt>;
  descriptions?(appId: number): Promise<AppDescriptions>;
  quickAction?(appId: number): QuickAction | undefined;
  /** The library folders, listed again on each call. */
  folders?(): Promise<readonly LibraryFolder[]>;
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
  /** Hears the library load and change, friends' activity included; `apps` names the apps that
   *  changed, all when left out. */
  subscribe(listener: (change: { readonly apps?: readonly number[] }) => void): () => void;
}

export interface AccountPort {
  /** The signed-in account as an opaque id, or undefined when unknown. */
  current(): string | undefined;
  subscribe(listener: () => void): () => void;
}

/** The device records the earlier line kept in the renderer's storage, read by name; it never writes. */
export interface EarlierRecordsPort {
  /** The record's stored text, or undefined when there is none. */
  read(name: string): Promise<string | undefined>;
}

/** Text values under keys in the user's per-account storage that follows them across devices. */
export interface RoamingStoragePort {
  /** The value under `key`, or undefined when there is none. */
  read(key: string): Promise<string | undefined>;
  write(key: string, value: string): Promise<void>;
  /** The longest value, in characters, the place stores intact, when it knows. */
  readonly ceiling?: number;
}

export type AppEvent = {
  /** `idle` and `active` tell the user's activity as the place sees it. */
  readonly kind: "suspend" | "resume" | "start" | "stop" | "idle" | "active";
  readonly at: number;
  /** The app that started or stopped. */
  readonly appId?: number;
};

export interface AppEventsPort {
  subscribe(listener: (event: AppEvent) => void): () => void;
}

/** What the screens draw with. Nodes are the place's React elements. */
export interface UiPort {
  /** The client's components and helpers, in the shape the UI library's host port takes. */
  readonly components: object;
  readonly react: unknown;
  /** Where to draw, for a place that draws nothing of the plugin's itself. */
  readonly root?: unknown;
  readonly portal?: unknown;
}

export type PanelMarkState = "danger" | "warning" | "update";

export interface PanelMark {
  readonly state: PanelMarkState;
  /** The mark's meaning in words, for the tab's accessible name. */
  readonly label: string;
}

export interface QuickAccessPanel {
  readonly title: string;
  /** The plugin's icon as SVG markup, for a place that takes markup. */
  readonly iconMarkup: string;
  /** The icon as a node, with the mark drawn into it when the port has no mark member. */
  readonly icon: () => unknown;
  /** The title row, drawn above the body or apart from it as the place does. */
  readonly titleRow: () => unknown;
  readonly content: () => unknown;
}

export interface QuickAccessPort {
  /** Puts the plugin's panel in the Quick Access menu; the answer takes it out. */
  panel(panel: QuickAccessPanel): () => void;
  subscribeShown(listener: (shown: boolean) => void): () => void;
  /** Puts a mark on the panel's icon, or takes it off with undefined. */
  mark?(mark: PanelMark | undefined): void;
}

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
  | "delete";

export interface Toast {
  readonly title: string;
  readonly body: string;
  readonly durationMs?: number;
  readonly kind: ToastKind;
  /** The kind's icon as a node, for a place that draws one. */
  readonly icon?: unknown;
  /** Runs when the user presses the toast, for a place that lets them. */
  readonly onActivate?: () => void;
}

export interface NotificationsPort {
  toast(toast: Toast): void;
  readonly log: Logger;
}

export interface PagesPort {
  /** Registers a full page under the plugin's own path; the answer removes it. */
  register(path: string, page: () => unknown): () => void;
  open(path: string): void;
  back(): void;
}

/** The place's own pages for the plugin. */
export type HostPage = "plugin" | "logs" | "updates";

export interface HostPagePort {
  open(page: HostPage): void;
  /** Opens an address in the system's browser. */
  openAddress?(address: string): void;
  /** The pages this place opens; every one without the member. */
  readonly pages?: readonly HostPage[];
}

/** The client's idle timeouts, in seconds; one the client does not set is left out. */
export interface IdleTimeouts {
  readonly onPower?: number;
  readonly onBattery?: number;
}

export interface ClientSettingsPort {
  readIdle(): Promise<IdleTimeouts>;
  writeIdle(timeouts: IdleTimeouts): Promise<void>;
  /** Whether the client's own screensaver shows now. */
  screensaverShown?(): boolean;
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

export type QamTab = (typeof QAM_TABS)[number];

/** A place among a tab's rows: below what the tab keeps in place, after the control that sets the
 *  performance overlay's level, or after the last row. */
export type QamSectionAnchor = "top" | "after-overlay-level" | "end";

/** Each tab's anchors in on-screen order. */
export const QAM_SECTION_ANCHORS: Readonly<Record<QamTab, readonly QamSectionAnchor[]>> = {
  notifications: ["top", "end"],
  friends: ["top", "end"],
  "quick-settings": ["top", "end"],
  performance: ["top", "after-overlay-level", "end"],
  soundtrack: ["top", "end"],
  help: ["top", "end"],
};

/** Why an anchor is not offered on this device. */
export type QamAnchorReason =
  | "unsupported"
  | "not-found"
  | "conflict"
  | "turned-off"
  | "paused"
  | "failed"
  | "pending";

/** What one tab offers now: the anchors in on-screen order, and why each other one is not. */
export interface QamAnchors {
  readonly anchors: readonly QamSectionAnchor[];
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
  readonly id: string;
  readonly tab: QamTab;
  readonly anchor: QamSectionAnchor;
  readonly label: string;
  /** A node, or a function giving one, called only while the section shows. */
  readonly content: unknown;
  readonly ready?: boolean;
  onStatus?(status: QamSectionStatus): void;
}

export interface QamSectionHandle {
  /** Replaces the content; false once the section ended. */
  update(content: unknown): boolean;
  markReady(): void;
  /** Takes the section out; later calls do nothing. */
  remove(): void;
}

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
  readonly id: string;
  readonly title: string;
  readonly content: () => unknown;
}

/** What the plugin gives the column itself. */
export interface SidecarColumn {
  /** The label of the column's back control, in the user's language. */
  readonly backLabel?: string;
}

export interface SidecarPort {
  /** Puts the plugin's tabs in the column, in place of the ones it put before; the answer takes
   *  them out. */
  tabs(tabs: readonly SidecarTab[], column?: SidecarColumn): () => void;
  /** Opens the column on a tab, or the first, right after the user's press in the panel. */
  open?(tab?: string): void;
  close?(): void;
  /** Hears the column open and close. */
  subscribeOpen(listener: (open: boolean) => void): () => void;
}

export interface FilePickerPort {
  /** A file the user picks, from `start` and among `extensions` when given; undefined when they
   *  cancel. */
  pickFile(options?: {
    readonly start?: string;
    readonly extensions?: readonly string[];
  }): Promise<string | undefined>;
  pickFolder(options?: { readonly start?: string }): Promise<string | undefined>;
}

export interface KeyModifiers {
  readonly ctrl: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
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
  hide(): void;
  /** Takes the keys it sends, by their names, until the answer gives them back. */
  take?(listener: (key: string) => void): () => void;
}

export interface InputPort {
  /** Hears every press and release while no game runs. */
  subscribe(listener: (event: InputEvent) => void): () => void;
  readonly keyboard?: OnScreenKeyboard;
}

/** The client's own Home cards, measured in pixels. */
export interface CardMeasures {
  readonly width: number;
  readonly height: number;
  /** The art's height, when the card draws text under it. */
  readonly artHeight?: number;
  readonly gap: number;
  readonly featuredWidth?: number;
  readonly featuredHeight?: number;
  readonly featuredArtHeight?: number;
}

/** The class names the client's themes reach its rows and cards by. */
export interface CardClasses {
  readonly row?: string;
  readonly title?: string;
  readonly card?: string;
  readonly art?: string;
  readonly image?: string;
}

/** How the client draws its own Home cards, for the plugin's cards to look the same. */
export interface CardAppearance {
  readonly measures?: CardMeasures;
  /** A CSS length. */
  readonly radius?: string;
  readonly classes?: CardClasses;
  /**
   * The client's own compatibility mark, drawn in place of the plugin's: a component given the
   * verdict as `category` (1 unsupported, 2 playable, 3 verified) and a `className`.
   */
  readonly compatibilityMark?: unknown;
}

export interface HomeAreaHandle {
  /** Shows the area; nothing of it is drawn before. */
  ready(): void;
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

export interface HomeOverlayOptions {
  readonly content: () => unknown;
  /** Any input closes it and goes no further. */
  readonly dismissOnInput?: boolean;
  /** It takes no focus, and every input goes on to the Home under it while the plugin closes it; a
   *  place that cannot let input through closes it on any input. */
  readonly passInput?: boolean;
  readonly closed?: (reason: OverlayClosed) => void;
}

export interface HomeOverlay {
  /** Closes it, the focus going to `focus` or back where it was; later calls do nothing. */
  close(focus?: OverlayFocus): void;
}

export interface HomePort {
  /** Puts the plugin's area on the Home, after the recents row; `failed` hears that the place could
   *  not draw it. */
  mount(content: () => unknown, failed: (detail: string) => void): HomeAreaHandle;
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
  readonly cardAppearance?: {
    current(): CardAppearance | undefined;
    subscribe(listener: () => void): () => void;
  };
}

/** One entry of an app's menu: an action, or a submenu of entries. */
export interface AppMenuEntry {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onSelect?: () => void;
  readonly children?: readonly AppMenuEntry[];
}

/** The menu asked for: an app's, and the card it opened from when it did. */
export interface AppMenuContext {
  readonly appId: number;
  readonly card?: { readonly shelfId: string; readonly index: number };
}

export interface AppMenuPort {
  /** Gives the place the plugin's entries for each app's menu; the answer takes them back. */
  entries?(provider: (context: AppMenuContext) => readonly AppMenuEntry[]): () => void;
  /** Opens the place's app menu for one of the plugin's own cards. An answer of `false` says it
   *  opened nothing, and the core opens its own; any other answer, none included, that it did. */
  openForCard?(appId: number, shelfId: string, index?: number): unknown;
}

export type RecentsDenial = "unavailable" | "not-declared" | "taken";

/** Who holds the recents row's slot. */
export type RecentsHolder = "self" | "other" | "none";

export interface RecentsContent {
  readonly appIds: readonly number[];
  /** Empty keeps the client's heading. */
  readonly title: string;
  readonly largeFirstTile: boolean;
}

export interface RecentsProvider {
  /** The content now, from memory, or none for the client's own row. */
  content(): RecentsContent | undefined;
  onTileFocus(appId: number): void;
}

export type RecentsStatus =
  | { readonly kind: "applied" }
  | { readonly kind: "failed"; readonly detail: string }
  | { readonly kind: "unavailable" }
  | { readonly kind: "taken" };

export interface RecentsPort {
  /** Claims the row's slot: true while held, or why it is not. */
  claim(): true | RecentsDenial;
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

export interface NavigationPort {
  /** Moves the focus to a Home row, or to an app's card inside it. */
  focusRow(rowId: string): void;
  focusApp(rowId: string, appId: number): void;
  /** Puts the focus back where it was before a navigation or a reload. */
  restore(): void;
  closeMenus(): void;
  /** Moves the focus to the client's own recents row, at an app's tile when given. */
  focusRecents?(appId?: number): void;
  /** Whether the Quick Access menu or another of the client's side menus is open now. */
  menusOpen?(): boolean;
}
