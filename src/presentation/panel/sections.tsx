// The panel's sections of switches: Behavior, Additional features, Navigation, Online and
// Experimental, as 3.4.2 lays them out.
import { useContext } from "react";
import { NOTIFICATION_AREAS } from "../../settings/preferences";
import { TABLE } from "../../settings/table";
import { confirmAction, openOnlinePrivacy } from "../dialogs";
import { CloudIcon, OnlineIcon, PlusCircleIcon, SearchIcon, SlidersIcon, WandIcon } from "../icons";
import { dateTimeOf } from "../dates";
import { useScreen } from "../screen";
import { SyncHold } from "./notices";
import {
  Note,
  PanelContext,
  PositionRow,
  Section,
  Slider,
  Toggle,
  usePanelView,
  usePlaceRows,
} from "./rows";

type Doc = Record<string, unknown>;

const counted = (...flags: unknown[]) => flags.filter(Boolean).length;

/** A button combination as the panel writes it: `L1 + R1`, and `L1 ×2` for one button twice. */
export function comboText(combo: unknown): string {
  if (typeof combo !== "string" || !combo) return "";
  const keys = combo
    .split("+")
    .map((k) => k.trim().toUpperCase())
    .filter(Boolean);
  if (keys.length === 2 && keys[0] === keys[1]) return `${keys[0]} ×2`;
  return keys.join(" + ");
}

const binding = (doc: Doc, name: string): unknown =>
  (doc.buttonBindings as Doc | undefined)?.[name] ??
  (TABLE.fields.buttonBindings?.default as Doc | undefined)?.[name];

export function Behavior({
  recentsBlocked,
  replaceFailed,
}: {
  recentsBlocked: boolean;
  replaceFailed: boolean;
}) {
  const { t, doc, light, failed, isHidden } = usePanelView();
  const on = doc.enabled === true;
  const hideRecents = doc.hideRecents === true;
  const notificationsOff = doc.notificationsDisabled === true;
  const silenced = (doc.notificationsDisabledAreas as string[] | undefined) ?? [];
  const { facade } = useScreen();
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
        failedOff
      />
      {on ? (
        <Toggle field="hideRecents" label={t("hide_recents")} disabled={recentsBlocked} failedOff />
      ) : null}
      {on && hideRecents ? (
        <>
          <Toggle
            field="shelfHeroBackground"
            label={t("shelf_hero_background")}
            disabled={recentsBlocked}
            failedOff
            indent={1}
          />
          {isHidden("recentsReplaceSource") ? null : (
            <>
              <Toggle
                field="recentsReplaceSource"
                label={t("recents_replace_source")}
                checked={doc.recentsReplaceSource === true && !replaceFailed}
                disabled={recentsBlocked || replaceFailed}
                failedOff
                indent={1}
              />
              <Note>{t("recents_replace_source_desc")}</Note>
            </>
          )}
        </>
      ) : null}
      <Toggle field="hideHomeTabs" label={t("hide_home_tabs")} />
      {light ? null : (
        <Toggle field="autoCollapseEnabled" label={t("auto_collapse_enabled")} failedOff />
      )}
      {isHidden("notificationsDisabled") ? null : (
        <>
          <Toggle
            field="notificationsDisabled"
            label={t("notifications_disabled_label")}
            failedOff
          />
          <Note>{t("notifications_disabled_desc")}</Note>
          {notificationsOff
            ? NOTIFICATION_AREAS.map((area) => (
                <Toggle
                  key={area}
                  field="notificationsDisabledAreas"
                  hideKey="notificationsDisabled"
                  label={t(`notifications_area_${area}`)}
                  checked={silenced.includes(area)}
                  disabled={failed}
                  indent={1}
                  onChange={(value) => void facade.preferences.silence(area, value)}
                />
              ))
            : null}
        </>
      )}
    </Section>
  );
}

export function Additional() {
  const screen = useScreen();
  const { t, doc, set } = usePanelView();
  const updatesOn = doc.updateNotifyEnabled !== false;
  // Light and advanced modes leave each other off; turning one on over the other asks first.
  const switchMode = (field: string, other: string, body: string) => (value: boolean) => {
    if (!value || doc[other] !== true) return set(field, value);
    confirmAction(screen, {
      title: t("mode_switch_title"),
      body: t(body),
      okText: t("confirm_continue"),
      cancelText: t("cancel"),
      onConfirm: () => set(field, true),
    });
  };
  return (
    <Section
      id="additional"
      icon={<PlusCircleIcon />}
      title={t("section_additional_features")}
      count={counted(
        updatesOn,
        doc.lightModeEnabled === true,
        doc.advancedModeEnabled === true,
        doc.offlineModeEnabled === true,
      )}
    >
      <Toggle field="updateNotifyEnabled" label={t("check_for_updates")} checked={updatesOn} />
      {updatesOn ? (
        <Toggle field="betaChannelEnabled" label={t("beta_channel_label")} failedOff indent={1} />
      ) : null}
      <Toggle
        field="lightModeEnabled"
        label={t("light_mode_enabled")}
        onChange={switchMode("lightModeEnabled", "advancedModeEnabled", "mode_switch_light_body")}
      />
      <Toggle
        field="advancedModeEnabled"
        label={t("advanced_mode_enabled")}
        onChange={switchMode(
          "advancedModeEnabled",
          "lightModeEnabled",
          "mode_switch_advanced_body",
        )}
      />
      <Toggle field="offlineModeEnabled" label={t("offline_mode_enabled")} />
    </Section>
  );
}

