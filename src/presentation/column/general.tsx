// The column's General tab: the panel's sections again, in the panel's order so a row is found in
// the same place in both, each row and section with the eye that shows or hides it in the panel.
import { useContext } from "react";
import { openOnlinePrivacy } from "../dialogs";
import {
  BookmarkIcon,
  CloudIcon,
  OnlineIcon,
  SearchIcon,
  SlidersIcon,
  SparkleIcon,
  WandIcon,
} from "../icons";
import { dateTimeOf } from "../dates";
import { useScreen } from "../screen";
import { NativeIntegrations } from "../native/block";
import { LevelRow } from "../panel/level";
import { SyncHold } from "../panel/notices";
import { Profiles } from "../panel/profiles";
import {
  Note,
  PanelContext,
  PositionRow,
  Section,
  Slider,
  Toggle,
  usePanelView,
  usePlaceRows,
} from "../panel/rows";
import { Additional, SearchLookRow, syncStatus } from "../panel/sections";
import {
  DESCRIPTION_SIZES,
  groupSet,
  groupValues,
  IconAlignRow,
  LOGO_SIZES,
  useVisualActions,
  visualCount,
} from "../panel/visual";
import { ShButton, ShButtonSet } from "@shelveslabs/ui";

const counted = (...flags: unknown[]) => flags.filter(Boolean).length;

function Behavior() {
  const { t, doc } = usePanelView();
  return (
    <Section
      id="behavior"
      icon={<SlidersIcon />}
      title={t("section_behavior")}
      count={counted(
        doc.hideRecents === true,
        doc.hideHomeTabs === true,
        doc.shelfHeroBackground === true,
        doc.recentsReplaceSource === true,
        doc.gameContextMenuEnabled === false,
      )}
    >
      <Toggle
        field="gameContextMenuEnabled"
        label={t("game_context_menu_enabled")}
        checked={doc.gameContextMenuEnabled !== false}
      />
      <Toggle field="hideRecents" label={t("hide_recents")} />
      {doc.hideRecents === true ? (
        <>
          <Toggle field="shelfHeroBackground" label={t("shelf_hero_background")} indent={1} />
          <Toggle field="recentsReplaceSource" label={t("recents_replace_source")} indent={1} />
        </>
      ) : null}
      <Toggle field="hideHomeTabs" label={t("hide_home_tabs")} />
    </Section>
  );
}

function Navigation() {
  const { t, doc, light } = usePanelView();
  if (light) return null;
  const search = doc.contextSearchEnabled === true;
  return (
    <Section
      id="navigation"
      icon={<SearchIcon />}
      title={t("section_navigation")}
      count={counted(search, doc.sideNavEnabled === true)}
    >
      <Toggle field="contextSearchEnabled" label={t("context_search_toggle")} />
      {search ? (
        <>
          <Toggle
            field="contextSearchKeyboardEnabled"
            label={t("context_search_keyboard")}
            checked={doc.contextSearchKeyboardEnabled !== false}
            indent={1}
          />
          <Toggle field="contextSearchOnEnter" label={t("context_search_on_enter")} indent={1} />
          <SearchLookRow indent={1} />
        </>
      ) : null}
      <Toggle field="sideNavEnabled" label={t("side_nav_toggle")} />
    </Section>
  );
}

function Online() {
  const screen = useScreen();
  const { facade, t, doc, advanced, set } = usePanelView();
  const online = doc.onlineFeaturesEnabled === true;
  const sync = facade.ports.roamingStorage !== undefined;
  const syncOn = doc.cloudSyncEnabled === true;
  const hideOwned = doc.onlineHideOwnedGames !== false;
  const turnOnline = (value: boolean) => {
    if (!value || doc.onlinePrivacyAccepted === true) return set("onlineFeaturesEnabled", value);
    openOnlinePrivacy(screen, () => {
      void facade.preferences
        .acceptOnlinePrivacy()
        .then(() => facade.preferences.set("onlineFeaturesEnabled", true));
    });
  };
  return (
    <Section
      id="online"
      icon={<OnlineIcon />}
      title={t("section_online")}
      count={counted(online, sync && syncOn)}
    >
      <Toggle field="onlineFeaturesEnabled" label={t("online_features")} onChange={turnOnline} />
      {sync ? (
        <>
          <Toggle field="cloudSyncEnabled" label={t("cloud_sync_enabled")} />
          <Note icon={<CloudIcon size={12} />}>{t("cloud_sync_desc")}</Note>
          {syncOn ? (
            <Note>{syncStatus(t, doc.cloudSyncLastSyncedAt, dateTimeOf(facade))}</Note>
          ) : null}
          {syncOn ? <SyncHold /> : null}
        </>
      ) : null}
      {online ? (
        <>
          <Toggle
            field="onlineWishlistEnabled"
            label={t("online_wishlist")}
            checked={doc.onlineWishlistEnabled !== false}
            indent={1}
          />
          {advanced ? (
            <Toggle field="onlineMetadataEnabled" label={t("online_metadata")} indent={1} />
          ) : null}
          <Toggle
            field="onlinePriceSortEnabled"
            label={t("online_price_sort")}
            checked={doc.onlinePriceSortEnabled !== false}
            indent={1}
          />
          <Toggle
            field="onlineHideOwnedGames"
            label={t("online_hide_owned")}
            checked={hideOwned}
            indent={1}
          />
          {hideOwned ? (
            <Toggle field="onlineHideOwnedNonSteam" label={t("hide_owned_non_steam")} indent={2} />
          ) : null}
          {hideOwned && doc.onlineHideOwnedNonSteam === true ? (
            <Toggle
              field="onlineHideOwnedNonSteamCloud"
              label={t("hide_owned_non_steam_cloud")}
              indent={3}
            />
          ) : null}
        </>
      ) : null}
    </Section>
  );
}

