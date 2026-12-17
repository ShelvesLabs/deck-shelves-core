// The client tabs the plugin adds a section to, what of the panel each section stands in for, and
// the fields that say which areas are on and which the user accepted.
import type { QamSectionAnchor, QamTab } from "../ports";

type Doc = Record<string, unknown>;

/** The areas in the panel's order. */
export const NATIVE_AREAS = ["quick-settings"] as const;

export type NativeArea = (typeof NATIVE_AREAS)[number];

export interface AreaPlace {
  readonly tab: QamTab;
  readonly anchor: QamSectionAnchor;
  /** The panel section the area's section stands in for, hidden and shown whole. */
  readonly section: string;
}

export const AREA_PLACES: Readonly<Record<NativeArea, AreaPlace>> = {
  "quick-settings": { tab: "quick-settings", anchor: "top", section: "profiles" },
};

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

/** Whether the panel section the area stands in for is hidden from the panel, by its id. */
export const hiddenFromPanel = (doc: Doc | undefined, area: NativeArea): boolean =>
  listed(doc, "qamHiddenSections").includes(AREA_PLACES[area].section);

const joined = (list: readonly string[], more: readonly string[]) => [
  ...list,
  ...more.filter((item) => !list.includes(item)),
];

/** The panel's hidden sections with the area's section among them. */
export function hiddenPatch(doc: Doc | undefined, area: NativeArea): Doc {
  return {
    qamHiddenSections: joined(listed(doc, "qamHiddenSections"), [AREA_PLACES[area].section]),
  };
}

/** The panel's hidden sections without the area's section. */
export function shownPatch(doc: Doc | undefined, area: NativeArea): Doc {
  const { section } = AREA_PLACES[area];
  return { qamHiddenSections: listed(doc, "qamHiddenSections").filter((id) => id !== section) };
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
