// What the Diagnostics section reads of the system through the backend, as the section and the
// copied text write it, and the configuration summary. The summary stays in English so a copied
// one reads the same in every language.
import { hiddenFromPanel, NATIVE_AREAS, nativeOn, switchedOn } from "../native/areas";
import type { BackendPort } from "../ports";

type Doc = Record<string, unknown>;

export interface SystemInfo {
  readonly name?: string;
  readonly version?: string;
  readonly machine?: string;
  readonly distroId?: string;
  readonly isSteamOS?: boolean;
}

export interface Disk {
  readonly label: string;
  readonly totalBytes?: number;
  readonly freeBytes?: number;
}

export interface HardwareInfo {
  readonly model?: string;
  readonly cpu?: string;
  readonly cpuCores?: number;
  readonly arch?: string;
  readonly memTotalBytes?: number;
  /** With the part the GPU holds, where the system's total leaves it out. */
  readonly memInstalledBytes?: number;
  readonly memGpuBytes?: number;
  readonly gpu?: string;
  readonly diskTotalBytes?: number;
  readonly diskFreeBytes?: number;
  readonly externalDisks: readonly Disk[];
}

export const DASH = "—";

const text = (v: unknown) =>
  typeof v === "string" && v
    ? v
    : typeof v === "number" && Number.isFinite(v)
      ? String(v)
      : undefined;
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

async function ask(backend: BackendPort | undefined, method: string): Promise<Doc | undefined> {
  const answer = await backend?.call(method).catch(() => undefined);
  const doc = answer as Doc | undefined;
  return doc && typeof doc === "object" && doc.supported !== false ? doc : undefined;
}

export async function readSystem(
  backend: BackendPort | undefined,
): Promise<SystemInfo | undefined> {
  const doc = await ask(backend, "system_info");
  if (!doc) return undefined;
  return {
    name: text(doc.name),
    version: text(doc.version),
    machine: text(doc.machine),
    distroId: text(doc.distroId),
    isSteamOS: doc.isSteamOS === true,
  };
}

export async function readHardware(
  backend: BackendPort | undefined,
): Promise<HardwareInfo | undefined> {
  const doc = await ask(backend, "hardware_info");
  if (!doc) return undefined;
  const disks = Array.isArray(doc.externalDisks) ? (doc.externalDisks as Doc[]) : [];
  return {
    model: text(doc.model),
    cpu: text(doc.cpu),
    cpuCores: count(doc.cpuCores),
    arch: text(doc.arch),
    memTotalBytes: count(doc.memTotalBytes),
    memInstalledBytes: count(doc.memInstalledBytes),
    memGpuBytes: count(doc.memGpuBytes),
    gpu: text(doc.gpu),
    diskTotalBytes: count(doc.diskTotalBytes),
    diskFreeBytes: count(doc.diskFreeBytes),
    externalDisks: disks.flatMap((d) => {
      const label = text(d.label);
      return label
        ? [{ label, totalBytes: count(d.totalBytes), freeBytes: count(d.freeBytes) }]
        : [];
    }),
  };
}

