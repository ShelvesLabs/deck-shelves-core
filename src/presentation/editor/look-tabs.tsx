// The Visual and Display tabs, the same in both editors.
import {
  ShButton,
  ShButtonSet,
  ShDropdownRow,
  ShHairline,
  ShSliderRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import { Fragment, type ReactNode } from "react";
import { patternPicks } from "../../editor/preview";
import { onOff } from "../in-use";
import type { ShelfSwitch } from "../panel/rows";
import { useTexts } from "../screen";
import type { Translate } from "../texts";
import type { Levels } from "./levels";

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

interface Look<D> {
  readonly draft: D;
  readonly update: Update<D>;
  readonly levels: Levels;
}

const POSITIONS = ["left", "center", "right"] as const;
const ALIGNS = ["top", "center", "bottom"] as const;

interface SliderRow {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string;
}

/** The rows over one field of the draft, each with its line below its level. */
function lookRows<D extends LookDraft>(p: Look<D>, t: Translate, change = withLook<D>) {
  const { draft, levels } = p;
  const look = (patch: Partial<LookDraft>) => p.update((d) => change(d, patch));
  const start = (field: keyof LookDraft, value: unknown) => ({
    back: () => look({ [field]: value }),
    backLabel: t("binding_reset"),
  });

  const flag = (field: keyof LookDraft, text: string, indent?: number) =>
    levels.row(
      `shelf:${field}`,
      () => (
        <ShToggleRow
          label={t(text)}
          checked={draft[field] === true}
          indent={indent}
          onChange={(v) => look({ [field]: v })}
        />
      ),
      draft[field] === true && {
        label: t(text),
        value: onOff(t, true),
        back: () => look({ [field]: false }),
        indent,
      },
    );

  const slider = (field: keyof LookDraft, text: string, first: number, range: SliderRow) => {
    const value = draft[field] as number;
    const worded = (v: number) => `${v}${range.unit ?? ""}`;
    return levels.row(
      `shelf:${field}`,
      () => (
        <ShSliderRow
          label={t(text)}
          value={value}
          min={range.min}
          max={range.max}
          step={range.step}
          formatValue={worded}
          onChange={(v) => look({ [field]: v })}
        />
      ),
      value !== first && { label: t(text), value: worded(value), ...start(field, first) },
    );
  };

  /** One of the values named by `names` and the value, starting at the first. */
  const choice = (
    field: keyof LookDraft,
    text: string,
    values: readonly string[],
    names: string,
  ) => {
    const value = draft[field] as string;
    return levels.row(
      `shelf:${field}`,
      () => (
        <ShDropdownRow
          label={t(text)}
          menuTitle={t(text)}
          value={value}
          onChange={(v) => look({ [field]: v })}
          options={values.map((v) => ({ value: v, label: t(`${names}_${v}`) }))}
        />
      ),
      value !== values[0] && {
        label: t(text),
        value: t(`${names}_${value}`),
        ...start(field, values[0]),
      },
    );
  };
  const position = (field: keyof LookDraft, text: string) =>
    choice(field, text, POSITIONS, "logo_position");
  return { flag, slider, choice, position };
}

type LookRows = ReturnType<typeof lookRows>;

const logoRows = ({ flag, slider, position }: LookRows, d: LookDraft) => [
  flag("enableLogo", "enable_logo"),
  ...(d.enableLogo
    ? [
        position("logoPosition", "logo_position_label"),
        slider("logoSize", "logo_size_label", 100, { min: 50, max: 200, step: 5, unit: "%" }),
        slider("logoTopOffset", "logo_top_offset_label", 20, {
          min: -50,
          max: 100,
          step: 5,
          unit: "%",
        }),
      ]
    : []),
];

const iconRows = ({ flag, choice }: LookRows, d: LookDraft) => [
  flag("enableIcon", "enable_icon"),
  d.enableIcon
    ? choice("iconVerticalAlign", "icon_vertical_align_label", ALIGNS, "icon_vertical_align")
    : null,
];

const descriptionRows = ({ flag, slider, position }: LookRows, d: LookDraft) => [
  flag("enableDescription", "enable_description"),
  slider("descriptionScale", "description_size_label", 100, {
    min: 100,
    max: 200,
    step: 10,
    unit: "%",
  }),
  d.enableDescription ? position("descriptionPosition", "description_position_label") : null,
  d.enableLogo && d.enableDescription
    ? flag("descriptionBelowLogo", "description_below_logo")
    : null,
  ...(d.enableDescription && d.descriptionBelowLogo
    ? [
        slider("descriptionHeight", "description_height_label", 2, { min: 1, max: 3, step: 1 }),
        slider("descriptionLogoGap", "description_logo_gap_label", 10, {
          min: -40,
          max: 80,
          step: 5,
          unit: "px",
        }),
      ]
    : []),
];

const PATTERNS = [
  ["odd", "highlight_pattern_odd_even"],
  ["even", "highlight_pattern_even_odd"],
] as const;

interface VisualProps<D> extends Look<D> {
  readonly highlight: Picker;
  readonly pattern: Pattern;
}

function pickPattern(pattern: Pattern, highlighted: readonly number[], mode: "odd" | "even") {
  if (pattern.mode === mode) {
    const back = pattern.before.current ?? [];
    pattern.before.current = null;
    return pattern.set(null, back);
  }
  if (pattern.mode === null) pattern.before.current = [...highlighted];
  pattern.set(mode, patternPicks(pattern.order, mode));
}

function highlightedRows<D extends LookDraft>(p: VisualProps<D>, t: Translate) {
  const { highlight, pattern, levels } = p;
  const ids = p.draft.highlightedAppIds;
  const open = (on: boolean) => {
    highlight.setOpen(on);
    if (!on) pattern.set(null, ids);
  };
  const label = t("highlight_specific_games");
  const buttons = () => (
    <ShButtonSet fill>
      {PATTERNS.map(([mode, text]) => (
        <ShButton key={mode} onActivate={() => pickPattern(pattern, ids, mode)}>
          {`${pattern.mode === mode ? "✓" : "·"} ${t(text)}`}
        </ShButton>
      ))}
    </ShButtonSet>
  );
  return [
    levels.row(
      "shelf:highlightedAppIds",
      () => <ShToggleRow label={label} checked={highlight.open} onChange={open} />,
      highlight.open &&
        ids.length > 0 && { label, value: String(ids.length), back: () => open(false) },
    ),
    highlight.open ? levels.row("shelf:highlightPattern", buttons) : null,
  ];
}

/** Groups of rows with a line between them, a group without any left out. */
function Groups({ groups }: { groups: readonly (readonly ReactNode[])[] }) {
  const drawn = groups.map((rows) => rows.filter(Boolean)).filter((rows) => rows.length > 0);
  return drawn.map((rows, i) => (
    <Fragment key={i}>
      {i > 0 ? <ShHairline /> : null}
      {rows}
    </Fragment>
  ));
}

export function VisualTab<D extends LookDraft>(p: VisualProps<D>) {
  const t = useTexts();
  const { draft: d } = p;
  const rows = lookRows(p, t);
  const { flag, position } = rows;
  return (
    <Groups
      groups={[
        [
          flag("matchNativeSize", "match_native_size"),
          flag("highlightFirst", "highlight_first"),
          flag("highlightAll", "highlight_all"),
          flag("highlightRandom", "highlight_random"),
          flag("heroEnabled", "hero_enabled_label"),
          flag("gameInfoAbove", "game_info_above_label"),
          flag("friendsPlayingOverlay", "friends_overlay_label"),
          d.friendsPlayingOverlay
            ? flag("friendsPlayingOverlayRecent", "friends_overlay_recent_label", 1)
            : null,
        ],
        logoRows(rows, d),
        iconRows(rows, d),
        descriptionRows(rows, d),
        [
          position("shelfTitlePosition", "shelf_title_position_label"),
          position("gameNamePosition", "game_name_position_label"),
          position("playtimePosition", "playtime_position_label"),
        ],
        [flag("fullPageShelf", "full_page_shelf_label"), ...highlightedRows(p, t)],
      ]}
    />
  );
}

const DISCOUNT_MODES = ["percent", "price", "both", "percent_price"] as const;

/** The discount badge's modes; a smart shelf has none. */
export interface DiscountModes {
  readonly mode: string;
  readonly focusMode: string | null;
  set(mode: string, focusMode: string | null): void;
}

function discountRows(levels: Levels, t: Translate, discount: DiscountModes) {
  const { mode, focusMode } = discount;
  const named = (value: string) => t(`discount_badge_${value}`);
  const modes = DISCOUNT_MODES.map((value) => ({ value: value as string, label: named(value) }));
  const texts = [t("discount_badge_mode"), t("discount_badge_focus_mode")] as const;
  const back = { backLabel: t("binding_reset") };
  return [
    levels.row(
      "shelf:discountBadgeMode",
      () => (
        <ShDropdownRow
          label={texts[0]}
          menuTitle={texts[0]}
          options={modes}
          value={mode}
          onChange={(v) => discount.set(v, focusMode)}
        />
      ),
      mode !== "percent" && {
        ...back,
        label: texts[0],
        value: named(mode),
        back: () => discount.set("percent", focusMode),
      },
    ),
    levels.row(
      "shelf:discountBadgeFocusMode",
      () => (
        <ShDropdownRow
          label={texts[1]}
          menuTitle={texts[1]}
          options={[{ value: "same", label: t("discount_badge_focus_same") }, ...modes]}
          value={focusMode ?? "same"}
          onChange={(v) => discount.set(mode, v === "same" ? null : v)}
        />
      ),
      focusMode !== null && {
        ...back,
        label: texts[1],
        value: named(focusMode),
        back: () => discount.set(mode, null),
      },
    ),
  ];
}

interface DisplayProps<D> extends Look<D> {
  readonly hidden: Picker;
  readonly discount?: DiscountModes;
  /** The edition's rows, after the one that hides the Refresh card, and the fields they change. */
  readonly place?: ReactNode;
  readonly switches?: readonly ShelfSwitch[];
}

function editionRows<D extends LookDraft>(p: DisplayProps<D>, t: Translate) {
  const { place, switches = [], levels } = p;
  if (!place) return null;
  const held = p.draft as unknown as Record<string, unknown>;
  const told = switches
    .filter(({ field }) => held[field] === true)
    .map(({ field, label }) => ({
      label,
      value: onOff(t, true),
      back: () => p.update((d) => ({ ...d, [field]: false })),
    }));
  return levels.row("shelf:editionSwitches", () => place, told);
}

function hiddenGamesRow<D extends LookDraft>(p: DisplayProps<D>, t: Translate) {
  const ids = p.draft.hiddenAppIds;
  const open = (on: boolean) => {
    p.hidden.setOpen(on);
    if (!on) p.update((d) => ({ ...d, hiddenAppIds: [] }));
  };
  const label = t("edit_hidden_games");
  return p.levels.row(
    "shelf:hiddenAppIds",
    () => <ShToggleRow label={label} checked={p.hidden.open} onChange={open} />,
    p.hidden.open &&
      ids.length > 0 && { label, value: String(ids.length), back: () => open(false) },
  );
}

export function DisplayTab<D extends LookDraft>(p: DisplayProps<D>) {
  const t = useTexts();
  const { flag } = lookRows(p, t, withDisplay);
  const discount = p.draft.hideDiscountBadge ? undefined : p.discount;
  return (
    <>
      {flag("hideShelfTitle", "hide_shelf_title")}
      {flag("hideNewBadge", "hide_new_badge")}
      {flag("hideDiscountBadge", "hide_discount_badge")}
      {discount ? discountRows(p.levels, t, discount) : null}
      {flag("hideGameNames", "hide_game_name")}
      {flag("hideCompatIcons", "hide_compat_icons")}
      {flag("hideStatusLine", "hide_status_line")}
      {flag("hideSeeMore", "hide_see_more_card")}
      {flag("hideInstallIndicator", "hide_install_indicator")}
      {flag("hideRefreshCard", "hide_refresh_card")}
      {editionRows(p, t)}
      {hiddenGamesRow(p, t)}
    </>
  );
}
