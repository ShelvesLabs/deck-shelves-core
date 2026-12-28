// The settings page's tabs, groups and switches as the search finds them, and the ones the interface
// level leaves out.
import type { Target } from "../../search/search";
import { type Control, CONTROLS, type Need } from "../../settings/control-list";
import { levelDraws, levelUnmet } from "../../settings/controls";

type Doc = Record<string, unknown>;

const TAB = "tab:";
const GROUP = "group:";

export const tabTarget = (id: string) => `${TAB}${id}`;
export const groupTarget = (id: string) => `${GROUP}${id}`;
export const prefTarget = (field: string) => `pref:${field}`;
export const alertTarget = (id: string) => `alert:${id}`;

const FOUND = Object.entries(CONTROLS).filter(([, control]) => control.pages && control.label);
const TABS = FOUND.filter(([id]) => id.startsWith(TAB));
const GROUPS = FOUND.filter(([id]) => id.startsWith(GROUP));

const TAB_ORDER = TABS.map(([id]) => id);
const placeOf = ({ tab = "" }: Control) => TAB_ORDER.indexOf(tabTarget(tab));
const PREFS = FOUND.filter(([, control]) => control.tab)
  .filter(([id]) => !id.startsWith(GROUP))
  .sort(([, a], [, b]) => placeOf(a) - placeOf(b));

const PREF_FIELDS = new Set(PREFS.map(([field]) => field));
export const isPrefTarget = (field: string) => PREF_FIELDS.has(field);

// With a plugin's entries to list, the Integrations tab shows from the level Alerts does.
const listsPlugins = (doc: Doc, id: string, plugins: boolean) =>
  plugins && id === "tab:integrations" && levelDraws(doc, "pages", "tab:alerts");

/** The tabs a document's level shows, in their order. */
export function settingsTabs(doc: Doc, plugins: boolean): string[] {
  return TAB_ORDER.filter(
    (id) => levelDraws(doc, "pages", id) || listsPlugins(doc, id, plugins),
  ).map((id) => id.slice(TAB.length));
}

/** Each alert by its name, on the Alerts tab. */
export function alertTargets(doc: Doc): Target[] {
  const alerts = Array.isArray(doc.alerts) ? (doc.alerts as Doc[]) : [];
  return alerts.flatMap((alert) => {
    const name = typeof alert.name === "string" ? alert.name.trim() : "";
    if (typeof alert.id !== "string" || !name) return [];
    const id = alertTarget(alert.id);
    return [{ id, name, path: [tabTarget("alerts")], focus: id }];
  });
}

const pathOf = ({ tab, group, under }: Control) => [
  ...(tab ? [tabTarget(tab)] : []),
  ...(group ? [groupTarget(group)] : []),
  ...(under ? [prefTarget(under)] : []),
];

const asTarget = (c: Control, id: string): Target => ({
  id,
  label: c.label,
  path: pathOf(c),
  focus: id,
});

// A row the panel also draws keeps its description for the panel, which it speaks of.
const prefAsTarget = ([field, c]: [string, Control]): Target => ({
  ...asTarget(c, prefTarget(field)),
  description: c.panel ? undefined : c.description,
  aliases: [field],
});

/** The settings page's tabs, groups and switches. */
export function settingsTargets(): Target[] {
  return [...[...TABS, ...GROUPS].map(([id, c]) => asTarget(c, id)), ...PREFS.map(prefAsTarget)];
}

/** The tab a target is on. */
export const tabOf = (target: Pick<Target, "id" | "path">) =>
  [target.id, ...target.path].find((id) => id.startsWith("tab:"))?.slice(4);

// A target's own level, never under the one of the tab or group it sits in; an alert has its tab's.
const controlOf = (target: Target) =>
  [target.id, ...target.path].map((id) => id.replace(/^pref:/, "")).find((id) => id in CONTROLS);

/** The modes a target waits for on the settings page: those its level needs that are not as it
 *  needs. */
export function hidingModes(doc: Doc, target: Target, plugins: boolean): readonly Need[] {
  const id = controlOf(target);
  if (!id || listsPlugins(doc, id, plugins)) return [];
  return levelUnmet(doc, "pages", id);
}
