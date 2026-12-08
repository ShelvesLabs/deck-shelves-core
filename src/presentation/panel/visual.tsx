// The Global visual section: the options every shelf takes unless it sets its own.
import { ShButton, ShButtonSet, type ShChoiceOption, ShDropdownRow } from "@shelveslabs/ui";
import { useContext } from "react";
import { confirmAction } from "../dialogs";
import { WandIcon } from "../icons";
import { useScreen } from "../screen";
import { toast } from "../toast";
import {
  Note,
  PanelContext,
  PositionRow,
  Section,
  Slider,
  Toggle,
  useEye,
  usePanelView,
  usePlaceRows,
} from "./rows";

type Doc = Record<string, unknown>;

/** The values a size group's switch sets the first time. */
export const LOGO_SIZES = { globalLogoSize: 100, globalLogoTopOffset: 20 };
export const DESCRIPTION_SIZES = {
  globalDescriptionScale: 100,
  globalDescriptionHeight: 2,
  globalDescriptionLogoGap: 8,
};

export const groupSet = (doc: Doc, group: Record<string, number>) =>
  Object.keys(group).some((k) => typeof doc[k] === "number");

export function groupValues(doc: Doc, group: Record<string, number>, on: boolean) {
  return Object.fromEntries(
    Object.entries(group).map(([k, first]) => [
      k,
      on ? (typeof doc[k] === "number" ? (doc[k] as number) : first) : null,
    ]),
  );
}

const COUNTED = [
  "globalMatchNativeSize",
  "globalHighlightFirst",
  "globalHighlightAll",
  "globalHighlightRandom",
  "globalEnableLogo",
  "globalEnableIcon",
  "globalEnableDescription",
  "globalDescriptionBelowLogo",
  "globalHeroEnabled",
  "globalGameInfoAbove",
  "globalFriendsPlayingOverlay",
  "globalFriendsPlayingOverlayRecent",
  "globalFullPageShelf",
  "globalHideShelfTitle",
  "globalHideGameNames",
  "globalHideStatusLine",
  "globalHideInstallIndicator",
  "globalHideNewBadge",
  "globalHideDiscountBadge",
  "globalHideCompatIcons",
  "globalHideNonSteamBadge",
  "globalHideSeeMore",
  "globalHideRefreshCard",
  "globalDedupeByName",
];

export function visualCount(doc: Doc): number {
  const scaled = ((doc.globalDescriptionScale as number | undefined) ?? 100) > 100;
  return COUNTED.filter((k) => Boolean(doc[k])).length + (scaled ? 1 : 0);
}

function DiscountBadgeRows() {
  const { t, doc, failed, set } = usePanelView();
  const options: ShChoiceOption<string | null>[] = [
    { value: null, label: t("per_shelf_option") },
    { value: "percent", label: t("discount_badge_percent") },
    { value: "price", label: t("discount_badge_price") },
    { value: "both", label: t("discount_badge_both") },
    { value: "percent_price", label: t("discount_badge_percent_price") },
  ];
  return (
    <>
      {(["discountBadgeMode", "discountBadgeFocusMode"] as const).map((field) => (
        <ShDropdownRow<string | null>
          key={field}
          label={t(
            field === "discountBadgeMode" ? "discount_badge_mode" : "discount_badge_focus_mode",
          )}
          menuTitle={t(
            field === "discountBadgeMode" ? "discount_badge_mode" : "discount_badge_focus_mode",
          )}
          options={options}
          value={(doc[field] as string | undefined) ?? null}
          disabled={failed}
          onChange={(value) => set(field, value)}
        />
      ))}
    </>
  );
}

export function IconAlignRow() {
  const { t, doc, set } = usePanelView();
  const eye = useEye("globalIconVerticalAlign");
  const options: ShChoiceOption<string | null>[] = [
    { value: null, label: t("per_shelf_option") },
    { value: "top", label: t("icon_vertical_align_top") },
    { value: "center", label: t("icon_vertical_align_center") },
    { value: "bottom", label: t("icon_vertical_align_bottom") },
  ];
  return (
    <ShDropdownRow<string | null>
      label={t("icon_vertical_align_label")}
      menuTitle={t("icon_vertical_align_label")}
      options={options}
      value={(doc.globalIconVerticalAlign as string | undefined) ?? null}
      after={eye}
      onChange={(value) => set("globalIconVerticalAlign", value)}
    />
  );
}

/** Hiding the shelf titles and the game info above the shelf, which go together, and the
 *  section's reset. */
export function useVisualActions() {
  const screen = useScreen();
  const { facade, t, doc, set } = usePanelView();
  const infoAbove = doc.globalGameInfoAbove === true;
  const titlesHidden = doc.globalHideShelfTitle === true;

  // The game info above the shelf takes the title's place: one goes only with the other.
  const setTitlesHidden = (next: boolean) => {
    if (next || !infoAbove) return set("globalHideShelfTitle", next);
    confirmAction(screen, {
      title: t("couple_show_title_title"),
      body: t("couple_show_title_body"),
      okText: t("confirm_continue"),
      cancelText: t("cancel"),
      onConfirm: () => {
        set("globalHideShelfTitle", false);
        set("globalGameInfoAbove", false);
      },
    });
  };
  const setInfoAbove = (next: boolean) => {
    if (!next || titlesHidden) return set("globalGameInfoAbove", next);
    confirmAction(screen, {
      title: t("couple_info_above_title"),
      body: t("couple_info_above_body"),
      okText: t("confirm_continue"),
      cancelText: t("cancel"),
      onConfirm: () => {
        set("globalGameInfoAbove", true);
        set("globalHideShelfTitle", true);
      },
    });
  };
  const reset = () =>
    confirmAction(screen, {
      title: t("reset_global_visual"),
      body: t("reset_global_visual_body"),
      okText: t("reset_all_confirm_ok"),
      cancelText: t("cancel"),
      onConfirm: () =>
        void facade.resetCategories(["visual_global"]).then((done) => {
          if (done) toast(screen, "reset", t("toast_settings_reset"));
        }),
    });
  return { setTitlesHidden, setInfoAbove, reset };
}

