// The renderer's declaration of every top-level field, and the tolerant read of a document.
import {
  readAccountRecord,
  readActions,
  readBindings,
  readFlagMap,
  readProfile,
  readStarterApply,
  readAlert,
  readTombstones,
  savedFilterReader,
  savedSmartFilterReader,
} from "./entities";
import { rankedList, readTagList } from "./game-lists";
import { SCHEMA_VERSION } from "./migrate";
import { shelfReader, smartShelfReader } from "./shelves";
import { type FieldRule, TABLE } from "./table";
import { CONDITIONS, EARLIER_TREES, type Trees } from "./trees";
import {
  type Doc,
  dropped,
  type Issues,
  isRecord,
  keepUnknown,
  readClock,
  readFlag,
  readIdList,
  readOneOf,
  readText,
  readTexts,
  readWhole,
} from "./values";
import { readTree } from "./visibility";

type FieldRead = (
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
) => unknown;

const FLAGS = [
  "enabled",
  "hideRecents",
  "recentsReplaceSource",
  "hideHomeTabs",
  "shelfHeroBackground",
  "gameContextMenuEnabled",
  "recommendationWhyOnCard",
  "recommendationWhyInMenu",
  "recommendationWhyInHero",
  "globalMatchNativeSize",
  "globalHighlightFirst",
  "globalHighlightAll",
  "globalHighlightRandom",
  "globalEnableLogo",
  "globalEnableIcon",
  "globalEnableDescription",
  "globalDescriptionBelowLogo",
  "globalLogoBelowShelf",
  "globalFullPageShelf",
  "globalSingleHero",
  "globalHideStatusLine",
  "globalHideNewBadge",
  "globalHideDiscountBadge",
  "globalHideCompatIcons",
  "globalHideNonSteamBadge",
  "globalHideShelfTitle",
  "globalHideGameNames",
  "globalHideInstallIndicator",
  "globalHideSeeMore",
  "globalHideRefreshCard",
  "globalDedupeByName",
  "globalHeroEnabled",
  "globalGameInfoAbove",
  "globalFriendsPlayingOverlay",
  "globalFriendsPlayingOverlayRecent",
  "contextSearchEnabled",
  "contextSearchKeyboardEnabled",
  "contextSearchOnEnter",
  "sideNavEnabled",
  "smartShelvesEnabled",
  "smartShelvesAtBottom",
  "smartSurpriseMe",
  "alertsEnabled",
  "updateNotifyEnabled",
  "betaChannelEnabled",
  "verboseLoggingEnabled",
  "devModeEnabled",
  "debugOverlayEnabled",
  "debugOverlayVertical",
  "debugOverlayFps",
  "debugOverlayStats",
  "debugOverlayPerShelf",
  "debugOverlayOutlines",
  "debugOverlayFocus",
  "debugOverlayTransparent",
  "onlineFeaturesEnabled",
  "onlineWishlistEnabled",
  "onlinePriceSortEnabled",
  "onlinePrivacyAccepted",
  "onlineMetadataEnabled",
  "onlineHideOwnedGames",
  "onlineHideOwnedNonSteam",
  "onlineHideOwnedNonSteamCloud",
  "forceThemeCss",
  "ownQamTabEnabled",
  "showcaseModeEnabled",
  "showcaseRandomize",
  "showcaseStopOnInteraction",
  "showcasePanCards",
  "unifiedListEnabled",
  "lightModeEnabled",
  "advancedModeEnabled",
  "templateSuggestionsEnabled",
  "removalSuggestionsEnabled",
  "offlineModeEnabled",
  "profileTriggersEnabled",
  "autoCollapseEnabled",
  "notificationsDisabled",
  "showcaseSeen",
  "setupWizardSeen",
  "cardActionShortcutsEnabled",
  "screensaverShelvesEnabled",
  "screensaverShelvesIncludeScreenshots",
  "screensaverOnlineScreenshotsEnabled",
  "screensaverLogoEnabled",
  "screensaverLogoAtTop",
  "screensaverLogoOnScreenshots",
  "screensaverDescriptionEnabled",
  "screensaverDescriptionAboveLogo",
  "cloudSyncEnabled",
  "cloudSyncKeepLatestOnly",
  "historyEnabled",
  "rewindSeasonalEntry",
  "rewindReducedMotion",
  "nativeIntegrationsEnabled",
];

const NUMBERS = [
  "globalDescriptionScale",
  "globalLogoSize",
  "globalLogoTopOffset",
  "globalDescriptionHeight",
  "globalDescriptionLogoGap",
  "smartSurpriseMeCount",
  "showcaseStartAfterSeconds",
  "showcaseDwellSeconds",
  "showcaseCardsPerShelf",
  "showcaseCardDwellSeconds",
  "screensaverIdleBackupAcSec",
  "screensaverIdleBackupBatterySec",
  "screensaverStartAfterSeconds",
  "screensaverDwellSeconds",
  "screensaverLogoSize",
  "screensaverLogoOffset",
  "screensaverShelfBatchSize",
  "screensaverDescriptionLogoGap",
  "recoveryWarnMegabytes",
];

