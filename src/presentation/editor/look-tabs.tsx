// The Visual and Display tabs, the same in both editors.
import {
  ShButton,
  ShButtonSet,
  ShDropdownRow,
  ShHairline,
  ShSliderRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import type { ReactNode } from "react";
import { patternPicks } from "../../editor/preview";
import { useTexts } from "../screen";

type Position = "left" | "center" | "right";

/** The look fields both drafts hold. */
export interface LookDraft {
  readonly matchNativeSize: boolean;
  readonly highlightFirst: boolean;
  readonly highlightAll: boolean;
  readonly highlightRandom: boolean;
  readonly heroEnabled: boolean;
  readonly gameInfoAbove: boolean;
  readonly friendsPlayingOverlay: boolean;
  readonly friendsPlayingOverlayRecent: boolean;
  readonly enableLogo: boolean;
  readonly logoPosition: Position;
  readonly logoSize: number;
  readonly logoTopOffset: number;
  readonly enableIcon: boolean;
  readonly iconVerticalAlign: "top" | "center" | "bottom";
  readonly enableDescription: boolean;
  readonly descriptionScale: number;
  readonly descriptionPosition: Position;
  readonly descriptionBelowLogo: boolean;
  readonly descriptionHeight: number;
  readonly descriptionLogoGap: number;
  readonly shelfTitlePosition: Position;
  readonly gameNamePosition: Position;
  readonly playtimePosition: Position;
  readonly fullPageShelf: boolean;
  readonly highlightedAppIds: readonly number[];
  readonly hideShelfTitle: boolean;
  readonly hideNewBadge: boolean;
  readonly hideDiscountBadge: boolean;
  readonly hideGameNames: boolean;
  readonly hideCompatIcons: boolean;
  readonly hideStatusLine: boolean;
  readonly hideSeeMore: boolean;
  readonly hideInstallIndicator: boolean;
  readonly hideRefreshCard: boolean;
  readonly hiddenAppIds: readonly number[];
}

export type Update<D> = (change: (draft: D) => D) => void;

/** Game info above the cards takes the title's place, so it hides the title. */
export function withLook<D extends LookDraft>(draft: D, patch: Partial<LookDraft>): D {
  const next = { ...draft, ...patch } as D;
  return patch.gameInfoAbove === true ? { ...next, hideShelfTitle: true } : next;
}

/** Showing the title again turns game info above off. */
export function withDisplay<D extends LookDraft>(draft: D, patch: Partial<LookDraft>): D {
  const next = { ...draft, ...patch } as D;
  return patch.hideShelfTitle === false && draft.gameInfoAbove
    ? { ...next, gameInfoAbove: false }
    : next;
}

function Position(p: { label: string; value: Position; onChange: (v: Position) => void }) {
  const t = useTexts();
  return (
    <ShDropdownRow
      label={p.label}
      menuTitle={p.label}
      value={p.value}
      onChange={p.onChange}
      options={[
        { value: "left", label: t("logo_position_left") },
        { value: "center", label: t("logo_position_center") },
        { value: "right", label: t("logo_position_right") },
      ]}
    />
  );
}

export interface Picker {
  readonly open: boolean;
  setOpen(open: boolean): void;
}

export interface Pattern {
  readonly mode: "odd" | "even" | null;
  /** The cards as the preview shows them, for the patterns. */
  readonly order: readonly number[];
  set(mode: "odd" | "even" | null, picks: readonly number[]): void;
  /** The picks before a pattern, put back when it goes. */
  readonly before: { current: readonly number[] | null };
}

export function VisualTab<D extends LookDraft>(p: {
  draft: D;
  update: Update<D>;
  highlight: Picker;
  pattern: Pattern;
}) {
  const t = useTexts();
  const { draft: d } = p;
  const look = (patch: Partial<LookDraft>) => p.update((draft) => withLook(draft, patch));
  const flag = (field: keyof LookDraft, key: string, indent?: number): ReactNode => (
    <ShToggleRow
      label={t(key)}
      checked={d[field] === true}
      indent={indent}
      onChange={(v) => look({ [field]: v })}
    />
  );
  const percent = (v: number) => `${v}%`;
  const pick = (mode: "odd" | "even") => {
    const { pattern } = p;
    if (pattern.mode === mode) {
      const back = pattern.before.current ?? [];
      pattern.before.current = null;
      return pattern.set(null, back);
    }
    if (pattern.mode === null) pattern.before.current = [...d.highlightedAppIds];
    pattern.set(mode, patternPicks(pattern.order, mode));
  };
  return (
    <>
      {flag("matchNativeSize", "match_native_size")}
      {flag("highlightFirst", "highlight_first")}
      {flag("highlightAll", "highlight_all")}
      {flag("highlightRandom", "highlight_random")}
      {flag("heroEnabled", "hero_enabled_label")}
      {flag("gameInfoAbove", "game_info_above_label")}
      {flag("friendsPlayingOverlay", "friends_overlay_label")}
      {d.friendsPlayingOverlay
        ? flag("friendsPlayingOverlayRecent", "friends_overlay_recent_label", 1)
        : null}
      <ShHairline />
      {flag("enableLogo", "enable_logo")}
      {d.enableLogo ? (
        <>
          <Position
            label={t("logo_position_label")}
            value={d.logoPosition}
            onChange={(v) => look({ logoPosition: v })}
          />
          <ShSliderRow
            label={t("logo_size_label")}
            value={d.logoSize}
            min={50}
            max={200}
            step={5}
            formatValue={percent}
            onChange={(v) => look({ logoSize: v })}
          />
          <ShSliderRow
            label={t("logo_top_offset_label")}
            value={d.logoTopOffset}
            min={-50}
            max={100}
            step={5}
            formatValue={percent}
            onChange={(v) => look({ logoTopOffset: v })}
          />
        </>
      ) : null}
      <ShHairline />
      {flag("enableIcon", "enable_icon")}
      {d.enableIcon ? (
        <ShDropdownRow
          label={t("icon_vertical_align_label")}
          menuTitle={t("icon_vertical_align_label")}
          value={d.iconVerticalAlign}
          onChange={(v) => look({ iconVerticalAlign: v })}
          options={[
            { value: "top" as const, label: t("icon_vertical_align_top") },
            { value: "center" as const, label: t("icon_vertical_align_center") },
            { value: "bottom" as const, label: t("icon_vertical_align_bottom") },
          ]}
        />
      ) : null}
      <ShHairline />
      {flag("enableDescription", "enable_description")}
      <ShSliderRow
        label={t("description_size_label")}
        value={d.descriptionScale}
        min={100}
        max={200}
        step={10}
        formatValue={percent}
        onChange={(v) => look({ descriptionScale: v })}
      />
      {d.enableDescription ? (
        <Position
          label={t("description_position_label")}
          value={d.descriptionPosition}
          onChange={(v) => look({ descriptionPosition: v })}
        />
      ) : null}
      {d.enableLogo && d.enableDescription
        ? flag("descriptionBelowLogo", "description_below_logo")
        : null}
      {d.enableDescription && d.descriptionBelowLogo ? (
        <>
          <ShSliderRow
            label={t("description_height_label")}
            value={d.descriptionHeight}
            min={1}
            max={3}
            step={1}
            onChange={(v) => look({ descriptionHeight: v })}
          />
          <ShSliderRow
            label={t("description_logo_gap_label")}
            value={d.descriptionLogoGap}
            min={-40}
            max={80}
            step={5}
            formatValue={(v) => `${v}px`}
            onChange={(v) => look({ descriptionLogoGap: v })}
          />
        </>
      ) : null}
      <ShHairline />
      <Position
        label={t("shelf_title_position_label")}
        value={d.shelfTitlePosition}
        onChange={(v) => look({ shelfTitlePosition: v })}
      />
      <Position
        label={t("game_name_position_label")}
        value={d.gameNamePosition}
        onChange={(v) => look({ gameNamePosition: v })}
      />
      <Position
        label={t("playtime_position_label")}
        value={d.playtimePosition}
        onChange={(v) => look({ playtimePosition: v })}
      />
      <ShHairline />
      {flag("fullPageShelf", "full_page_shelf_label")}
      <ShToggleRow
        label={t("highlight_specific_games")}
        checked={p.highlight.open}
        onChange={(v) => {
          p.highlight.setOpen(v);
          if (!v) p.pattern.set(null, d.highlightedAppIds);
        }}
      />
      {p.highlight.open ? (
        <ShButtonSet fill>
          {(["odd", "even"] as const).map((mode) => (
            <ShButton key={mode} onActivate={() => pick(mode)}>
              {`${p.pattern.mode === mode ? "✓" : "·"} ${t(mode === "odd" ? "highlight_pattern_odd_even" : "highlight_pattern_even_odd")}`}
            </ShButton>
          ))}
        </ShButtonSet>
      ) : null}
    </>
  );
}

const DISCOUNT_MODES = ["percent", "price", "both", "percent_price"] as const;

export function DisplayTab<D extends LookDraft>(p: {
  draft: D;
  update: Update<D>;
  hidden: Picker;
  /** The shelf editor's discount modes; the smart editor has none. */
  discount?: {
    mode: string;
    focusMode: string | null;
    set(mode: string, focusMode: string | null): void;
  };
  /** The edition's rows, after the one that hides the Refresh card. */
  place?: ReactNode;
}) {
  const t = useTexts();
  const { draft: d } = p;
  const flag = (field: keyof LookDraft, key: string) => (
    <ShToggleRow
      label={t(key)}
      checked={d[field] === true}
      onChange={(v) => p.update((draft) => withDisplay(draft, { [field]: v }))}
    />
  );
  const modes = DISCOUNT_MODES.map((value) => ({
    value: value as string,
    label: t(`discount_badge_${value}`),
  }));
  const { discount } = p;
  return (
    <>
      {flag("hideShelfTitle", "hide_shelf_title")}
      {flag("hideNewBadge", "hide_new_badge")}
      {flag("hideDiscountBadge", "hide_discount_badge")}
      {discount && !d.hideDiscountBadge ? (
        <>
          <ShDropdownRow
            label={t("discount_badge_mode")}
            menuTitle={t("discount_badge_mode")}
            options={modes}
            value={discount.mode}
            onChange={(v) => discount.set(v, discount.focusMode)}
          />
          <ShDropdownRow
            label={t("discount_badge_focus_mode")}
            menuTitle={t("discount_badge_focus_mode")}
            options={[{ value: "same", label: t("discount_badge_focus_same") }, ...modes]}
            value={discount.focusMode ?? "same"}
            onChange={(v) => discount.set(discount.mode, v === "same" ? null : v)}
          />
        </>
      ) : null}
      {flag("hideGameNames", "hide_game_name")}
      {flag("hideCompatIcons", "hide_compat_icons")}
      {flag("hideStatusLine", "hide_status_line")}
      {flag("hideSeeMore", "hide_see_more_card")}
      {flag("hideInstallIndicator", "hide_install_indicator")}
      {flag("hideRefreshCard", "hide_refresh_card")}
      {p.place}
      <ShToggleRow
        label={t("edit_hidden_games")}
        checked={p.hidden.open}
        onChange={(v) => {
          p.hidden.setOpen(v);
          if (!v) p.update((draft) => ({ ...draft, hiddenAppIds: [] }));
        }}
      />
    </>
  );
}
