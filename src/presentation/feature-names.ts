// The names of the features the plugin counts, as Statistics and the recap list them.
import type { Translate } from "./texts";

export const FEATURE_TEXTS: Readonly<Record<string, string>> = {
  search: "settings_statistics_feature_search",
  sidenav: "settings_statistics_feature_sidenav",
  sidecar: "settings_statistics_feature_sidecar",
  refresh: "settings_statistics_feature_refresh",
  see_more: "settings_statistics_feature_see_more",
  profile: "settings_statistics_feature_profile",
  highlight: "settings_statistics_feature_highlight",
  hide: "settings_statistics_feature_hide",
  shelf_create: "settings_statistics_feature_shelf_create",
  shelf_delete: "settings_statistics_feature_shelf_delete",
  shelf_compose: "settings_statistics_feature_shelf_compose",
  import: "settings_statistics_feature_import",
  export: "settings_statistics_feature_export",
};
// Counted but listed only once used: the assistant's packs go by the assistant's name.
const USED_FEATURE_TEXTS: Readonly<Record<string, string>> = { setup_pack: "setup_wizard_title" };

/** A feature's name in the user's language; its own id where it has none. */
export const featureLabel = (t: Translate, key: string): string => {
  const text = FEATURE_TEXTS[key] ?? USED_FEATURE_TEXTS[key];
  return text ? t(text) : key;
};
