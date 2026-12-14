// The panel's sections and rows as the search finds them: each with its text, the section and row
// above it and what it needs on to be drawn. The panel marks each one it draws with the same id.
import type { Target } from "../../search/search";
import {
  type InterfaceLevel,
  isLevelField,
  LEVEL_ROW,
  levelNeeds,
  levelShowing,
} from "../../settings/level";

type Doc = Record<string, unknown>;

/** A field a row needs on (or off) to be drawn; the row that saves it controls the row. */
export type Need = readonly [field: string, on: boolean];

interface Declared {
  readonly label: string;
  readonly needs?: readonly Need[];
  readonly description?: string;
  readonly keywords?: string;
}

interface SectionDeclared extends Declared {
  readonly id: string;
}

interface RowDeclared extends Declared {
  /** The field the row saves. */
  readonly key: string;
  /** The key the panel hides it by, when it is not the field. */
  readonly hideKey?: string;
  readonly section?: string;
  /** The row it sits under, one level in. */
  readonly under?: string;
}

const ON: Need = ["enabled", true];
const NOT_LIGHT: Need = ["lightModeEnabled", false];
const ONLINE: Need = ["onlineFeaturesEnabled", true];
const HIDE_OWNED: Need = ["onlineHideOwnedGames", true];
const SHOWCASE: Need = ["showcaseModeEnabled", true];
const LOGO: Need = ["globalEnableLogo", true];
const DESCRIPTION: Need = ["globalEnableDescription", true];

const section = (id: string, label: string, needs: readonly Need[] = []): SectionDeclared => ({
  id,
  label,
  needs: [...needs, ...levelNeeds(id)],
});

const SECTIONS: readonly SectionDeclared[] = [
  section("profiles", "profile_section_title"),
  section("behavior", "section_behavior"),
  section("additional", "section_additional_features"),
  section("navigation", "section_navigation"),
  section("online", "section_online"),
  section("experimental", "section_experimental"),
  section("shelves", "shelves_section"),
  section("smart", "smart_section_header", [ON]),
  section("visual_global", "section_visual_global", [ON]),
];

const visual = (key: string, label: string, needs?: readonly Need[]): RowDeclared => ({
  key,
  section: "visual_global",
  label,
  needs,
});

