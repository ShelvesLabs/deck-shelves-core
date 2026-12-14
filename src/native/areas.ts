// The client tabs the plugin adds a section to, what of the panel each section stands in for, and
// the fields that say which areas are on and which the user accepted.
import type { QamSectionAnchor, QamTab } from "../ports";

type Doc = Record<string, unknown>;

/** The areas in the panel's order. */
export const NATIVE_AREAS = ["quick-settings", "notifications"] as const;

export type NativeArea = (typeof NATIVE_AREAS)[number];

export interface AreaPlace {
  readonly tab: QamTab;
  readonly anchor: QamSectionAnchor;
  /** The panel section the area's section stands in for, hidden and shown whole. */
  readonly section?: string;
  /** The hide keys of the panel rows the section repeats. */
  readonly mirrored: readonly string[];
}

export const AREA_PLACES: Readonly<Record<NativeArea, AreaPlace>> = {
  "quick-settings": { tab: "quick-settings", anchor: "top", section: "profiles", mirrored: [] },
  notifications: { tab: "notifications", anchor: "top", mirrored: ["notificationsDisabled"] },
};

/** The rows of the panel sections that hold a mirrored row, by their hide keys. */
const SECTION_ROWS: Readonly<Record<string, readonly string[]>> = {
  profiles: ["profileDropdown", "profileTriggers", "profileList"],
  behavior: [
    "gameContextMenuEnabled",
    "hideRecents",
    "shelfHeroBackground",
    "recentsReplaceSource",
    "hideHomeTabs",
    "autoCollapseEnabled",
    "notificationsDisabled",
  ],
};

export const sectionOf = (key: string): string | undefined =>
  Object.keys(SECTION_ROWS).find((id) => SECTION_ROWS[id]?.includes(key));

const listed = (doc: Doc | undefined, field: string): string[] => {
  const value = doc?.[field];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
};

export const isNativeArea = (value: unknown): value is NativeArea =>
  (NATIVE_AREAS as readonly unknown[]).includes(value);

export const nativeOn = (doc: Doc | undefined) => doc?.nativeIntegrationsEnabled === true;
export const areasOn = (doc: Doc | undefined) =>
  listed(doc, "nativeIntegrationAreas").filter(isNativeArea);
export const areasAccepted = (doc: Doc | undefined) =>
  listed(doc, "nativeIntegrationsConsented").filter(isNativeArea);

/** Whether the switches turn the area's section on: the master and the area's own. */
export const switchedOn = (doc: Doc | undefined, area: NativeArea) =>
  nativeOn(doc) && areasOn(doc).includes(area);

export type HideState = "on" | "off" | "partial";

function hiddenRows(doc: Doc | undefined, area: NativeArea): string[] {
  const keys = listed(doc, "qamHiddenToggles");
  const sections = listed(doc, "qamHiddenSections");
  return AREA_PLACES[area].mirrored.filter(
    (key) => keys.includes(key) || sections.includes(sectionOf(key) ?? ""),
  );
}

const sectionHidden = (doc: Doc | undefined, section: string) =>
  listed(doc, "qamHiddenSections").includes(section);

/** Whether what the area stands in for is hidden from the panel, read from the panel's own lists:
 *  its section by its id, or its mirrored rows by their keys or a section above them. */
export function hideState(doc: Doc | undefined, area: NativeArea): HideState {
  const { section, mirrored } = AREA_PLACES[area];
  if (section) return sectionHidden(doc, section) ? "on" : "off";
  const hidden = hiddenRows(doc, area).length;
  if (hidden === 0) return "off";
  return hidden === mirrored.length ? "on" : "partial";
}

const joined = (list: readonly string[], more: readonly string[]) => [
  ...list,
  ...more.filter((item) => !list.includes(item)),
];

/** The panel's lists with the area's section hidden by its id, or its mirrored rows by their
 *  keys. */
export function hiddenPatch(doc: Doc | undefined, area: NativeArea): Doc {
  const { section, mirrored } = AREA_PLACES[area];
  if (section) return { qamHiddenSections: joined(listed(doc, "qamHiddenSections"), [section]) };
  return { qamHiddenToggles: joined(listed(doc, "qamHiddenToggles"), mirrored) };
}

/** The panel's lists with the area's section shown, or its mirrored rows shown and every other
 *  row as it was: a section that hid one is shown, and its other rows it hid are hidden by their
 *  own keys. */
export function shownPatch(doc: Doc | undefined, area: NativeArea): Doc {
  const { section, mirrored } = AREA_PLACES[area];
  const sections = listed(doc, "qamHiddenSections");
  if (section) return { qamHiddenSections: sections.filter((id) => id !== section) };
  const opened = sections.filter((id) => mirrored.some((key) => sectionOf(key) === id));
  const others = opened
    .flatMap((id) => SECTION_ROWS[id] ?? [])
    .filter((k) => !mirrored.includes(k));
  const keys = joined(listed(doc, "qamHiddenToggles"), others);
  return {
    qamHiddenToggles: keys.filter((key) => !mirrored.includes(key)),
    qamHiddenSections: sections.filter((id) => !opened.includes(id)),
  };
}

/** The areas a consent dialog lists: for the master, every area when none was ever accepted and
 *  otherwise those on but not accepted; for one area, that area unless it was accepted. */
export function toAccept(doc: Doc | undefined, area?: NativeArea): NativeArea[] {
  const accepted = areasAccepted(doc);
  if (area) return accepted.includes(area) ? [] : [area];
  if (accepted.length === 0) return [...NATIVE_AREAS];
  return areasOn(doc).filter((a) => !accepted.includes(a));
}

/** What accepting the dialog saves at once: the listed areas accepted, the ones left on turned on,
 *  and the master on. */
export function acceptedPatch(
  doc: Doc | undefined,
  listedAreas: readonly NativeArea[],
  kept: readonly NativeArea[],
): Doc {
  return {
    nativeIntegrationsConsented: joined(areasAccepted(doc), listedAreas),
    nativeIntegrationAreas: joined(areasOn(doc), kept),
    nativeIntegrationsEnabled: true,
  };
}

/** One area's switch turned on or off. */
export function areaPatch(doc: Doc | undefined, area: NativeArea, on: boolean): Doc {
  const current = areasOn(doc);
  return {
    nativeIntegrationAreas: on ? joined(current, [area]) : current.filter((a) => a !== area),
  };
}
