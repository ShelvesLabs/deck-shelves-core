// Every control the panel, the column beside it and the settings pages draw, declared once: the
// lowest interface level that draws it on each of them, where it sits, and what the searches read
// of it. A row goes by the field it saves; a section, a tab and a group by their kind and id.
import type { InterfaceLevel } from "./level";

/** `editor` is the shelf editor with the condition editors, and a card's menu, which follows it. */
export type Surface = "panel" | "column" | "pages" | "editor";

/** The lowest interface level that draws a control. `normal-or-advanced` is Normal for a file with
 *  the fields of both Light and Advanced on too, which `normal` reads as Light; `developer` is
 *  Advanced with developer mode on. */
export type ControlLevel = InterfaceLevel | "normal-or-advanced" | "developer";

/** A field a control waits for, on or off. */
export type Need = readonly [field: string, on: boolean];

/** A control: a surface it names no level for does not draw it, and a search finds only one with a
 *  label. */
export interface Control extends Readonly<Partial<Record<Surface, ControlLevel>>> {
  readonly label?: string;
  readonly description?: string;
  readonly keywords?: string;
  /** The section it sits in, in the panel and the column. */
  readonly section?: string;
  /** The tab it sits in on the pages, and the group in it. */
  readonly tab?: string;
  readonly group?: string;
  /** The row it sits under, one level in. */
  readonly under?: string;
  /** The key the panel hides it by, when it is not the field. */
  readonly hideKey?: string;
  /** What it needs on to be drawn besides its level. */
  readonly needs?: readonly Need[];
  /** The search leads to the switch it needs before the level it needs. */
  readonly switchFirst?: true;
  /** While its field is on, every level draws it, so the user can turn it off from any. */
  readonly everyLevelWhileOn?: true;
}

const ON: Need = ["enabled", true];
const ONLINE: Need = ["onlineFeaturesEnabled", true];
const HIDE_OWNED: Need = ["onlineHideOwnedGames", true];
const RECENTS_HIDDEN: Need = ["hideRecents", true];
const SEARCH: Need = ["contextSearchEnabled", true];
const SHOWCASE: Need = ["showcaseModeEnabled", true];
const SMART: Need = ["smartShelvesEnabled", true];
const LOGO: Need = ["globalEnableLogo", true];
const DESCRIPTION: Need = ["globalEnableDescription", true];

const inEditor = (level: ControlLevel, ...ids: readonly string[]): Record<string, Control> =>
  Object.fromEntries(ids.map((id) => [id, { editor: level }]));