const CHOICES = [
  "globalLogoPosition",
  "globalDescriptionPosition",
  "globalIconVerticalAlign",
  "globalShelfTitlePosition",
  "globalGameNamePosition",
  "globalPlaytimePosition",
  "discountBadgeMode",
  "discountBadgeFocusMode",
  "debugOverlayCorner",
  "screensaverLogoPosition",
  "contextSearchLook",
];

const TEXTS = ["updateNotifyDismissedVersion", "activeProfileName"];
const TEXT_LISTS = [
  "showcaseShelfIds",
  "qamHiddenToggles",
  "qamHiddenSections",
  "allShelvesOrder",
  "notificationsDisabledAreas",
];
const ID_LISTS = ["nativeIntegrationAreas", "nativeIntegrationsConsented"];
const CLOCKS = ["schemaVersion", "cloudSyncLastSyncedAt", "preferencesUpdatedAt"];

const list =
  (read: (value: unknown, at: string, issues: Issues) => unknown): FieldRead =>
  (value, _rule, at, issues) =>
    Array.isArray(value)
      ? value.flatMap((item, i) => read(item, `${at}.${i}`, issues) ?? [])
      : dropped(value, at, issues);

const each = (names: readonly string[], read: FieldRead): [string, FieldRead][] =>
  names.map((name) => [name, read]);

function fieldReaders(trees: Trees): Readonly<Record<string, FieldRead>> {
  return Object.fromEntries([
    ...each(FLAGS, (value, _rule, at, issues) => readFlag(value, at, issues)),
    ...each(NUMBERS, readWhole),
    ...each(CHOICES, (value, rule, at, issues) => readOneOf(value, rule?.values, at, issues)),
    ...each(TEXTS, (value, rule, at, issues) => readText(value, rule?.maxLength, at, issues)),
    ...each(TEXT_LISTS, readTexts),
    ...each(ID_LISTS, readIdList),
    ...each(CLOCKS, (value, _rule, at, issues) => readClock(value, at, issues)),
    ["featureToggles", readFlagMap],
    ["integrationsEnabled", readFlagMap],
    ["syncTombstones", readTombstones],
    ["buttonBindings", readBindings(true)],
    ["keyboardBindings", readBindings(false)],
    ["buttonBindingsDisabled", readActions],
    ["keyboardBindingsDisabled", readActions],
    ["factoryProfileTrigger", (value, _rule, at, issues) => readTree(value, at, issues)],
    ["lastSetupApply", readStarterApply],
    ["accountSettings", (value, _rule, at, issues) => readAccountRecord(value, at, issues)],
    ["shelves", list(shelfReader(trees))],
    ["smartShelves", list(smartShelfReader(trees))],
    ["savedFilters", list(savedFilterReader(trees))],
    ["savedSmartFilters", list(savedSmartFilterReader(trees))],
    ["alerts", list(readAlert)],
    ["profiles", list(readProfile)],
    ["pinnedGames", rankedList("pinnedGames")],
    ["gameQueue", rankedList("gameQueue")],
    ["gameTags", readTagList],
  ]);
}

// Every top-level field the renderer reads, by name, as version 3 keeps them.
export const FIELDS = fieldReaders(CONDITIONS);
// Documents below version 3 hold the earlier line's filter trees, which the migrations convert.
const EARLIER_FIELDS = fieldReaders(EARLIER_TREES);

// The document of a fresh device: every field the table gives a default.
export function defaultSettings(): Doc {
  return Object.fromEntries(
    Object.entries(TABLE.fields)
      .filter(([, rule]) => rule.default !== undefined)
      .map(([name, rule]) => [name, structuredClone(rule.default)]),
  );
}

// Reads every declared field of `raw` and keeps the others within bounds.
export function readDocument(raw: Doc, issues: Issues): Doc {
  const version = readClock(raw.schemaVersion, "schemaVersion", []) ?? 0;
  const fields = version < SCHEMA_VERSION ? EARLIER_FIELDS : FIELDS;
  const out: Doc = {};
  for (const [name, read] of Object.entries(fields)) {
    const rule = TABLE.fields[name];
    const value = read(raw[name], rule, name, issues);
    if (value !== undefined) out[name] = value;
    else if (rule?.default !== undefined) out[name] = structuredClone(rule.default);
  }
  keepUnknown(raw, out, FIELDS);
  return out;
}

// The document a raw value holds: a bare document, or a record holding it under `state`.
export function documentOf(raw: unknown): Doc | undefined {
  const value = isRecord(raw) && "state" in raw ? raw.state : raw;
  return isRecord(value) ? value : undefined;
}