export function Navigation() {
  const { t, doc, isHidden } = usePanelView();
  const search = doc.contextSearchEnabled === true;
  return (
    <Section
      id="navigation"
      icon={<SearchIcon />}
      title={t("section_navigation")}
      count={counted(search, doc.sideNavEnabled === true)}
    >
      {isHidden("contextSearchEnabled") ? null : (
        <>
          <Toggle field="contextSearchEnabled" label={t("context_search_toggle")} />
          <Note>{t("context_search_combo", { combo: comboText(binding(doc, "navSearch")) })}</Note>
          {search ? (
            <>
              <Toggle
                field="contextSearchKeyboardEnabled"
                label={t("context_search_keyboard")}
                checked={doc.contextSearchKeyboardEnabled !== false}
              />
              <Toggle field="contextSearchOnEnter" label={t("context_search_on_enter")} />
            </>
          ) : null}
        </>
      )}
      {isHidden("sideNavEnabled") ? null : (
        <>
          <Toggle field="sideNavEnabled" label={t("side_nav_toggle")} />
          <Note>{t("side_nav_combo", { combo: comboText(binding(doc, "navSideNav")) })}</Note>
        </>
      )}
    </Section>
  );
}

export function syncStatus(
  t: (key: string, values?: Record<string, unknown>) => string,
  at: unknown,
  dateTime: (ms: number) => string,
) {
  if (typeof at !== "number") return t("cloud_sync_status_never");
  return t("cloud_sync_status_synced", { time: dateTime(at) });
}

export function Online() {
  const screen = useScreen();
  const { facade, t, doc, advanced, set, isHidden } = usePanelView();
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
      {isHidden("onlineFeaturesEnabled") ? null : (
        <>
          <Toggle
            field="onlineFeaturesEnabled"
            label={t("online_features")}
            onChange={turnOnline}
          />
          <Note icon={<OnlineIcon size={12} />}>{t("online_features_desc")}</Note>
        </>
      )}
      {sync && !isHidden("cloudSyncEnabled") ? (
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
          {advanced && !isHidden("onlineMetadataEnabled") ? (
            <>
              <Toggle field="onlineMetadataEnabled" label={t("online_metadata")} indent={1} />
              <Note>{t("online_metadata_desc")}</Note>
            </>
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
  if (doc.showcaseModeEnabled !== true) return null;
  return (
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
  );
}

function Screensaver() {
  const { t, doc } = usePanelView();
  if (doc.screensaverShelvesEnabled !== true) return null;
  const logo = doc.screensaverLogoEnabled !== false;
  const screenshots = doc.screensaverShelvesIncludeScreenshots === true;
  const description = doc.screensaverDescriptionEnabled === true;
  return (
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
      {doc.screensaverOnlineScreenshotsEnabled === true && doc.onlineFeaturesEnabled !== true ? (
        <Note>{t("screensaver_online_screenshots_requires_online")}</Note>
      ) : null}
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
      {logo ? (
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
          <PositionRow
            field="screensaverLogoPosition"
            label={t("logo_position_label")}
            indent={1}
          />
          <Toggle
            field="screensaverLogoAtTop"
            label={t("screensaver_logo_at_top_label")}
            indent={1}
          />
          <Slider
            field="screensaverLogoOffset"
            label={t("screensaver_logo_offset_label")}
            min={0}
            max={50}
            unit="%"
            fallback={8}
            indent={1}
          />
          {screenshots ? (
            <Toggle
              field="screensaverLogoOnScreenshots"
              label={t("screensaver_logo_on_screenshots_label")}
              checked={doc.screensaverLogoOnScreenshots !== false}
              indent={1}
            />
          ) : null}
        </>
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
            indent={2}
          />
          <Slider
            field="screensaverDescriptionLogoGap"
            label={t("screensaver_description_logo_gap_label")}
            min={-40}
            max={80}
            step={5}
            unit="px"
            fallback={10}
            indent={2}
          />
        </>
      ) : null}
    </>
  );
}

export function Experimental() {
  const { facade, t, doc, isHidden } = usePanelView();
  const { places } = useContext(PanelContext);
  const rows = usePlaceRows();
  const screensaver = facade.ports.clientSettings !== undefined;
  return (
    <Section
      id="experimental"
      icon={<WandIcon />}
      title={t("section_experimental")}
      count={counted(
        doc.forceThemeCss === true,
        doc.ownQamTabEnabled === true,
        doc.showcaseModeEnabled === true,
        screensaver && doc.screensaverShelvesEnabled === true,
      )}
    >
      {places.experimental?.(facade, rows)}
      {isHidden("showcaseModeEnabled") ? null : (
        <>
          <Toggle field="showcaseModeEnabled" label={t("showcase_mode_enabled")} />
          <Note>{t("showcase_mode_desc")}</Note>
          <Showcase />
        </>
      )}
      {screensaver && !isHidden("screensaverShelvesEnabled") ? (
        <>
          <Toggle field="screensaverShelvesEnabled" label={t("screensaver_shelves_enabled")} />
          <Screensaver />
        </>
      ) : null}
    </Section>
  );
}