/** A disk or memory size: GB to one decimal below 8, whole GB above, TB from 1024 GB. */
export function sizeOf(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return DASH;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  if (gb >= 8) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export const cpuText = (hw: HardwareInfo) =>
  hw.cpu ? (hw.cpuCores ? `${hw.cpu} (${hw.cpuCores})` : hw.cpu) : DASH;

/** The memory, split into the system's and the GPU's where the GPU holds part of it; `split`
 *  is a text with `{{installed}}`, `{{system}}` and `{{gpu}}`. */
export function memoryText(hw: HardwareInfo, split: string): string {
  const { memInstalledBytes: installed, memGpuBytes: gpu } = hw;
  if (!installed || !gpu) return sizeOf(hw.memTotalBytes);
  const sizes: Record<string, string> = {
    installed: sizeOf(installed),
    system: sizeOf(installed - gpu),
    gpu: sizeOf(gpu),
  };
  return split.replace(/\{\{(\w+)\}\}/g, (_, name: string) => sizes[name] ?? "");
}

export const diskText = (hw: HardwareInfo) =>
  hw.diskTotalBytes ? `${sizeOf(hw.diskTotalBytes)} (${sizeOf(hw.diskFreeBytes)} free)` : DASH;

export const externalDiskText = (d: Disk) =>
  d.totalBytes ? `${d.label}: ${sizeOf(d.totalBytes)} (${sizeOf(d.freeBytes)} free)` : d.label;

/** The operating system's name and version, with the machine after it. */
export function systemLine(sys: SystemInfo | undefined): string {
  if (!sys?.name) return DASH;
  const base = sys.version ? `${sys.name} ${sys.version}` : sys.name;
  return sys.machine ? `${base} (${sys.machine})` : base;
}

export function hardwareLines(hw: HardwareInfo, labels: Readonly<Record<string, string>>) {
  return [
    `${labels.title}:`,
    `  ${labels.model}: ${hw.model ?? DASH}`,
    `  ${labels.cpu}: ${cpuText(hw)}`,
    `  ${labels.ram}: ${memoryText(hw, labels.ramSplit ?? "")}`,
    ...(hw.gpu ? [`  ${labels.gpu}: ${hw.gpu}`] : []),
    ...(hw.diskTotalBytes ? [`  ${labels.storage}: ${diskText(hw)}`] : []),
    ...hw.externalDisks.map((d) => `  ${externalDiskText(d)}`),
  ];
}

const onOff = (v: unknown) => (v ? "on" : "off");
const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

const LOOK_ON: readonly [string, string][] = [
  ["globalMatchNativeSize", "match-native"],
  ["globalHighlightFirst", "highlight-first"],
  ["globalHighlightAll", "highlight-all"],
  ["globalHighlightRandom", "highlight-random"],
  ["globalEnableLogo", "logo"],
  ["globalEnableIcon", "icon"],
  ["globalEnableDescription", "description"],
  ["globalHeroEnabled", "hero"],
  ["globalGameInfoAbove", "info-above"],
  ["globalFriendsPlayingOverlay", "friends"],
  ["globalFriendsPlayingOverlayRecent", "friends-recent"],
  ["globalFullPageShelf", "full-page"],
  ["globalDescriptionBelowLogo", "desc-below-logo"],
  ["globalLogoBelowShelf", "logo-below-shelf"],
  ["globalDedupeByName", "dedupe-by-name"],
];

const LOOK_HIDDEN: readonly [string, string][] = [
  ["globalHideStatusLine", "status-line"],
  ["globalHideNewBadge", "new-badge"],
  ["globalHideDiscountBadge", "discount-badge"],
  ["globalHideCompatIcons", "compat-icons"],
  ["globalHideNonSteamBadge", "nonsteam-badge"],
  ["globalHideShelfTitle", "shelf-title"],
  ["globalHideGameNames", "game-names"],
  ["globalHideInstallIndicator", "install-indicator"],
  ["globalHideSeeMore", "see-more"],
  ["globalHideRefreshCard", "refresh-card"],
];

/** How many alerts are behind and how many could not check, for the summary. */
export interface AlertCounts {
  readonly behind: number;
  readonly unavailable: number;
}

const NO_ALERTS: AlertCounts = { behind: 0, unavailable: 0 };

/** The counts of alert states the summary gives. */
export function alertCounts(states: Iterable<{ readonly kind: string }>): AlertCounts {
  const kinds = [...states].map((state) => state.kind);
  const count = (kind: string) => kinds.filter((k) => k === kind).length;
  return { behind: count("behind"), unavailable: count("unavailable") };
}

function alertsLine(doc: Doc, counts: AlertCounts): string {
  const alerts = Array.isArray(doc.alerts) ? (doc.alerts as Doc[]) : [];
  const enabled = alerts.filter((a) => a.enabled !== false).length;
  return `Alerts: ${onOff(doc.alertsEnabled !== false)} · enabled ${enabled} · behind ${counts.behind} · unavailable ${counts.unavailable}`;
}

// Each area: whether it is on, hidden from the panel, and its section's status (a dash without
// the Tab sections port).
function nativeLine(doc: Doc, statuses: Readonly<Record<string, string>> | undefined): string {
  const areas = NATIVE_AREAS.map(
    (area) =>
      `${area} ${onOff(switchedOn(doc, area))}, hidden ${onOff(hiddenFromPanel(doc, area))}, ${statuses?.[area] ?? DASH}`,
  );
  return `Native integrations: ${onOff(nativeOn(doc))} · ${areas.join(" · ")}`;
}

/** The configuration in a few lines; whether another account signed in, never which one. */
export function configSummary(
  doc: Doc,
  otherAccountSeen: boolean,
  alerts: AlertCounts = NO_ALERTS,
  native?: Readonly<Record<string, string>>,
): string[] {
  const recents = doc.recentsReplaceSource ? "replaced" : doc.hideRecents ? "hidden" : "default";
  const active = doc.activeProfileName ? ` · active "${doc.activeProfileName}"` : "";
  const profiles = Array.isArray(doc.profiles) ? (doc.profiles as Doc[]) : [];
  const withRules = profiles.filter((p) => {
    const rules = (p.trigger as Doc | undefined)?.rules;
    return Array.isArray(rules) && rules.length > 0;
  }).length;
  const flags = (list: readonly [string, string][]) =>
    list.filter(([field]) => doc[field]).map(([, name]) => name);
  const on = flags(LOOK_ON);
  const hidden = flags(LOOK_HIDDEN);
  const val = (v: unknown, unit = "") => (v == null ? DASH : `${v}${unit}`);
  return [
    `Master: ${onOff(doc.enabled !== false)}`,
    `Shelves: ${len(doc.shelves)} · smart ${len(doc.smartShelves)} (${onOff(doc.smartShelvesEnabled)})`,
    `Profiles: ${profiles.length}${active} · auto-switch ${onOff(doc.profileTriggersEnabled)} (${withRules} with triggers)`,
    `Saved filters: ${len(doc.savedFilters)} · smart ${len(doc.savedSmartFilters)}`,
    alertsLine(doc, alerts),
    `Modes: Light ${onOff(doc.lightModeEnabled)} · Advanced ${onOff(doc.advancedModeEnabled)} · Developer ${onOff(doc.devModeEnabled)}`,
    `Recents: ${recents} · Home tabs: ${doc.hideHomeTabs ? "hidden" : "shown"} · Debug overlay: ${onOff(doc.debugOverlayEnabled)}`,
    `Cloud sync: ${onOff(doc.cloudSyncEnabled)} · Steam account switch seen: ${otherAccountSeen ? "yes" : "no"}`,
    `Features: Update notify ${onOff(doc.updateNotifyEnabled !== false)} (beta ${onOff(doc.betaChannelEnabled)}) · Quick Search ${onOff(doc.contextSearchEnabled)} · Side Nav ${onOff(doc.sideNavEnabled)} · Online ${onOff(doc.onlineFeaturesEnabled)}`,
    `Global visual on: ${on.length ? on.join(", ") : "none"}`,
    `Global visual hidden: ${hidden.length ? hidden.join(", ") : "none"}`,
    `Global visual values: desc-scale ${val(doc.globalDescriptionScale, "%")} · logo ${val(doc.globalLogoPosition)}/${val(doc.globalLogoSize, "%")}/${val(doc.globalLogoTopOffset, "%")} · desc ${val(doc.globalDescriptionPosition)}/h${val(doc.globalDescriptionHeight)}/gap ${val(doc.globalDescriptionLogoGap, "px")} · icon ${val(doc.globalIconVerticalAlign)} · title ${val(doc.globalShelfTitlePosition)} · name ${val(doc.globalGameNamePosition)} · playtime ${val(doc.globalPlaytimePosition)}`,
    nativeLine(doc, native),
  ];
}
