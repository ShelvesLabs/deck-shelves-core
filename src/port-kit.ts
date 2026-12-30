// The checks every binding passes before a release: the required ports are there, each member
// present has its shape, reads answer, subscriptions deliver and stop, Earlier records cannot
// write, Account keeps its id across two starts, Network refuses a host off its list, Coexistence
// never lists this copy among the others and lists a copy of the earlier line acting and active,
// the screens' ports give back what they take, Tab sections answers every tab whole and ends a
// removed section once, the Art cache gives origins alone or a whole cache, Steam collections
// reports what it offers, the languages of an app are tags read at once, the client's language is a
// tag, Appearance answers a yes, a no or nothing, and the stated ports version has the core's
// major. Nothing here opens a page, a menu, the store or a game, or changes a collection.
import { incomplete, PORTS, type PortBindings, type PortName, PORTS_VERSION } from "./port-set";
import {
  QAM_SECTION_ANCHORS,
  QAM_TABS,
  type QamAnchors,
  type QamSectionAnchor,
  type QamTab,
  type TabSectionsPort,
} from "./ports";
import type {
  AccountPort,
  AppMenuPort,
  ArtCachePort,
  CoexistencePort,
  CopyState,
  EarlierRecordsPort,
  EnvironmentPort,
  HostPagePort,
  LibraryFolder,
  LibraryPort,
  NetworkError,
  NetworkPort,
  NotificationsPort,
  OnScreenKeyboard,
  PagesPort,
  PlaceAnswer,
  QuickAccessPanel,
  QuickAccessPort,
  RecentsPort,
  RoamingStoragePort,
  Screenshot,
  SidecarPort,
  SteamCollectionsPort,
  StoragePort,
  UiPort,
} from "./ports";
import type { CoreBindings } from "./start";

export interface KitResult {
  readonly check: string;
  readonly ok: boolean;
  readonly detail?: string;
}

export interface KitOptions {
  /** The ports version the edition says it binds. */
  readonly statedVersion: string;
  /** Builds the bindings again, as a second start would, for the checks across starts. */
  readonly again?: () => PortBindings | Promise<PortBindings>;
}

/** True when it holds, else what went wrong. */
type Outcome = boolean | string;
type Run = () => Outcome | Promise<Outcome>;
/** A check's name and run, or none when the bindings lack what it checks. */
type Check = (ports: CoreBindings, options: KitOptions) => readonly [string, Run] | undefined;