const ROWS: readonly RowDeclared[] = [
  { key: "enabled", label: "enabled" },
  {
    key: "profileTriggersEnabled",
    hideKey: "profileTriggers",
    section: "profiles",
    label: "settings_profile_triggers_label",
    description: "settings_profile_triggers_qam_hint",
    keywords: "search_keywords_profile_triggers",
  },
  { key: "gameContextMenuEnabled", section: "behavior", label: "game_context_menu_enabled" },
  { key: "hideRecents", section: "behavior", label: "hide_recents", needs: [ON] },
  {
    key: "shelfHeroBackground",
    section: "behavior",
    under: "hideRecents",
    label: "shelf_hero_background",
    needs: [ON, ["hideRecents", true]],
  },
  {
    key: "recentsReplaceSource",
    section: "behavior",
    under: "hideRecents",
    label: "recents_replace_source",
    description: "recents_replace_source_desc",
    needs: [ON, ["hideRecents", true]],
  },
  { key: "hideHomeTabs", section: "behavior", label: "hide_home_tabs" },
  {
    key: "autoCollapseEnabled",
    section: "behavior",
    label: "auto_collapse_enabled",
    needs: [NOT_LIGHT],
  },
  {
    key: "notificationsDisabled",
    section: "behavior",
    label: "notifications_disabled_label",
    description: "notifications_disabled_desc",
  },
  { key: "updateNotifyEnabled", section: "additional", label: "check_for_updates" },
  {
    key: "betaChannelEnabled",
    section: "additional",
    under: "updateNotifyEnabled",
    label: "beta_channel_label",
    needs: [["updateNotifyEnabled", true]],
  },
  {
    key: LEVEL_ROW,
    label: "interface_level",
    keywords: "search_keywords_interface_level",
  },
  { key: "offlineModeEnabled", section: "additional", label: "offline_mode_enabled" },
  { key: "contextSearchEnabled", section: "navigation", label: "context_search_toggle" },
  {
    key: "contextSearchKeyboardEnabled",
    section: "navigation",
    under: "contextSearchEnabled",
    label: "context_search_keyboard",
    needs: [["contextSearchEnabled", true]],
  },
  {
    key: "contextSearchOnEnter",
    section: "navigation",
    under: "contextSearchEnabled",
    label: "context_search_on_enter",
    needs: [["contextSearchEnabled", true]],
  },
  {
    key: "contextSearchLook",
    section: "navigation",
    under: "contextSearchEnabled",
    label: "context_search_look",
    needs: [["contextSearchEnabled", true]],
  },
  { key: "sideNavEnabled", section: "navigation", label: "side_nav_toggle" },
  {
    key: "onlineFeaturesEnabled",
    section: "online",
    label: "online_features",
    description: "online_features_desc",
  },
  {
    key: "onlineWishlistEnabled",
    section: "online",
    under: "onlineFeaturesEnabled",
    label: "online_wishlist",
    needs: [ONLINE],
  },
  {
    key: "onlineMetadataEnabled",
    section: "online",
    under: "onlineFeaturesEnabled",
    label: "online_metadata",
    description: "online_metadata_desc",
    needs: [ONLINE, ["advancedModeEnabled", true]],
  },
  {
    key: "onlinePriceSortEnabled",
    section: "online",
    under: "onlineFeaturesEnabled",
    label: "online_price_sort",
    needs: [ONLINE],
  },
  {
    key: "onlineHideOwnedGames",
    section: "online",
    under: "onlineFeaturesEnabled",
    label: "online_hide_owned",
    needs: [ONLINE],
  },
  {
    key: "onlineHideOwnedNonSteam",
    section: "online",
    under: "onlineHideOwnedGames",
    label: "hide_owned_non_steam",
    needs: [ONLINE, HIDE_OWNED],
  },
  {
    key: "onlineHideOwnedNonSteamCloud",
    section: "online",
    under: "onlineHideOwnedNonSteam",
    label: "hide_owned_non_steam_cloud",
    needs: [ONLINE, HIDE_OWNED, ["onlineHideOwnedNonSteam", true]],
  },
  {
    key: "showcaseModeEnabled",
    section: "experimental",
    label: "showcase_mode_enabled",
    description: "showcase_mode_desc",
  },
  {
    key: "showcaseRandomize",
    section: "experimental",
    under: "showcaseModeEnabled",
    label: "showcase_randomize_label",
    needs: [SHOWCASE],
  },
  {
    key: "showcaseStopOnInteraction",
    section: "experimental",
    under: "showcaseModeEnabled",
    label: "showcase_stop_on_interaction_label",
    needs: [SHOWCASE],
  },
  {
    key: "showcasePanCards",
    section: "experimental",
    under: "showcaseModeEnabled",
    label: "showcase_pan_cards_label",
    needs: [SHOWCASE],
  },
  { key: "smartShelvesEnabled", section: "smart", label: "smart_shelves_enabled" },
  {
    key: "smartShelvesAtBottom",
    section: "smart",
    under: "smartShelvesEnabled",
    label: "smart_shelves_at_bottom",
    needs: [["smartShelvesEnabled", true], NOT_LIGHT],
  },
  {
    key: "smartSurpriseMe",
    section: "smart",
    under: "smartShelvesEnabled",
    label: "smart_surprise_me",
    needs: [["smartShelvesEnabled", true], NOT_LIGHT],
  },
  visual("globalMatchNativeSize", "match_native_size"),
  visual("globalHighlightFirst", "highlight_first"),
  visual("globalHighlightAll", "highlight_all"),
  visual("globalHighlightRandom", "highlight_random"),
  visual("globalEnableLogo", "enable_logo", [NOT_LIGHT]),
  visual("globalLogoSizeSame", "global_logo_size_same", [NOT_LIGHT, LOGO]),
  visual("globalEnableIcon", "enable_icon", [NOT_LIGHT]),
  visual("globalEnableDescription", "enable_description", [NOT_LIGHT]),
  visual("globalDescriptionSizeSame", "global_description_size_same", [NOT_LIGHT, DESCRIPTION]),
  visual("globalDescriptionBelowLogo", "description_below_logo", [NOT_LIGHT, LOGO, DESCRIPTION]),
  visual("globalLogoBelowShelf", "logo_below_shelf_label", [NOT_LIGHT, LOGO]),
  visual("globalHideShelfTitle", "hide_shelf_titles"),
  visual("globalHideGameNames", "hide_game_names"),
  visual("globalHideStatusLine", "hide_status_line"),
  visual("globalHideInstallIndicator", "hide_install_indicators"),
  visual("globalHideNewBadge", "hide_new_badge"),
  visual("globalHideDiscountBadge", "hide_discount_badge"),
  visual("globalHideCompatIcons", "hide_compat_icons"),
  visual("globalHideSeeMore", "hide_see_more_card"),
  visual("globalHideRefreshCard", "hide_refresh_card"),
  visual("globalDedupeByName", "global_dedupe_by_name"),
  visual("globalHeroEnabled", "global_hero_enabled", [NOT_LIGHT]),
  visual("globalGameInfoAbove", "global_game_info_above"),
  visual("globalFriendsPlayingOverlay", "friends_overlay_label"),
  {
    ...visual("globalFriendsPlayingOverlayRecent", "friends_overlay_recent_label", [
      ["globalFriendsPlayingOverlay", true],
    ]),
    hideKey: "globalFriendsPlayingOverlay",
    under: "globalFriendsPlayingOverlay",
  },
  visual("globalFullPageShelf", "full_page_shelves_label"),
];