export function GlobalVisual() {
  const { facade, t, doc, light, isHidden } = usePanelView();
  const { places } = useContext(PanelContext);
  const rows = usePlaceRows();
  const { setTitlesHidden, setInfoAbove, reset } = useVisualActions();
  const logo = doc.globalEnableLogo === true;
  const icon = doc.globalEnableIcon === true;
  const description = doc.globalEnableDescription === true;
  const logoSizes = logo && groupSet(doc, LOGO_SIZES);
  const descriptionSizes = description && groupSet(doc, DESCRIPTION_SIZES);
  const underLogo = descriptionSizes && doc.globalDescriptionBelowLogo === true;

  return (
    <Section
      id="visual_global"
      icon={<WandIcon />}
      title={t("section_visual_global")}
      count={visualCount(doc)}
    >
      <Note>{t("global_visual_override_hint")}</Note>
      <Toggle field="globalMatchNativeSize" label={t("match_native_size")} failedOff />
      <Toggle field="globalHighlightFirst" label={t("highlight_first")} failedOff />
      <Toggle field="globalHighlightAll" label={t("highlight_all")} failedOff />
      <Toggle field="globalHighlightRandom" label={t("highlight_random")} failedOff />
      {light ? null : (
        <>
          <Toggle field="globalEnableLogo" label={t("enable_logo")} failedOff />
          {logo ? (
            <PositionRow field="globalLogoPosition" label={t("logo_position_label")} perShelf />
          ) : null}
          {logo ? (
            <Toggle
              field="globalLogoSizeSame"
              label={t("global_logo_size_same")}
              checked={logoSizes}
              failedOff
              onChange={(on) => void facade.preferences.setValues(groupValues(doc, LOGO_SIZES, on))}
            />
          ) : null}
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
          <Toggle field="globalEnableIcon" label={t("enable_icon")} failedOff />
          {icon && !isHidden("globalIconVerticalAlign") ? <IconAlignRow /> : null}
          <Toggle field="globalEnableDescription" label={t("enable_description")} failedOff />
          {description ? (
            <Toggle
              field="globalDescriptionSizeSame"
              label={t("global_description_size_same")}
              checked={descriptionSizes}
              failedOff
              onChange={(on) =>
                void facade.preferences.setValues(groupValues(doc, DESCRIPTION_SIZES, on))
              }
            />
          ) : null}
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
          {description ? (
            <PositionRow
              field="globalDescriptionPosition"
              label={t("description_position_label")}
              perShelf
            />
          ) : null}
          {logo && description ? (
            <Toggle
              field="globalDescriptionBelowLogo"
              label={t("description_below_logo")}
              failedOff
            />
          ) : null}
          {logo ? (
            <Toggle field="globalLogoBelowShelf" label={t("logo_below_shelf_label")} failedOff />
          ) : null}
          {underLogo ? (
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
      )}
      <PositionRow
        field="globalShelfTitlePosition"
        label={t("shelf_title_position_label")}
        perShelf
      />
      <PositionRow field="globalGameNamePosition" label={t("game_name_position_label")} perShelf />
      <PositionRow field="globalPlaytimePosition" label={t("playtime_position_label")} perShelf />
      <Toggle
        field="globalHideShelfTitle"
        label={t("hide_shelf_titles")}
        failedOff
        onChange={setTitlesHidden}
      />
      <Toggle field="globalHideGameNames" label={t("hide_game_names")} failedOff />
      <Toggle field="globalHideStatusLine" label={t("hide_status_line")} failedOff />
      <Toggle field="globalHideInstallIndicator" label={t("hide_install_indicators")} failedOff />
      <Toggle field="globalHideNewBadge" label={t("hide_new_badge")} failedOff />
      <Toggle field="globalHideDiscountBadge" label={t("hide_discount_badge")} failedOff />
      {!isHidden("globalHideDiscountBadge") && doc.globalHideDiscountBadge !== true ? (
        <DiscountBadgeRows />
      ) : null}
      <Toggle field="globalHideCompatIcons" label={t("hide_compat_icons")} failedOff />
      {places.afterCompatIcons?.(facade, rows)}
      <Toggle field="globalHideSeeMore" label={t("hide_see_more_card")} failedOff />
      <Toggle field="globalHideRefreshCard" label={t("hide_refresh_card")} failedOff />
      <Toggle field="globalDedupeByName" label={t("global_dedupe_by_name")} failedOff />
      {light ? null : (
        <Toggle field="globalHeroEnabled" label={t("global_hero_enabled")} failedOff />
      )}
      <Toggle
        field="globalGameInfoAbove"
        label={t("global_game_info_above")}
        failedOff
        onChange={setInfoAbove}
      />
      <Toggle field="globalFriendsPlayingOverlay" label={t("friends_overlay_label")} failedOff />
      {!isHidden("globalFriendsPlayingOverlay") && doc.globalFriendsPlayingOverlay === true ? (
        <Toggle
          field="globalFriendsPlayingOverlayRecent"
          hideKey="globalFriendsPlayingOverlay"
          label={t("friends_overlay_recent_label")}
          failedOff
          indent={1}
        />
      ) : null}
      <Toggle field="globalFullPageShelf" label={t("full_page_shelves_label")} failedOff />
      <ShButtonSet fill>
        <ShButton onActivate={reset}>{t("reset_global_visual")}</ShButton>
      </ShButtonSet>
    </Section>
  );
}
