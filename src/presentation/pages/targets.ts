// The settings page's tabs, groups and switches as the search finds them, and the modes a tab or a
// group needs.
import type { Target } from "../../search/search";

type Doc = Record<string, unknown>;

/** A mode a tab or a group needs, as the field that holds it and the value it needs. */
type Mode = readonly [field: string, on: boolean];

const ADVANCED: Mode = ["advancedModeEnabled", true];
const NOT_LIGHT: Mode = ["lightModeEnabled", false];

const TABS: readonly (readonly [id: string, label: string, needs: readonly Mode[]])[] = [
  ["shelves", "settings_card_shelves_title", []],
  ["profiles", "settings_card_profiles_title", []],
  ["alerts", "settings_card_alerts_title", [NOT_LIGHT]],
  ["integrations", "settings_card_integrations_title", [ADVANCED]],
  ["bindings", "settings_card_bindings_title", [NOT_LIGHT]],
  ["backup", "settings_card_backup_title", []],
  ["suggestions", "settings_card_suggestions_title", [NOT_LIGHT]],
  ["statistics", "settings_card_statistics_title", []],
  ["advanced", "settings_card_advanced_title", [ADVANCED]],
  ["developer", "settings_card_developer_title", [ADVANCED, ["devModeEnabled", true]]],
];

const GROUPS: readonly (readonly [
  id: string,
  label: string,
  tab: string,
  needs?: readonly Mode[],
])[] = [
  ["profiles-list", "settings_profiles_list_title", "profiles"],
  ["bindings-card", "settings_card_bindings_group", "bindings"],
  ["bindings-nav", "settings_nav_bindings_title", "bindings"],
  ["sg-discover", "settings_discover_title", "suggestions"],
  ["sg-create", "settings_suggestions_creation", "suggestions"],
  ["sg-removal", "settings_suggestions_cleanup", "suggestions"],
  ["stat-trends", "settings_statistics_trends", "statistics", [NOT_LIGHT]],
  ["stat-library", "settings_statistics_library_trends", "statistics", [NOT_LIGHT]],
  ["stat-usage", "settings_statistics_usage", "statistics", [NOT_LIGHT]],
  ["stat-rewind", "rewind_section", "statistics"],
  ["adv-cache", "cache_management_title", "advanced"],
  ["adv-diagnostics", "diagnostics_title", "advanced"],
  ["adv-snapshots", "snapshot_title", "advanced"],
  ["adv-performance", "perf_title", "developer"],
  ["dev-device-sim", "dev_sim_title", "developer"],
  ["adv-resolver", "resolver_title", "developer"],
  ["dev-logs", "settings_advanced_logs_title", "developer"],
];

interface Modes {
  readonly light: boolean;
  readonly advanced: boolean;
  readonly developer: boolean;
  readonly plugins: boolean;
}

// Integrations show for the plugins' settings too, outside light mode.
const SHOWN: Readonly<Record<string, (m: Modes) => boolean>> = {
  integrations: (m) => m.advanced || (m.plugins && !m.light),
  alerts: (m) => !m.light,
  bindings: (m) => !m.light,
  suggestions: (m) => !m.light,
  advanced: (m) => m.advanced,
  developer: (m) => m.advanced && m.developer,
};

/** The tabs a document's modes show, in their order. */
export function settingsTabs(doc: Doc, plugins: boolean): string[] {
  const modes = {
    light: doc.lightModeEnabled === true,
    advanced: doc.advancedModeEnabled === true,
    developer: doc.devModeEnabled === true,
    plugins,
  };
  return TABS.map(([id]) => id).filter((id) => SHOWN[id]?.(modes) ?? true);
}