const major = (version: string) => Number.parseInt(version, 10);
// SHA-256 of "abc".
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
// A host that never resolves, off the Network port's list.
const OFF_LIST = "https://port-kit.invalid/";
const KIT_COPY: CopyState = { edition: "port-kit-check", version: "0.0.0", acts: false };
const ART_KINDS = ["portrait", "header", "hero", "logo", "icon"];
const QUICK_KINDS = ["play", "resume", "install", "update", "pause", "stream", "uninstall"];
const FOLDER_KINDS = ["internal", "external", "network"];
const NETWORK_FAILURES = ["offline", "timed-out", "refused", "failed"];
const COPY_LINES = [undefined, "core", "earlier"];
const COPY_STATES = [undefined, "active", "standing-by", "releasing"];
const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
const HOST_PAGES = ["plugin", "logs", "updates"];
// A scheme and a host, with nothing after.
const ORIGIN = /^https?:\/\/[^/?#\s]+$/;
const PLATFORM_NEEDS = ["fetch", "urls", "respond"];
const KIT_PANEL: QuickAccessPanel = {
  title: "port-kit-check",
  iconMarkup: "<svg></svg>",
  icon: () => null,
  titleRow: () => null,
  content: () => null,
};

// Data members are not functions; every other member present must be one.
const DATA_MEMBERS = new Set([
  "activationId",
  "safeMode",
  "newSession",
  "holder",
  "loaded",
  "ceiling",
  "label",
  "version",
  "system",
  "locale",
  "clientLanguage",
  "languages",
  "clock",
  "timers",
  "device",
  "cardAppearance",
  "keyboard",
  "components",
  "react",
  "root",
  "portal",
  "log",
  "pages",
  "origins",
  "platform",
  "cache",
  "theme",
  "reducedMotion",
]);

const isId = (value: unknown) => Number.isInteger(value);
const listOf = (value: unknown, each: (item: unknown) => boolean) =>
  Array.isArray(value) && value.every(each);
const reasonOf = (error: unknown) => String((error as Partial<NetworkError> | undefined)?.reason);

function when<T>(
  target: T | undefined,
  name: string,
  run: (target: T) => Outcome | Promise<Outcome>,
): readonly [string, Run] | undefined {
  return target === undefined ? undefined : [name, () => run(target)];
}

async function attempt(check: string, run: Run): Promise<KitResult> {
  try {
    const outcome = await run();
    return outcome === true ? { check, ok: true } : { check, ok: false, detail: String(outcome) };
  } catch (error) {
    return { check, ok: false, detail: String(error) };
  }
}

const misshapen = (member: string, value: unknown) =>
  value !== undefined && !DATA_MEMBERS.has(member) && typeof value !== "function";

function wrongShapes(bindings: PortBindings): Outcome {
  const wrong = Object.entries(PORTS).flatMap(([name, rule]) => {
    const port = bindings[name as PortName] as Record<string, unknown> | undefined;
    const members = rule.members as readonly string[];
    return members.filter((m) => misshapen(m, port?.[m])).map((m) => `${name}.${m}`);
  });
  return wrong.length === 0 || wrong.join(", ");
}

function filled(bindings: PortBindings): Outcome {
  const missing = incomplete(bindings);
  return missing.length === 0 || missing.join(", ");
}

async function keepsValue(storage: StoragePort): Promise<Outcome> {
  const key = "port-kit-check";
  await storage.write(key, { a: 1 });
  const back = await storage.read(key);
  await storage.remove(key);
  const gone = await storage.read(key);
  return (
    (JSON.stringify(back) === '{"a":1}' && gone === undefined) ||
    "the value did not come back, or stayed"
  );
}

// The check's own key is taken back where the place can, so the account keeps nothing of it.
async function keepsText(roaming: RoamingStoragePort): Promise<Outcome> {
  await roaming.write("port-kit-check", "text");
  const kept = (await roaming.read("port-kit-check")) === "text";
  await roaming.remove?.("port-kit-check");
  if (!kept) return "the text did not come back";
  return !roaming.remove || readsNothing(roaming, "port-kit-check");
}

// A key the place holds nothing under is told apart from one it could not read.
async function readsNothing(roaming: RoamingStoragePort, key: string): Promise<Outcome> {
  const read = await roaming.read(key).then(
    (text) => (text === undefined ? "nothing" : "a text"),
    () => "a failure",
  );
  return read === "nothing" || `a key without a value reads as ${read}`;
}

function writesNothing(earlier: EarlierRecordsPort): Outcome {
  const writers = Object.keys(earlier).filter((member) => member !== "read");
  return writers.length === 0 || `members besides read: ${writers.join(", ")}`;
}

async function keepsId(account: AccountPort, again: KitOptions["again"]): Promise<Outcome> {
  const first = account.current();
  const next = again ? ((await again()).account as AccountPort | undefined) : account;
  return first === next?.current() || "the id changed";
}

function stops(subscribe: (listener: () => void) => unknown): Outcome {
  const stop = subscribe(() => {});
  if (typeof stop !== "function") return "the subscription answers no stop";
  stop();
  return true;
}

const SUBSCRIPTIONS = [
  ["account", "subscribe"],
  ["library", "subscribe"],
  ["appEvents", "subscribe"],
  ["input", "subscribe"],
  ["sidecar", "subscribeOpen"],
  ["home", "subscribeRebuilt"],
  ["recents", "statuses"],
  ["coexistence", "subscribe"],
  ["quickAccess", "subscribeShown"],
  ["tabSections", "onChange"],
] as const;

function subscription([name, member]: (typeof SUBSCRIPTIONS)[number]): Check {
  return (ports) => {
    const port = ports[name] as Record<string, unknown> | undefined;
    const subscribe = port?.[member];
    if (typeof subscribe !== "function") return undefined;
    return [`${name} subscription stops`, () => stops((l) => Reflect.apply(subscribe, port, [l]))];
  };
}

function answersOrNot(answer: PlaceAnswer): Outcome {
  const now: unknown = answer.current();
  if (now !== undefined && typeof now !== "boolean")
    return `neither a yes nor a no: ${String(now)}`;
  return stops((l) => answer.subscribe(l));
}

function holderWorks(holder: RecentsPort["holder"]): Outcome {
  const now: unknown = holder.current();
  if (now !== "self" && now !== "other" && now !== "none") return `holder is ${String(now)}`;
  const stopped = stops((l) => holder.subscribe(l));
  if (stopped !== true) return stopped;
  return typeof holder.release === "function" || "no release";
}

function takenBack(menu: AppMenuPort): Outcome {
  const back = menu.entries?.(() => []);
  if (typeof back !== "function") return "giving the entries answers no way back";
  back();
  return true;
}

async function artLists(library: LibraryPort): Promise<Outcome> {
  const first = library.apps()[0];
  if (!first) return true;
  const art = ((await library.art?.(first.appId)) ?? {}) as Record<string, unknown>;
  const wrong = ART_KINDS.filter((kind) => !Array.isArray(art[kind]));
  return wrong.length === 0 || `not lists: ${wrong.join(", ")}`;
}

function folderShaped(item: unknown): boolean {
  const f = item as Partial<LibraryFolder> | undefined;
  return (
    typeof f?.id === "string" &&
    typeof f.name === "string" &&
    FOLDER_KINDS.includes(f.kind as string) &&
    typeof f.mounted === "boolean"
  );
}

async function foldersNamed(library: LibraryPort): Promise<Outcome> {
  const folders: unknown = await library.folders?.();
  if (!Array.isArray(folders)) return "the folders are not a list";
  const wrong = folders.filter((folder) => !folderShaped(folder));
  return wrong.length === 0 || `${wrong.length} folders without id, name, kind or mount`;
}

function namesAreTexts(library: LibraryPort): Outcome {
  const names: unknown = library.featureNames?.();
  if (!names || typeof names !== "object") return "not a record";
  return Object.values(names).every((n) => typeof n === "string") || "a name that is not text";
}

const appIds = (ids: unknown): Outcome => listOf(ids, isId) || "not a list of ids";

async function recentIds(library: LibraryPort): Promise<Outcome> {
  return appIds(await library.recent?.());
}

function shotShaped(item: unknown): boolean {
  const shot = item as Partial<Screenshot> | undefined;
  return isId(shot?.appId) && typeof shot?.address === "string";
}

async function screenshotsShaped(library: LibraryPort): Promise<Outcome> {
  const shots: unknown = await library.screenshots?.();
  if (!Array.isArray(shots)) return "not a list";
  return (shots.every(shotShaped) && shots.length <= 30) || "a screenshot out of shape, or over 30";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const countsById = (value: unknown) =>
  isRecord(value) && Object.values(value).every((n) => typeof n === "number");

const isTime = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0;
const timesById = (value: unknown) =>
  value === undefined ||
  (isRecord(value) &&
    Object.keys(value).every((id) => isId(Number(id))) &&
    Object.values(value).every(isTime));

function friendsShaped(library: LibraryPort): Outcome {
  const friends: unknown = library.friends?.();
  if (!isRecord(friends)) return "not a record";
  if (!countsById(friends.playingNow)) return "playing now is not counts by app id";
  if (!timesById(friends.lastPlayed)) return "last played is not times by app id";
  return appIds(friends.playedRecently) === true || "played recently is not a list of ids";
}

function friendsInListed(library: LibraryPort): Outcome {
  const first = library.apps()[0];
  if (!first) return true;
  const friends: unknown = library.friendsIn?.(first.appId, true);
  return listOf(friends, isRecord) || "not a list of friends";
}

// The run is never called: it would launch, install or remove a game.
function quickActionShaped(library: LibraryPort): Outcome {
  const first = library.apps()[0];
  const action: unknown = first && library.quickAction?.(first.appId);
  if (action === undefined) return true;
  if (!isRecord(action) || !QUICK_KINDS.includes(action.kind as string)) return "an unknown kind";
  return typeof action.run === "function" || "no run";
}

const hiddenAnswered = (library: LibraryPort): Outcome =>
  typeof library.tellsHidden?.() === "boolean" || "not a yes or a no";

const textOrNone = (value: unknown) => value === undefined || typeof value === "string";

async function descriptionsAreTexts(library: LibraryPort): Promise<Outcome> {
  const first = library.apps()[0];
  if (!first) return true;
  const found: unknown = await library.descriptions?.(first.appId);
  if (!isRecord(found)) return "not a record";
  return (textOrNone(found.short) && textOrNone(found.full)) || "a description that is not text";
}

function takesFieldsInUse(library: LibraryPort): Outcome {
  library.fieldsInUse?.([]);
  return true;
}

// A two or three letter language, then its subtags.
const TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const isTag = (value: unknown) => typeof value === "string" && TAG.test(value);

// Absent, or tags with one at least. A promise is a reading that went elsewhere for its answer.
function summaryRead(value: unknown): boolean {
  if (value instanceof Promise) value.catch(() => {});
  return value === undefined || (listOf(value, isTag) && (value as unknown[]).length > 0);
}

function languagesRead(library: LibraryPort): Outcome {
  const wrong = library.apps().filter((app) => !summaryRead(library.languages?.of(app.appId)));
  return wrong.length === 0 || `${wrong.length} apps with an empty list, or no list of tags`;
}

// No app is named and the signal has ended, so the store is asked nothing.
async function listsEnd(library: LibraryPort): Promise<Outcome> {
  const ended = new AbortController();
  ended.abort();
  await library.languages?.lists([], { arrived: () => {}, signal: ended.signal });
  return true;
}

function clientLanguageRead(language: NonNullable<EnvironmentPort["clientLanguage"]>): Outcome {
  const now: unknown = language.current();
  if (now !== undefined && !isTag(now)) return `not a language tag: ${String(now)}`;
  return stops((l) => language.subscribe(l));
}

function deviceTakesFieldsInUse(device: NonNullable<EnvironmentPort["device"]>): Outcome {
  device.fieldsInUse?.([]);
  return true;
}

function tabsTakenBack(sidecar: SidecarPort): Outcome {
  const tab = { id: "port-kit-check", title: "port-kit-check", content: () => null };
  return givesBack(sidecar.tabs([tab], { backLabel: "port-kit-check" }), "putting the tabs");
}

// A binding written for earlier ports says nothing of these, and they count as not offered.
const LATER_ANCHORS: readonly QamSectionAnchor[] = ["before-overlay-level"];

// How many times the answer speaks of the anchor: as offered, and with a reason.
const saidOf = (answer: QamAnchors, anchor: QamSectionAnchor) =>
  Number(answer.anchors.includes(anchor)) + Number(answer.reasons[anchor] !== undefined);

const leftOut = (answer: QamAnchors, anchor: QamSectionAnchor) =>
  LATER_ANCHORS.includes(anchor) && saidOf(answer, anchor) === 0;

// Every anchor of the tab either offered or given a reason, and nothing else.
function answeredWhole(tab: QamTab, answer: QamAnchors): boolean {
  const own = QAM_SECTION_ANCHORS[tab];
  const once = own.every((a) => saidOf(answer, a) === 1 || leftOut(answer, a));
  return once && answer.anchors.every((a) => own.includes(a));
}

function tabsAnswered(sections: TabSectionsPort): Outcome {
  const wrong = QAM_TABS.filter((tab) => !answeredWhole(tab, sections.anchors(tab)));
  return wrong.length === 0 || `not answered whole: ${wrong.join(", ")}`;
}

const KIT_SECTION = { id: "port-kit-check", label: "port-kit-check", content: () => null };

function anchorWhere(sections: TabSectionsPort, offered: boolean) {
  for (const tab of QAM_TABS) {
    const answer = sections.anchors(tab);
    const anchor = QAM_SECTION_ANCHORS[tab].find(
      (a) => answer.anchors.includes(a) === offered && !leftOut(answer, a),
    );
    if (anchor) return { tab, anchor };
  }
  return undefined;
}

function refusesUnoffered(sections: TabSectionsPort): Outcome {
  const at = anchorWhere(sections, false);
  if (!at) return true;
  try {
    sections.add({ ...KIT_SECTION, ...at }).remove();
  } catch {
    return true;
  }
  return `added at ${at.tab} ${at.anchor}, which it does not offer`;
}

function removedOnce(sections: TabSectionsPort, at: { tab: QamTab; anchor: QamSectionAnchor }) {
  let statuses = 0;
  const handle = sections.add({ ...KIT_SECTION, ...at, onStatus: () => statuses++ });
  handle.remove();
  handle.remove();
  if (handle.update(null)) return "the removed section still takes content";
  return statuses === 0 || "a removed section was given a status";
}

function endsRemoved(sections: TabSectionsPort): Outcome {
  const at = anchorWhere(sections, true);
  return at ? removedOnce(sections, at) : true;
}

function showsAndHides(keyboard: Partial<Record<keyof OnScreenKeyboard, unknown>>): Outcome {
  const wrong: string[] = ["show", "hide"].filter(
    (m) => typeof keyboard[m as keyof OnScreenKeyboard] !== "function",
  );
  if (keyboard.take !== undefined && typeof keyboard.take !== "function") wrong.push("take");
  return wrong.length === 0 || `not functions: ${wrong.join(", ")}`;
}

async function refusesOffList(network: NetworkPort): Promise<Outcome> {
  try {
    await network.request({ address: OFF_LIST });
    return "a host off the list was asked";
  } catch (error) {
    return reasonOf(error) === "refused" || `not refused: ${String(error)}`;
  }
}

async function wishlistIds(network: NetworkPort): Promise<Outcome> {
  try {
    return appIds(await network.wishlist?.());
  } catch (error) {
    return NETWORK_FAILURES.includes(reasonOf(error)) || `not a network failure: ${String(error)}`;
  }
}

function stateShaped(item: unknown): boolean {
  const state = item as Partial<CopyState> | undefined;
  return (
    typeof state?.edition === "string" &&
    typeof state.version === "string" &&
    typeof state.acts === "boolean" &&
    COPY_LINES.includes(state.line) &&
    COPY_STATES.includes(state.state)
  );
}

// A copy of the earlier line cannot stand by, so it is listed acting and active.
const earlierActs = (state: CopyState) =>
  state.line !== "earlier" || (state.acts && (state.state ?? "active") === "active");

function othersOnly(coexistence: CoexistencePort): Outcome {
  const withdraw: unknown = coexistence.publish(KIT_COPY);
  const others: unknown = coexistence.others();
  if (typeof withdraw === "function") withdraw();
  if (!listOf(others, stateShaped)) return "the others are not a list of states";
  const states = others as CopyState[];
  if (states.some((s) => s.edition === KIT_COPY.edition)) return "this copy is among the others";
  if (!states.every(earlierActs)) return "a copy of the earlier line not acting and active";
  return typeof withdraw === "function" || "publishing answers no withdraw";
}

function drawsWith(ui: UiPort): Outcome {
  const react = ui.react as { createElement?: unknown } | null | undefined;
  if (typeof ui.components !== "object" || ui.components === null) return "no components";
  return typeof react?.createElement === "function" || "no React";
}

// What a call answers to take back what it put, called at once.
function givesBack(back: unknown, what: string): Outcome {
  if (typeof back !== "function") return `${what} answers no way back`;
  back();
  return true;
}

function panelTakenBack(quickAccess: QuickAccessPort): Outcome {
  const taken = givesBack(quickAccess.panel(KIT_PANEL), "putting the panel");
  quickAccess.mark?.(undefined);
  return taken;
}

const pageTakenBack = (pages: PagesPort): Outcome =>
  givesBack(
    pages.register("port-kit-check", () => null),
    "registering a page",
  );

function logsEachLevel(notifications: NotificationsPort): Outcome {
  const log: Partial<Record<(typeof LOG_LEVELS)[number], unknown>> | undefined = notifications.log;
  const missing = LOG_LEVELS.filter((level) => typeof log?.[level] !== "function");
  return missing.length === 0 || `no ${missing.join(", ")}`;
}

function ownPages(hostPage: HostPagePort): Outcome {
  const pages: unknown = hostPage.pages;
  return listOf(pages, (p) => HOST_PAGES.includes(p as string)) || "a page it cannot have";
}

const isOrigin = (value: unknown) => typeof value === "string" && ORIGIN.test(value);

function platformWhole(platform: unknown): Outcome {
  if (platform === undefined) return true;
  const given = isRecord(platform) ? platform : {};
  const missing = PLATFORM_NEEDS.filter((member) => given[member] === undefined);
  return missing.length === 0 || `the platform lacks ${missing.join(", ")}`;
}

// No member is called: an ask would download, and the end would stop the cache.
function cacheWhole(cache: unknown): Outcome {
  const given = isRecord(cache) ? cache : {};
  const missing = PORTS.images.members.filter((member) => typeof given[member] !== "function");
  return missing.length === 0 || `the cache lacks ${missing.join(", ")}`;
}

function artCacheFormed(port: ArtCachePort): Outcome {
  if ("cache" in port) return cacheWhole(port.cache);
  if (!listOf(port.origins, isOrigin)) return "an origin that is not a scheme and a host";
  return platformWhole(port.platform);
}

async function digestsAbc(environment: EnvironmentPort): Promise<Outcome> {
  return (await environment.digest?.("abc")) === ABC || "not SHA-256 in hex";
}

function clockReads(environment: EnvironmentPort): Outcome {
  const now: unknown = environment.clock.now();
  if (typeof now !== "number" || !Number.isFinite(now)) return "now is not a number";
  return zoneNamed(environment.clock.timeZoneName?.()) || "the time zone is no IANA name";
}

// Left out, or a name the platform's zone data knows.
function zoneNamed(name: unknown): boolean {
  if (name === undefined) return true;
  if (typeof name !== "string" || name === "") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const REPORT_FLAGS = ["store", "ready", "create", "rename", "add", "remove", "delete"] as const;
const OPTIONAL_FLAGS = ["confirmed", "confirmedDynamic", "createDynamic"] as const;

const flagOrAbsent = (value: unknown) => value === undefined || typeof value === "boolean";

// Only the report is read: every other member would write to the user's account.
function reportsOffer(collections: SteamCollectionsPort): Outcome {
  const report = collections.report();
  const wrong = [
    ...REPORT_FLAGS.filter((flag) => typeof report[flag] !== "boolean"),
    ...OPTIONAL_FLAGS.filter((flag) => !flagOrAbsent(report[flag])),
  ];
  return wrong.length === 0 || `not true or false: ${wrong.join(", ")}`;
}

const CHECKS: readonly Check[] = [
  (_, { statedVersion }) => [
    "ports version",
    () =>
      major(statedVersion) === major(PORTS_VERSION) ||
      `binds ${statedVersion}, the core has ${PORTS_VERSION}`,
  ],
  (ports) => ["required ports and members", () => filled(ports)],
  (ports) => ["member shapes", () => wrongShapes(ports)],
  (ports) => when(ports.storage, "storage keeps, reads and removes a value", keepsValue),
  (ports) => when(ports.ui, "ui gives its components and React", drawsWith),
  (ports) => when(ports.quickAccess, "quick access takes its panel back", panelTakenBack),
  (ports) => when(ports.pages, "pages take a registration back", pageTakenBack),
  (ports) => when(ports.notifications, "notifications log at each level", logsEachLevel),
  (ports) =>
    when(ports.hostPage?.pages && ports.hostPage, "host page lists only its own pages", ownPages),
  (ports) => when(ports.roamingStorage, "roaming storage keeps a text", keepsText),
  (ports) =>
    when(
      ports.roamingStorage?.remove && ports.roamingStorage,
      "roaming storage reads a missing key as nothing",
      (roaming) => readsNothing(roaming, "port-kit-missing"),
    ),
  (ports) => when(ports.earlierRecords, "earlier records cannot write", writesNothing),
  (ports) => when(ports.steamCollections, "steam collections report what they offer", reportsOffer),
  (ports, { again }) =>
    when(ports.account, "account keeps its id across two starts", (a) => keepsId(a, again)),
  ...SUBSCRIPTIONS.map(subscription),
  (ports) =>
    when(ports.backend?.on && ports.backend, "backend event subscription stops", (backend) =>
      stops((l) => backend.on?.("port-kit-check", l)),
    ),
  (ports) =>
    when(ports.home?.cardAppearance, "home card appearance subscription stops", (appearance) =>
      stops((l) => appearance.subscribe(l)),
    ),
  (ports) =>
    when(ports.recents?.holder, "recents holder reads and its subscription stops", holderWorks),
  (ports) =>
    when(ports.appMenu?.entries && ports.appMenu, "app menu entries are taken back", takenBack),
  (ports) =>
    when(ports.library?.art && ports.library, "library art lists each kind's addresses", artLists),
  (ports) =>
    when(ports.library?.folders && ports.library, "library folders are named", foldersNamed),
  (ports) =>
    when(
      ports.library?.featureNames && ports.library,
      "library feature names are texts",
      namesAreTexts,
    ),
  (ports) =>
    when(ports.library?.recent && ports.library, "library recent games are app ids", recentIds),
  (ports) =>
    when(
      ports.library?.screenshots && ports.library,
      "library screenshots have an app and an address",
      screenshotsShaped,
    ),
  (ports) =>
    when(ports.library?.friends && ports.library, "library friends count by app", friendsShaped),
  (ports) =>
    when(
      ports.library?.friendsIn && ports.library,
      "library friends in an app are a list",
      friendsInListed,
    ),
  (ports) =>
    when(
      ports.library?.quickAction && ports.library,
      "library quick action has a kind and a run",
      quickActionShaped,
    ),
  (ports) =>
    when(
      ports.library?.tellsHidden && ports.library,
      "library says whether it tells the hidden apps",
      hiddenAnswered,
    ),
  (ports) =>
    when(
      ports.library?.descriptions && ports.library,
      "library descriptions are texts",
      descriptionsAreTexts,
    ),
  (ports) =>
    when(
      ports.library?.fieldsInUse && ports.library,
      "library takes the fields in use",
      takesFieldsInUse,
    ),
  (ports) =>
    when(
      ports.library?.languages && ports.library,
      "library languages of an app are tags, never an empty list",
      languagesRead,
    ),
  (ports) =>
    when(
      ports.library?.languages && ports.library,
      "library language lists settle once ended",
      listsEnd,
    ),
  (ports) =>
    when(
      ports.environment?.clientLanguage,
      "environment client language is a tag and its subscription stops",
      clientLanguageRead,
    ),
  (ports) =>
    when(
      ports.environment?.device?.fieldsInUse && ports.environment.device,
      "environment device takes the fields in use",
      deviceTakesFieldsInUse,
    ),
  (ports) =>
    when(ports.appearance?.theme, "appearance theme is a yes, a no or unknown", answersOrNot),
  (ports) =>
    when(
      ports.appearance?.reducedMotion,
      "appearance reduced motion is a yes, a no or unknown",
      answersOrNot,
    ),
  (ports) => when(ports.sidecar, "sidecar takes its tabs back", tabsTakenBack),
  (ports) =>
    when(
      ports.tabSections,
      "tab sections answer every tab with a reason for each other anchor",
      tabsAnswered,
    ),
  (ports) =>
    when(ports.tabSections, "tab sections refuse an anchor they do not offer", refusesUnoffered),
  (ports) => when(ports.tabSections, "tab sections end a removed section once", endsRemoved),
  (ports) =>
    when(ports.home?.recentsRow && ports.home, "home recents row lists app ids", (home) =>
      appIds(home.recentsRow?.()),
    ),
  (ports) => when(ports.input?.keyboard, "input keyboard shows and hides", showsAndHides),
  (ports) => when(ports.network, "network refuses a host off its list", refusesOffList),
  (ports) =>
    when(ports.network?.wishlist && ports.network, "network wishlist gives app ids", wishlistIds),
  (ports) =>
    when(ports.coexistence, "coexistence never lists this copy among the others", othersOnly),
  (ports) => when(ports.artCache, "art cache gives origins alone or a whole cache", artCacheFormed),
  (ports) => when(ports.environment?.digest && ports.environment, "environment digest", digestsAbc),
  (ports) => when(ports.environment?.clock && ports.environment, "environment clock", clockReads),
];

/**
 * Runs the checks of the ports an edition filled, each only when its port is bound, and gives one
 * result per check. The edition's tests call it over their bindings.
 *
 * @example
 * ```ts
 * import { kitPassed, PORTS_VERSION, runPortKit } from "@deck-shelves/core/integrations";
 *
 * const results = await runPortKit(bindings, { statedVersion: PORTS_VERSION });
 * if (!kitPassed(results)) throw new Error("a port breaks its contract");
 * ```
 */
export async function runPortKit(
  bindings: PortBindings,
  options: KitOptions,
): Promise<KitResult[]> {
  const ports = bindings as CoreBindings;
  const results: KitResult[] = [];
  for (const check of CHECKS) {
    const found = check(ports, options);
    if (found) results.push(await attempt(...found));
  }
  return results;
}

/** Whether every check passed. */
export const kitPassed = (results: readonly KitResult[]) => results.every((r) => r.ok);