// The column also holds what the panel leaves out, so a level there is never the higher of the two.
export const CONTROLS: Readonly<Record<string, Control>> = {
  enabled: { panel: "light", label: "enabled" },
  nativeIntegrationsEnabled: { panel: "normal", column: "normal" },

  "section:nativeIntegrations": { panel: "normal", column: "normal" },
  nativeAreaQuickSettings: { panel: "normal", column: "normal", section: "nativeIntegrations" },
  nativeHideQuickSettings: { panel: "normal", column: "normal", section: "nativeIntegrations" },

  panelEyes: { column: "advanced" },

  "section:profiles": { panel: "light", column: "light", label: "profile_section_title" },
  profileDropdown: { panel: "light", column: "light", section: "profiles" },
  profileTriggersEnabled: {
    panel: "advanced",
    column: "advanced",
    pages: "advanced",
    label: "settings_profile_triggers_label",
    description: "settings_profile_triggers_qam_hint",
    keywords: "search_keywords_profile_triggers",
    section: "profiles",
    tab: "profiles",
    group: "profiles-list",
    hideKey: "profileTriggers",
  },
  profileList: { panel: "light", column: "light", section: "profiles" },

  "section:behavior": { panel: "light", column: "light", label: "section_behavior" },
  gameContextMenuEnabled: {
    panel: "light",
    column: "light",
    label: "game_context_menu_enabled",
    section: "behavior",
  },
  hideRecents: {
    panel: "light",
    column: "light",
    label: "hide_recents",
    section: "behavior",
    needs: [ON],
  },
  shelfHeroBackground: {
    panel: "normal",
    column: "normal",
    label: "shelf_hero_background",
    section: "behavior",
    under: "hideRecents",
    needs: [ON, RECENTS_HIDDEN],
  },
  recentsReplaceSource: {
    panel: "advanced",
    column: "advanced",
    label: "recents_replace_source",
    description: "recents_replace_source_desc",
    section: "behavior",
    under: "hideRecents",
    needs: [ON, RECENTS_HIDDEN],
  },
  hideHomeTabs: { panel: "light", column: "light", label: "hide_home_tabs", section: "behavior" },
  autoCollapseEnabled: { panel: "advanced", label: "auto_collapse_enabled", section: "behavior" },
  notificationsDisabled: {
    panel: "light",
    label: "notifications_disabled_label",
    description: "notifications_disabled_desc",
    section: "behavior",
  },
  notificationsDisabledAreas: {
    panel: "advanced",
    section: "behavior",
    hideKey: "notificationsDisabled",
  },

  "section:additional": { panel: "light", column: "light", label: "section_additional_features" },
  updateNotifyEnabled: {
    panel: "light",
    column: "light",
    label: "check_for_updates",
    section: "additional",
  },
  betaChannelEnabled: {
    panel: "normal",
    column: "light",
    label: "beta_channel_label",
    section: "additional",
    under: "updateNotifyEnabled",
    needs: [["updateNotifyEnabled", true]],
  },
  interfaceLevel: {
    panel: "light",
    column: "light",
    label: "interface_level",
    keywords: "search_keywords_interface_level",
  },
  offlineModeEnabled: {
    panel: "light",
    column: "light",
    label: "offline_mode_enabled",
    section: "additional",
  },

  "section:navigation": { panel: "light", column: "light", label: "section_navigation" },
  contextSearchEnabled: {
    panel: "light",
    column: "light",
    label: "context_search_toggle",
    section: "navigation",
  },
  contextSearchKeyboardEnabled: {
    panel: "normal",
    column: "normal",
    label: "context_search_keyboard",
    section: "navigation",
    under: "contextSearchEnabled",
    needs: [SEARCH],
  },
  contextSearchOnEnter: {
    panel: "normal",
    column: "normal",
    label: "context_search_on_enter",
    section: "navigation",
    under: "contextSearchEnabled",
    needs: [SEARCH],
  },
  contextSearchLook: {
    panel: "normal",
    column: "normal",
    label: "context_search_look",
    section: "navigation",
    under: "contextSearchEnabled",
    needs: [SEARCH],
  },
  sideNavEnabled: {
    panel: "normal",
    column: "normal",
    label: "side_nav_toggle",
    section: "navigation",
  },

  "section:online": { panel: "light", column: "light", label: "section_online" },
  onlineFeaturesEnabled: {
    panel: "light",
    column: "light",
    label: "online_features",
    description: "online_features_desc",
    section: "online",
  },
  cloudSyncEnabled: {
    panel: "light",
    column: "light",
    label: "cloud_sync_enabled",
    description: "cloud_sync_desc",
    section: "online",
  },
  cloudSyncKeepLatestOnly: { panel: "normal", column: "normal", section: "online" },
  onlineWishlistEnabled: {
    panel: "light",
    column: "light",
    label: "online_wishlist",
    section: "online",
    under: "onlineFeaturesEnabled",
    needs: [ONLINE],
  },
  onlineMetadataEnabled: {
    panel: "advanced",
    column: "advanced",
    label: "online_metadata",
    description: "online_metadata_desc",
    section: "online",
    under: "onlineFeaturesEnabled",
    needs: [ONLINE],
    switchFirst: true,
    everyLevelWhileOn: true,
  },
  onlinePriceSortEnabled: {
    panel: "light",
    column: "light",
    label: "online_price_sort",
    section: "online",
    under: "onlineFeaturesEnabled",
    needs: [ONLINE],
  },
  onlineHideOwnedGames: {
    panel: "light",
    column: "light",
    label: "online_hide_owned",
    section: "online",
    under: "onlineFeaturesEnabled",
    needs: [ONLINE],
  },
  onlineHideOwnedNonSteam: {
    panel: "light",
    column: "light",
    label: "hide_owned_non_steam",
    section: "online",
    under: "onlineHideOwnedGames",
    needs: [ONLINE, HIDE_OWNED],
  },
  onlineHideOwnedNonSteamCloud: {
    panel: "light",
    column: "light",
    label: "hide_owned_non_steam_cloud",
    section: "online",
    under: "onlineHideOwnedNonSteam",
    needs: [ONLINE, HIDE_OWNED, ["onlineHideOwnedNonSteam", true]],
  },

  "section:experimental": {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    label: "section_experimental",
  },
  ownQamTabEnabled: { panel: "advanced", column: "advanced", section: "experimental" },
  showcaseModeEnabled: {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    label: "showcase_mode_enabled",
    description: "showcase_mode_desc",
    section: "experimental",
  },
  showcaseStartAfterSeconds: {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    section: "experimental",
  },
  showcaseDwellSeconds: {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    section: "experimental",
  },
  showcaseRandomize: {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    label: "showcase_randomize_label",
    section: "experimental",
    under: "showcaseModeEnabled",
    needs: [SHOWCASE],
  },
  showcaseStopOnInteraction: {
    panel: "normal-or-advanced",
    column: "normal-or-advanced",
    label: "showcase_stop_on_interaction_label",
    section: "experimental",
    under: "showcaseModeEnabled",
    needs: [SHOWCASE],
  },
  showcasePanCards: {
    panel: "advanced",
    column: "advanced",
    label: "showcase_pan_cards_label",
    section: "experimental",
    under: "showcaseModeEnabled",
    needs: [SHOWCASE],
  },
  showcaseCardsPerShelf: { panel: "advanced", column: "advanced", section: "experimental" },
  showcaseCardDwellSeconds: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverShelvesEnabled: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverShelvesIncludeScreenshots: {
    panel: "advanced",
    column: "advanced",
    section: "experimental",
  },
  screensaverOnlineScreenshotsEnabled: {
    panel: "advanced",
    column: "advanced",
    section: "experimental",
  },
  screensaverStartAfterSeconds: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverDwellSeconds: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverShelfBatchSize: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoEnabled: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoSize: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoPosition: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoAtTop: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoOffset: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverLogoOnScreenshots: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverDescriptionEnabled: { panel: "advanced", column: "advanced", section: "experimental" },
  screensaverDescriptionAboveLogo: {
    panel: "advanced",
    column: "advanced",
    section: "experimental",
  },
  screensaverDescriptionLogoGap: { panel: "advanced", column: "advanced", section: "experimental" },

  "section:shelves": { panel: "light", label: "shelves_section" },

  "section:smart": { panel: "light", column: "light", label: "smart_section_header", needs: [ON] },
  smartShelvesEnabled: {
    panel: "light",
    column: "light",
    label: "smart_shelves_enabled",
    section: "smart",
  },
  smartShelvesAtBottom: {
    panel: "light",
    column: "light",
    label: "smart_shelves_at_bottom",
    section: "smart",
    under: "smartShelvesEnabled",
    needs: [SMART],
    switchFirst: true,
  },
  smartSurpriseMe: {
    panel: "normal",
    column: "normal",
    label: "smart_surprise_me",
    section: "smart",
    under: "smartShelvesEnabled",
    needs: [SMART],
    switchFirst: true,
  },
  smartSurpriseMeCount: { panel: "light", section: "smart" },
  unifiedListEnabled: {
    column: "normal",
    pages: "normal",
    label: "unified_list_enabled",
    section: "smart",
    tab: "shelves",
  },

  "section:visual_global": {
    panel: "light",
    column: "light",
    label: "section_visual_global",
    needs: [ON],
  },
  globalMatchNativeSize: {
    panel: "light",
    column: "light",
    label: "match_native_size",
    section: "visual_global",
  },
  globalHighlightFirst: {
    panel: "light",
    column: "light",
    label: "highlight_first",
    section: "visual_global",
  },
  globalHighlightAll: {
    panel: "normal",
    column: "normal",
    label: "highlight_all",
    section: "visual_global",
  },
  globalHighlightRandom: {
    panel: "normal",
    column: "normal",
    label: "highlight_random",
    section: "visual_global",
  },
  globalEnableLogo: {
    panel: "normal",
    column: "normal",
    label: "enable_logo",
    section: "visual_global",
  },
  globalLogoPosition: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalLogoSizeSame: {
    panel: "advanced",
    column: "advanced",
    label: "global_logo_size_same",
    section: "visual_global",
    needs: [LOGO],
  },
  globalLogoSize: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalLogoTopOffset: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalEnableIcon: {
    panel: "normal",
    column: "normal",
    label: "enable_icon",
    section: "visual_global",
  },
  globalIconVerticalAlign: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalEnableDescription: {
    panel: "normal",
    column: "normal",
    label: "enable_description",
    section: "visual_global",
  },
  globalDescriptionSizeSame: {
    panel: "advanced",
    column: "advanced",
    label: "global_description_size_same",
    section: "visual_global",
    needs: [DESCRIPTION],
  },
  globalDescriptionScale: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalDescriptionPosition: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalDescriptionBelowLogo: {
    panel: "advanced",
    column: "advanced",
    label: "description_below_logo",
    section: "visual_global",
    needs: [LOGO, DESCRIPTION],
  },
  globalLogoBelowShelf: {
    panel: "advanced",
    label: "logo_below_shelf_label",
    section: "visual_global",
    needs: [LOGO],
  },
  globalDescriptionHeight: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalDescriptionLogoGap: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalShelfTitlePosition: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalGameNamePosition: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalPlaytimePosition: { panel: "advanced", column: "advanced", section: "visual_global" },
  globalHideShelfTitle: {
    panel: "light",
    column: "light",
    label: "hide_shelf_titles",
    section: "visual_global",
  },
  globalHideGameNames: {
    panel: "light",
    column: "light",
    label: "hide_game_names",
    section: "visual_global",
  },
  globalHideStatusLine: {
    panel: "light",
    column: "light",
    label: "hide_status_line",
    section: "visual_global",
  },
  globalHideInstallIndicator: {
    panel: "light",
    column: "light",
    label: "hide_install_indicators",
    section: "visual_global",
  },
  globalHideNewBadge: {
    panel: "normal",
    column: "normal",
    label: "hide_new_badge",
    section: "visual_global",
  },
  globalHideDiscountBadge: {
    panel: "normal",
    column: "normal",
    label: "hide_discount_badge",
    section: "visual_global",
  },
  discountBadgeMode: { panel: "normal", section: "visual_global" },
  discountBadgeFocusMode: { panel: "normal", section: "visual_global" },
  globalHideCompatIcons: {
    panel: "normal",
    column: "normal",
    label: "hide_compat_icons",
    section: "visual_global",
  },
  globalHideNonSteamBadge: { panel: "normal", column: "normal", section: "visual_global" },
  globalHideSeeMore: {
    panel: "normal",
    column: "normal",
    label: "hide_see_more_card",
    section: "visual_global",
  },
  globalHideRefreshCard: {
    panel: "normal",
    column: "normal",
    label: "hide_refresh_card",
    section: "visual_global",
  },
  globalDedupeByName: {
    panel: "normal",
    column: "normal",
    label: "global_dedupe_by_name",
    section: "visual_global",
  },
  globalHeroEnabled: {
    panel: "normal",
    column: "normal",
    label: "global_hero_enabled",
    section: "visual_global",
  },
  globalGameInfoAbove: {
    panel: "advanced",
    column: "advanced",
    label: "global_game_info_above",
    section: "visual_global",
  },
  globalFriendsPlayingOverlay: {
    panel: "normal",
    column: "normal",
    label: "friends_overlay_label",
    section: "visual_global",
  },
  globalFriendsPlayingOverlayRecent: {
    panel: "normal",
    column: "normal",
    label: "friends_overlay_recent_label",
    section: "visual_global",
    under: "globalFriendsPlayingOverlay",
    hideKey: "globalFriendsPlayingOverlay",
    needs: [["globalFriendsPlayingOverlay", true]],
  },
  globalFullPageShelf: {
    panel: "advanced",
    column: "advanced",
    label: "full_page_shelves_label",
    section: "visual_global",
  },
  globalSingleHero: {
    panel: "advanced",
    column: "advanced",
    label: "single_hero_label",
    section: "visual_global",
  },
  globalVisualReset: { panel: "normal", column: "normal", section: "visual_global" },

  "section:saved_filters": { panel: "normal", column: "normal" },

  "section:saved_smart_filters": { panel: "normal", column: "normal" },

  "tab:shelves": { pages: "light", label: "settings_card_shelves_title" },

  shelvesList: { pages: "light", tab: "shelves" },

  "tab:profiles": { pages: "light", label: "settings_card_profiles_title" },
  "group:profiles-list": { pages: "light", label: "settings_profiles_list_title", tab: "profiles" },

  profileLink: { pages: "normal", tab: "profiles", group: "profiles-list" },

  "tab:alerts": { pages: "normal", label: "settings_card_alerts_title" },
  alertsEnabled: {
    pages: "normal",
    label: "alerts_enabled",
    description: "alerts_enabled_desc",
    tab: "alerts",
  },

  "tab:integrations": { pages: "normal-or-advanced", label: "settings_card_integrations_title" },
  "group:integ-recommendations": {
    pages: "normal-or-advanced",
    label: "section_recommendations",
    tab: "integrations",
  },
  recommendationWhyOnCard: {
    pages: "normal-or-advanced",
    label: "recommendation_why_on_card",
    description: "recommendation_why_on_card_desc",
    tab: "integrations",
    group: "integ-recommendations",
  },
  recommendationWhyInMenu: {
    pages: "normal-or-advanced",
    label: "recommendation_why_in_menu",
    description: "recommendation_why_in_menu_desc",
    tab: "integrations",
    group: "integ-recommendations",
  },
  recommendationWhyInHero: {
    pages: "normal-or-advanced",
    label: "recommendation_why_in_hero",
    description: "recommendation_why_in_hero_desc",
    tab: "integrations",
    group: "integ-recommendations",
  },

  "tab:bindings": { pages: "normal", label: "settings_card_bindings_title" },
  "group:bindings-card": {
    pages: "normal",
    label: "settings_card_bindings_group",
    tab: "bindings",
  },
  cardActionShortcutsEnabled: {
    pages: "normal",
    label: "card_action_shortcuts_enabled",
    tab: "bindings",
    group: "bindings-card",
  },
  "group:bindings-nav": { pages: "normal", label: "settings_nav_bindings_title", tab: "bindings" },

  "tab:backup": { pages: "light", label: "settings_card_backup_title" },
  "group:adv-snapshots": { pages: "light", label: "snapshot_title", tab: "backup" },
  historyEnabled: { pages: "light", tab: "backup" },

  "tab:suggestions": { pages: "normal", label: "settings_card_suggestions_title" },
  "group:sg-discover": { pages: "normal", label: "settings_discover_title", tab: "suggestions" },
  "group:sg-create": {
    pages: "normal",
    label: "settings_suggestions_creation",
    tab: "suggestions",
  },
  templateSuggestionsEnabled: {
    pages: "normal",
    label: "settings_statistics_suggest_on_create",
    tab: "suggestions",
    group: "sg-create",
  },
  "group:sg-removal": {
    pages: "normal",
    label: "settings_suggestions_cleanup",
    tab: "suggestions",
  },
  removalSuggestionsEnabled: {
    pages: "normal",
    label: "settings_statistics_suggest_removal",
    tab: "suggestions",
    group: "sg-removal",
  },

  "tab:statistics": { pages: "light", label: "settings_card_statistics_title" },
  statisticsFigures: { pages: "normal", tab: "statistics" },
  "group:stat-trends": { pages: "normal", label: "settings_statistics_trends", tab: "statistics" },
  "group:stat-library": {
    pages: "normal",
    label: "settings_statistics_library_trends",
    tab: "statistics",
  },
  "group:stat-usage": { pages: "normal", label: "settings_statistics_usage", tab: "statistics" },
  "group:stat-rewind": { pages: "light", label: "rewind_section", tab: "statistics" },
  rewindSeasonalEntry: {
    pages: "light",
    label: "rewind_seasonal_entry",
    description: "rewind_seasonal_entry_desc",
    tab: "statistics",
    group: "stat-rewind",
  },
  rewindReducedMotion: {
    pages: "light",
    label: "rewind_reduced_motion",
    description: "rewind_reduced_motion_desc",
    tab: "statistics",
    group: "stat-rewind",
  },

  "tab:advanced": { pages: "advanced", label: "settings_card_advanced_title" },
  "group:adv-cache": { pages: "advanced", label: "cache_management_title", tab: "advanced" },
  "group:adv-diagnostics": { pages: "advanced", label: "diagnostics_title", tab: "advanced" },
  devModeEnabled: { pages: "advanced", label: "dev_mode_title", tab: "advanced" },

  "tab:developer": { pages: "developer", label: "settings_card_developer_title" },
  debugOverlayEnabled: {
    pages: "developer",
    label: "dev_overlay_title",
    description: "dev_overlay_desc",
    tab: "developer",
  },
  debugOverlayVertical: {
    pages: "developer",
    label: "dev_overlay_vertical",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayFps: {
    pages: "developer",
    label: "dev_overlay_show_fps",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayStats: {
    pages: "developer",
    label: "dev_overlay_show_stats",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayPerShelf: {
    pages: "developer",
    label: "dev_overlay_show_pershelf",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayFocus: {
    pages: "developer",
    label: "dev_overlay_show_focus",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayOutlines: {
    pages: "developer",
    label: "dev_overlay_outlines",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  debugOverlayTransparent: {
    pages: "developer",
    label: "dev_overlay_transparent",
    tab: "developer",
    under: "debugOverlayEnabled",
  },
  "group:adv-performance": { pages: "developer", label: "perf_title", tab: "developer" },
  "group:dev-device-sim": { pages: "developer", label: "dev_sim_title", tab: "developer" },
  "group:adv-resolver": { pages: "developer", label: "resolver_title", tab: "developer" },
  "group:dev-logs": { pages: "developer", label: "settings_advanced_logs_title", tab: "developer" },
  verboseLoggingEnabled: {
    pages: "developer",
    label: "settings_advanced_verbose_title",
    description: "settings_advanced_verbose_desc",
    tab: "developer",
    group: "dev-logs",
  },

  // A shelf's own fields, its source types and its condition types.
  ...inEditor(
    "light",
    "source:collection",
    "source:tab",
    "source:filter",
    "filter:installed",
    "filter:nameIncludes",
    "filter:genres",
    "filter:storeTag",
    "shelf:matchNativeSize",
    "shelf:highlightFirst",
    "shelf:hideShelfTitle",
    "shelf:hideGameNames",
    "shelf:hideStatusLine",
    "shelf:hideInstallIndicator",
  ),
  ...inEditor(
    "normal",
    "source:builtin",
    "source:external",
    "source:smart",
    "source:store",
    "source:wishlist",
    "filter:match",
    // Every condition type without a line of its own, a plugin's among them.
    "filter:other",
    "shelf:sources",
    "shelf:manualOrder",
    "shelf:excludeOwned",
    "shelf:dedupeByExactName",
    "shelf:recipe",
    "shelf:refreshInterval",
    "shelf:hours",
    "shelf:days",
    "shelf:highlightAll",
    "shelf:highlightRandom",
    "shelf:highlightedAppIds",
    "shelf:heroEnabled",
    "shelf:friendsPlayingOverlay",
    "shelf:friendsPlayingOverlayRecent",
    "shelf:enableLogo",
    "shelf:enableIcon",
    "shelf:enableDescription",
    "shelf:hideNewBadge",
    "shelf:hideDiscountBadge",
    "shelf:discountBadgeMode",
    "shelf:discountBadgeFocusMode",
    "shelf:hideCompatIcons",
    "shelf:hideSeeMore",
    "shelf:hideRefreshCard",
    "shelf:editionSwitches",
    "shelf:hiddenAppIds",
    "card:whyHere",
  ),
  ...inEditor(
    "advanced",
    "filter:nameRegex",
    "filter:appIdList",
    "filter:group",
    "filter:weightedFilter",
    "filter:priorityFilter",
    "filter:exclusionGroup",
    "filter:joined",
    "shelf:sourceSort",
    "shelf:sourceLimit",
    "shelf:laterKeys",
    "shelf:combinedRecipes",
    "shelf:dayHours",
    "shelf:visibility",
    "shelf:gameInfoAbove",
    "shelf:logoPosition",
    "shelf:logoSize",
    "shelf:logoTopOffset",
    "shelf:iconVerticalAlign",
    "shelf:descriptionScale",
    "shelf:descriptionPosition",
    "shelf:descriptionBelowLogo",
    "shelf:descriptionHeight",
    "shelf:descriptionLogoGap",
    "shelf:shelfTitlePosition",
    "shelf:gameNamePosition",
    "shelf:playtimePosition",
    "shelf:fullPageShelf",
    "shelf:highlightPattern",
    "shelf:autoPin",
    "shelf:autoCollapse",
    "shelf:autoCollapseWhenEmpty",
    "shelf:steamCollection",
  ),
};