// Fields that read as on until the user turns them off.
const ON_UNLESS_OFF = new Set([
  "gameContextMenuEnabled",
  "updateNotifyEnabled",
  "onlineHideOwnedGames",
]);

const isOn = (doc: Doc, field: string) =>
  ON_UNLESS_OFF.has(field) ? doc[field] !== false : doc[field] === true;

export const sectionTarget = (id: string) => `section:${id}`;
export const rowTarget = (key: string) => `row:${key}`;

const sectionOf = (id: string | undefined) => SECTIONS.find((s) => s.id === id);

const sectionIdOf = (target: Target) =>
  (target.id.startsWith("section:") ? target.id : target.path[0])?.replace(/^section:/, "");

/** What a target needs on to be drawn, its section's needs first. */
function needsOf(target: Target): readonly Need[] {
  const row = ROWS.find((r) => rowTarget(r.key) === target.id);
  return [...(sectionOf(sectionIdOf(target))?.needs ?? []), ...(row?.needs ?? [])];
}

const unmetNeeds = (doc: Doc, target: Target) =>
  needsOf(target).filter(([field, on]) => isOn(doc, field) !== on);

/** The row that controls a target the document leaves undrawn: the first need that does not
 *  hold, unless the interface level holds it back first. */
export function controllingRow(doc: Doc, target: Target): string | undefined {
  const [first] = unmetNeeds(doc, target);
  return first && !isLevelField(first[0]) ? rowTarget(first[0]) : undefined;
}

/** The interface level that draws a target, when the level is the first thing that holds it
 *  back. */
export function levelFor(doc: Doc, target: Target): InterfaceLevel | undefined {
  const unmet = unmetNeeds(doc, target);
  if (!unmet[0] || !isLevelField(unmet[0][0])) return undefined;
  return levelShowing(
    unmet.filter(([field]) => isLevelField(field)),
    doc,
  );
}

const pathOf = (row: RowDeclared) =>
  [row.section && sectionTarget(row.section), row.under && rowTarget(row.under)].filter(
    (id): id is string => Boolean(id),
  );

const asTarget = (d: Declared, id: string, path: string[], alias: string): Target => ({
  id,
  label: d.label,
  description: d.description,
  keywords: d.keywords,
  aliases: [alias],
  path,
  focus: id,
});

const DECLARED = new Set(ROWS.map((r) => rowTarget(r.key)));

/** Whether the search finds the row that saves this field. */
export const isRowTarget = (field: string) => DECLARED.has(rowTarget(field));

/** The panel's sections and rows, in the order it draws them. */
export function panelTargets(): Target[] {
  return [
    ...SECTIONS.map((s) => asTarget(s, sectionTarget(s.id), [], s.id)),
    ...ROWS.map((r) => asTarget(r, rowTarget(r.key), pathOf(r), r.key)),
  ];
}

export type EntityKind = "shelf" | "smart" | "profile";

export const entityTarget = (kind: EntityKind, id: string) => `${kind}:${id}`;

// The key that hides a kind's whole list in the panel, where it has one.
const LIST_KEYS: Partial<Record<string, string>> = { profile: "profileList" };

interface Named {
  readonly id?: unknown;
  readonly title?: unknown;
  readonly name?: unknown;
}

const nameOf = (entry: Named) => {
  const name = typeof entry.title === "string" ? entry.title : entry.name;
  return typeof name === "string" && name.trim() ? name : undefined;
};

function entitiesOf(list: unknown, kind: EntityKind, section: string): Target[] {
  const entries = (Array.isArray(list) ? list : []) as Named[];
  return entries.flatMap((entry) => {
    const name = nameOf(entry);
    if (typeof entry.id !== "string" || !name) return [];
    const id = entityTarget(kind, entry.id);
    return [{ id, name, path: [sectionTarget(section)], focus: id }];
  });
}

/** The entities the panel lists, by kind, read from the document when asked. */
export function panelEntities(doc: () => Doc): Record<EntityKind, () => Target[]> {
  const smartSection = () => (doc().unifiedListEnabled === true ? "shelves" : "smart");
  return {
    shelf: () => entitiesOf(doc().shelves, "shelf", "shelves"),
    smart: () => entitiesOf(doc().smartShelves, "smart", smartSection()),
    profile: () => entitiesOf(doc().profiles, "profile", "profiles"),
  };
}

/** Developer mode, under which the search also matches the fields' own names. */
export const developerMode = (doc: Doc) =>
  doc.advancedModeEnabled === true && doc.devModeEnabled === true;

/** The keys a target is hidden by in the panel: its section's and its own. */
export function hideKeysOf(target: Target): { section?: string; row?: string } {
  const row = ROWS.find((r) => rowTarget(r.key) === target.id);
  const own = row ? (row.hideKey ?? row.key) : LIST_KEYS[target.id.split(":")[0] ?? ""];
  return { section: sectionIdOf(target), row: own };
}