function Showcase() {
  const { t, doc } = usePanelView();
  const on = doc.showcaseModeEnabled === true;
  return (
    <>
      <Toggle field="showcaseModeEnabled" label={t("showcase_mode_enabled")} />
      <Note>{t("showcase_mode_desc")}</Note>
      {on ? (
        <>
          <Slider
            field="showcaseStartAfterSeconds"
            label={t("showcase_start_after_label")}
            min={15}
            max={600}
            step={15}
            unit="s"
            fallback={60}
            indent={1}
          />
          <Slider
            field="showcaseDwellSeconds"
            label={t("showcase_dwell_label")}
            min={3}
            max={120}
            unit="s"
            fallback={10}
            indent={1}
          />
          <Toggle field="showcaseRandomize" label={t("showcase_randomize_label")} indent={1} />
          <Toggle
            field="showcaseStopOnInteraction"
            label={t("showcase_stop_on_interaction_label")}
            checked={doc.showcaseStopOnInteraction !== false}
            indent={1}
          />
          <Toggle field="showcasePanCards" label={t("showcase_pan_cards_label")} indent={1} />
          {doc.showcasePanCards === true ? (
            <>
              <Slider
                field="showcaseCardsPerShelf"
                label={t("showcase_cards_per_shelf_label")}
                min={1}
                max={20}
                fallback={5}
                indent={1}
              />
              <Slider
                field="showcaseCardDwellSeconds"
                label={t("showcase_card_dwell_label")}
                min={1}
                max={60}
                unit="s"
                fallback={4}
                indent={1}
              />
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function ScreensaverLogo() {
  const { t, doc } = usePanelView();
  const description = doc.screensaverDescriptionEnabled === true;
  return (
    <>
      <Slider
        field="screensaverLogoSize"
        label={t("screensaver_logo_size_label")}
        min={50}
        max={200}
        step={5}
        unit="%"
        fallback={100}
        indent={1}
      />
      <PositionRow field="screensaverLogoPosition" label={t("logo_position_label")} indent={1} />
      <Toggle field="screensaverLogoAtTop" label={t("screensaver_logo_at_top_label")} indent={1} />
      <Slider
        field="screensaverLogoOffset"
        label={t("screensaver_logo_offset_label")}
        min={0}
        max={50}
        unit="%"
        fallback={8}
        indent={1}
      />
      {doc.screensaverShelvesIncludeScreenshots === true ? (
        <Toggle
          field="screensaverLogoOnScreenshots"
          label={t("screensaver_logo_on_screenshots_label")}
          checked={doc.screensaverLogoOnScreenshots !== false}
          indent={1}
        />
      ) : null}
      <Toggle
        field="screensaverDescriptionEnabled"
        label={t("screensaver_description_enabled")}
        indent={1}
      />
      {description ? (
        <>
          <Toggle
            field="screensaverDescriptionAboveLogo"
            label={t("screensaver_description_above_logo")}
            indent={1}
          />
          <Slider
            field="screensaverDescriptionLogoGap"
            label={t("screensaver_description_logo_gap_label")}
            min={-40}
            max={80}
            step={5}
            unit="px"
            fallback={10}
            indent={1}
          />
        </>
      ) : null}
    </>
  );
}

function Screensaver() {
  const { t, doc } = usePanelView();
  const on = doc.screensaverShelvesEnabled === true;
  const logo = doc.screensaverLogoEnabled !== false;
  return (
    <>
      <Toggle field="screensaverShelvesEnabled" label={t("screensaver_shelves_enabled")} />
      {on ? (
        <>
          <Toggle
            field="screensaverShelvesIncludeScreenshots"
            label={t("screensaver_shelves_include_screenshots")}
            indent={1}
          />
          <Toggle
            field="screensaverOnlineScreenshotsEnabled"
            label={t("screensaver_online_screenshots")}
            indent={1}
          />
          <Slider
            field="screensaverStartAfterSeconds"
            label={t("screensaver_start_after_label")}
            min={15}
            max={600}
            step={15}
            unit="s"
            fallback={60}
            indent={1}
          />
          <Slider
            field="screensaverDwellSeconds"
            label={t("screensaver_dwell_label")}
            min={3}
            max={120}
            unit="s"
            fallback={8}
            indent={1}
          />
          <Slider
            field="screensaverShelfBatchSize"
            label={t("screensaver_shelf_batch_size_label")}
            min={1}
            max={20}
            fallback={5}
            indent={1}
          />
          <Toggle
            field="screensaverLogoEnabled"
            label={t("screensaver_logo_enabled")}
            checked={logo}
            indent={1}
          />
          {logo ? <ScreensaverLogo /> : null}
        </>
      ) : null}
    </>
  );
}

function Experimental() {
  const { facade, t, doc } = usePanelView();
  const { places } = useContext(PanelContext);
  const rows = usePlaceRows();
  const screensaver = facade.ports.clientSettings !== undefined;
  return (
    <Section
      id="experimental"
      icon={<WandIcon />}
      title={t("section_experimental")}
      count={counted(
        doc.ownQamTabEnabled === true,
        doc.showcaseModeEnabled === true,
        screensaver && doc.screensaverShelvesEnabled === true,
      )}
    >
      {places.experimental?.(facade, rows)}
      <Showcase />
      {screensaver ? <Screensaver /> : null}
    </Section>
  );
}

function Smart() {
  const { t, doc, light } = usePanelView();
  const smartShelves = Array.isArray(doc.smartShelves)
    ? (doc.smartShelves as { hidden?: boolean }[])
    : [];
  return (
    <Section
      id="smart"
      icon={<SparkleIcon />}
      title={t("smart_section_header")}
      count={doc.smartShelvesEnabled ? smartShelves.filter((s) => !s.hidden).length : 0}
    >
      <Toggle field="smartShelvesEnabled" label={t("smart_shelves_enabled")} />
      {light ? null : (
        <Toggle field="smartShelvesAtBottom" label={t("smart_shelves_at_bottom")} indent={1} />
      )}
      {light ? null : <Toggle field="smartSurpriseMe" label={t("smart_surprise_me")} indent={1} />}
      <Toggle field="unifiedListEnabled" label={t("unified_list_enabled")} indent={1} />
    </Section>
  );
}

// The description's switch is in the panel alone; its rows here show once it is on there.
function Decorations() {
  const { facade, t, doc, light } = usePanelView();
  if (light) return null;
  const logo = doc.globalEnableLogo === true;
  const logoSizes = groupSet(doc, LOGO_SIZES);
  const description = doc.globalEnableDescription === true;
  const descriptionSizes = groupSet(doc, DESCRIPTION_SIZES);
  const belowLogo = doc.globalDescriptionBelowLogo === true;
  const setGroup = (group: Record<string, number>) => (on: boolean) =>
    void facade.preferences.setValues(groupValues(doc, group, on));
  return (
    <>
      <Toggle field="globalEnableLogo" label={t("enable_logo")} />
      {logo ? (
        <>
          <PositionRow field="globalLogoPosition" label={t("logo_position_label")} perShelf />
          <Toggle
            field="globalLogoSizeSame"
            label={t("global_logo_size_same")}
            checked={logoSizes}
            onChange={setGroup(LOGO_SIZES)}
          />
          {logoSizes ? (
            <>
              <Slider
                field="globalLogoSize"
                label={t("logo_size_label")}
                min={50}
                max={200}
                step={5}
                unit="%"
                fallback={100}
              />
              <Slider
                field="globalLogoTopOffset"
                label={t("logo_top_offset_label")}
                min={-50}
                max={100}
                step={5}
                unit="%"
                fallback={20}
              />
            </>
          ) : null}
        </>
      ) : null}
      <Toggle field="globalEnableIcon" label={t("enable_icon")} />
      {doc.globalEnableIcon === true ? <IconAlignRow /> : null}
      <Toggle field="globalEnableDescription" label={t("enable_description")} />
      {description ? (
        <>
          <Toggle
            field="globalDescriptionSizeSame"
            label={t("global_description_size_same")}
            checked={descriptionSizes}
            onChange={setGroup(DESCRIPTION_SIZES)}
          />
          {descriptionSizes ? (
            <Slider
              field="globalDescriptionScale"
              label={t("description_size_label")}
              min={100}
              max={200}
              step={10}
              unit="%"
              fallback={100}
            />
          ) : null}
          <PositionRow
            field="globalDescriptionPosition"
            label={t("description_position_label")}
            perShelf
          />
          {logo ? (
            <Toggle field="globalDescriptionBelowLogo" label={t("description_below_logo")} />
          ) : null}
          {descriptionSizes && belowLogo ? (
            <>
              <Slider
                field="globalDescriptionHeight"
                label={t("description_height_label")}
                min={1}
                max={3}
                fallback={2}
              />
              <Slider
                field="globalDescriptionLogoGap"
                label={t("description_logo_gap_label")}
                min={-40}
                max={80}
                step={5}
                unit="px"
                fallback={8}
              />
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function GlobalVisual() {
  const { facade, t, doc, light } = usePanelView();
  const { places } = useContext(PanelContext);
  const rows = usePlaceRows();
  const { setTitlesHidden, setInfoAbove, reset } = useVisualActions();
  return (
    <Section
      id="visual_global"
      icon={<WandIcon />}
      title={t("section_visual_global")}
      count={visualCount(doc)}
    >
      <Toggle field="globalMatchNativeSize" label={t("match_native_size")} />
      <Toggle field="globalHighlightFirst" label={t("highlight_first")} />
      <Toggle field="globalHighlightAll" label={t("highlight_all")} />
      <Toggle field="globalHighlightRandom" label={t("highlight_random")} />
      <Toggle
        field="globalHideShelfTitle"
        label={t("hide_shelf_titles")}
        onChange={setTitlesHidden}
      />
      <Toggle field="globalHideGameNames" label={t("hide_game_names")} />
      <Toggle field="globalHideStatusLine" label={t("hide_status_line")} />
      <Toggle field="globalHideInstallIndicator" label={t("hide_install_indicators")} />
      <Toggle field="globalHideNewBadge" label={t("hide_new_badge")} />
      <Toggle field="globalHideDiscountBadge" label={t("hide_discount_badge")} />
      <Toggle field="globalHideCompatIcons" label={t("hide_compat_icons")} />
      {places.afterCompatIcons?.(facade, rows)}
      <Toggle field="globalHideSeeMore" label={t("hide_see_more_card")} />
      <Toggle field="globalHideRefreshCard" label={t("hide_refresh_card")} />
      <Toggle field="globalDedupeByName" label={t("global_dedupe_by_name")} />
      {light ? null : <Toggle field="globalHeroEnabled" label={t("global_hero_enabled")} />}
      <Toggle
        field="globalGameInfoAbove"
        label={t("global_game_info_above")}
        onChange={setInfoAbove}
      />
      <Toggle field="globalFriendsPlayingOverlay" label={t("friends_overlay_label")} />
      {doc.globalFriendsPlayingOverlay === true ? (
        <Toggle
          field="globalFriendsPlayingOverlayRecent"
          label={t("friends_overlay_recent_label")}
          indent={1}
        />
      ) : null}
      <Decorations />
      <PositionRow
        field="globalShelfTitlePosition"
        label={t("shelf_title_position_label")}
        perShelf
      />
      <PositionRow field="globalGameNamePosition" label={t("game_name_position_label")} perShelf />
      <PositionRow field="globalPlaytimePosition" label={t("playtime_position_label")} perShelf />
      <Toggle field="globalFullPageShelf" label={t("full_page_shelves_label")} />
      <ShButtonSet fill>
        <ShButton onActivate={reset}>{t("reset_global_visual")}</ShButton>
      </ShButtonSet>
    </Section>
  );
}

function SavedFilters() {
  const { t, doc } = usePanelView();
  const count = (field: string) =>
    Array.isArray(doc[field]) ? (doc[field] as unknown[]).length : 0;
  return (
    <>
      <Section
        id="saved_filters"
        icon={<BookmarkIcon />}
        title={t("saved_filters_section")}
        count={count("savedFilters")}
      >
        {null}
      </Section>
      <Section
        id="saved_smart_filters"
        icon={<BookmarkIcon />}
        title={t("saved_smart_filters_section")}
        count={count("savedSmartFilters")}
      >
        {null}
      </Section>
    </>
  );
}

/** The General tab: Native integrations, then every section, the Profiles one only while there is
 *  a shelf. */
export function GeneralTab() {
  const { doc } = usePanelView();
  const listed = (field: string) =>
    Array.isArray(doc[field]) ? (doc[field] as unknown[]).length : 0;
  return (
    <div className="ds-general-tab">
      <NativeIntegrations />
      <LevelRow />
      {listed("shelves") + listed("smartShelves") > 0 ? <Profiles /> : null}
      <Behavior />
      <Additional />
      <Navigation />
      <Online />
      <Experimental />
      <Smart />
      <GlobalVisual />
      <SavedFilters />
    </div>
  );
}