// The switches the pages draw with `PrefToggle`: the field, its text, its tab and the group or row it sits in.
const ROWS: readonly (readonly [field: string, label: string, tab: string, within?: string])[] = [
  ["unifiedListEnabled", "unified_list_enabled", "shelves"],
  ["profileTriggersEnabled", "settings_profile_triggers_label", "profiles", "group:profiles-list"],
  ["alertsEnabled", "alerts_enabled", "alerts"],
  [
    "cardActionShortcutsEnabled",
    "card_action_shortcuts_enabled",
    "bindings",
    "group:bindings-card",
  ],
  [
    "templateSuggestionsEnabled",
    "settings_statistics_suggest_on_create",
    "suggestions",
    "group:sg-create",
  ],
  [
    "removalSuggestionsEnabled",
    "settings_statistics_suggest_removal",
    "suggestions",
    "group:sg-removal",
  ],
  ["rewindSeasonalEntry", "rewind_seasonal_entry", "statistics", "group:stat-rewind"],
  ["rewindReducedMotion", "rewind_reduced_motion", "statistics", "group:stat-rewind"],
  ["devModeEnabled", "dev_mode_title", "advanced"],
  ["debugOverlayEnabled", "dev_overlay_title", "developer"],
  ...(
    [
      ["debugOverlayVertical", "dev_overlay_vertical"],
      ["debugOverlayFps", "dev_overlay_show_fps"],
      ["debugOverlayStats", "dev_overlay_show_stats"],
      ["debugOverlayPerShelf", "dev_overlay_show_pershelf"],
      ["debugOverlayFocus", "dev_overlay_show_focus"],
      ["debugOverlayOutlines", "dev_overlay_outlines"],
      ["debugOverlayTransparent", "dev_overlay_transparent"],
    ] as const
  ).map(([field, label]) => [field, label, "developer", "pref:debugOverlayEnabled"] as const),
  ["verboseLoggingEnabled", "settings_advanced_verbose_title", "developer", "group:dev-logs"],
];

const DESCRIPTIONS: Readonly<Record<string, string>> = {
  alertsEnabled: "alerts_enabled_desc",
  rewindSeasonalEntry: "rewind_seasonal_entry_desc",
  rewindReducedMotion: "rewind_reduced_motion_desc",
  debugOverlayEnabled: "dev_overlay_desc",
  verboseLoggingEnabled: "settings_advanced_verbose_desc",
};

export const prefTarget = (field: string) => `pref:${field}`;
const PREFS = new Set(ROWS.map(([field]) => prefTarget(field)));
export const isPrefTarget = (field: string) => PREFS.has(prefTarget(field));

export const tabTarget = (id: string) => `tab:${id}`;
export const groupTarget = (id: string) => `group:${id}`;
export const alertTarget = (id: string) => `alert:${id}`;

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

/** The settings page's tabs, groups and switches. */
export function settingsTargets(): Target[] {
  return [
    ...TABS.map(([id, label]) => ({ id: tabTarget(id), label, path: [], focus: tabTarget(id) })),
    ...GROUPS.map(([id, label, tab]) => ({
      id: groupTarget(id),
      label,
      path: [tabTarget(tab)],
      focus: groupTarget(id),
    })),
    ...ROWS.map(([field, label, tab, within]) => ({
      id: prefTarget(field),
      label,
      description: DESCRIPTIONS[field],
      aliases: [field],
      path: within ? [tabTarget(tab), within] : [tabTarget(tab)],
      focus: prefTarget(field),
    })),
  ];
}

/** The tab a target is on. */
export const tabOf = (target: Pick<Target, "id" | "path">) =>
  [target.id, ...target.path].find((id) => id.startsWith("tab:"))?.slice(4);

const unmetIn = (doc: Doc, needs: readonly Mode[]) =>
  needs.filter(([field, on]) => (doc[field] === true) !== on);

function groupNeeds(target: Target): readonly Mode[] {
  const marks = [target.id, ...target.path];
  return GROUPS.find(([id]) => marks.includes(groupTarget(id)))?.[3] ?? [];
}

/** The modes that hide a target, when the modes hide it: those its tab, or its group in a tab
 *  that shows, needs that are not as it needs. */
export function hidingModes(doc: Doc, target: Target, plugins: boolean): readonly Mode[] {
  const tab = tabOf(target);
  if (!tab) return [];
  if (settingsTabs(doc, plugins).includes(tab)) return unmetIn(doc, groupNeeds(target));
  const needs = TABS.find(([id]) => id === tab)?.[2] ?? [];
  const unmet = unmetIn(doc, needs);
  return unmet.length > 0 ? unmet : needs.slice(0, 1);
}
