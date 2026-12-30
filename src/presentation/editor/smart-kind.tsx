// The smart shelf in the editor: the recipe and its settings, the hours it shows at, its tree and
// what a save writes; over a saved smart filter, only what the smart filter bar saves.
import {
  ShButton,
  ShButtonSet,
  ShChip,
  ShDropdownBox,
  ShDropdownRow,
  ShRow,
  ShSliderRow,
  ShTextField,
  ShToggleRow,
} from "@shelveslabs/ui";
import { type ReactNode, useId, useMemo, useState } from "react";
import type { Condition } from "../../conditions";
import { changedFields } from "../../editor/changed";
import {
  DEFAULT_REFRESH_MINUTES,
  type EditorChoices,
  type ParamControl,
  REFRESH_MINUTES_MAX,
} from "../../editor/choices";
import { reordered } from "../../editor/preview";
import { ruleList } from "../../editor/rules";
import { primarySortKey } from "../../editor/shelf-draft";
import {
  changedParams,
  type HourRange,
  NEW_RANGE,
  type SmartDraft,
  smartFilterPayload,
  smartPatch,
  withRecipe,
  withSmartFilter,
} from "../../editor/smart-draft";
import {
  firstDraft,
  nameNote,
  ShelfOnly,
  smartEditorHeading,
  storeSmartFilter,
} from "../filters/smart-filter";
import { FunnelIcon, SparkleIcon } from "../icons";
import { useTexts } from "../screen";
import { onOff } from "../in-use";
import type { Translate } from "../texts";
import { ConditionEditor } from "./conditions";
import {
  DedupeRow,
  Hint,
  HoldField,
  LimitRows,
  nameOf,
  offersSort,
  pluginSortsOf,
  SavedFilterBar,
  SortField,
  sortOptions,
  toldBaseSort,
} from "./fields";
import {
  always,
  autoTab,
  type Base,
  displayTab,
  type Editing,
  type Kind,
  type KindTab,
  key,
  saveShelf,
  visualTab,
} from "./kind";
import { RuleListEditor, toldRules } from "./rules";

type Doc = Record<string, unknown>;

interface SmartOwn {
  /** The keys the recipe takes. */
  readonly paramKeys: readonly string[];
  /** How many times a save was refused for an empty name. */
  readonly refused: number;
  refuse(): void;
}

type SmartEditing = Editing<SmartDraft, SmartOwn>;

const DAYS = [0, 1, 2, 3, 4, 5, 6];
// The windows of the time of day recipe, as it reads them.
const TIME_OF_DAY: readonly { start: number; end: number; recipe: string }[] = [
  { start: 5, end: 12, recipe: "quick_play" },
  { start: 12, end: 18, recipe: "deck_picks" },
  { start: 18, end: 5, recipe: "rediscover" },
];

const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
const digits = (text: string) => text.replace(/[^0-9]/g, "");
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const manualOf = (draft: SmartDraft) => primarySortKey(draft.sort) === "manual";
/** A smart shelf, not a saved smart filter. */
const ofShelf = (e: { opening: { savedFilter?: string } }) => e.opening.savedFilter === undefined;

function Hours(p: {
  range: HourRange;
  onChange: (r: HourRange) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const t = useTexts();
  const options = Array.from({ length: 24 }, (_, h) => ({ value: h, label: hour(h) }));
  return (
    <ShRow
      label={`${hour(p.range.start)} → ${hour(p.range.end)}`}
      line="none"
      after={
        <>
          <ShDropdownBox
            options={options}
            value={p.range.start}
            menuTitle={hour(p.range.start)}
            width={110}
            onChange={(start) => p.onChange({ ...p.range, start })}
          />
          <ShDropdownBox
            options={options}
            value={p.range.end}
            menuTitle={hour(p.range.end)}
            width={110}
            onChange={(end) => p.onChange({ ...p.range, end })}
          />
          <ShButton
            shape="square"
            ariaLabel={t("smart_composite_remove")}
            disabled={!p.canRemove}
            onActivate={p.onRemove}
          >
            ✕
          </ShButton>
        </>
      }
    />
  );
}

function Ranges(p: { ranges: readonly HourRange[]; onChange: (ranges: HourRange[]) => void }) {
  const t = useTexts();
  return (
    <>
      {p.ranges.map((range, i) => (
        <Hours
          key={i}
          range={range}
          canRemove={p.ranges.length > 1}
          onChange={(next) => p.onChange(p.ranges.map((r, at) => (at === i ? next : r)))}
          onRemove={() => p.onChange(p.ranges.filter((_, at) => at !== i))}
        />
      ))}
      <ShButtonSet fill>
        <ShButton onActivate={() => p.onChange([...p.ranges, { ...NEW_RANGE }])}>
          {`+ ${t("smart_visible_hours_add")}`}
        </ShButton>
      </ShButtonSet>
    </>
  );
}

function Days(p: { on: (day: number) => boolean; toggle: (day: number) => void }) {
  const t = useTexts();
  return (
    <ShButtonSet fill>
      {DAYS.map((day) => (
        <ShButton key={day} onActivate={() => p.toggle(day)}>
          {`${p.on(day) ? "✓" : "·"} ${t(`smart_visible_day_${day}`)}`}
        </ShButton>
      ))}
    </ShButtonSet>
  );
}

/** A number typed as digits, kept in its range when the field is left. */
function DigitsRow(p: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  fallback: number;
  onChange: (n: number) => void;
  description?: string;
}) {
  const id = useId();
  const [text, setText] = useState(String(p.value));
  return (
    <ShRow
      label={p.label}
      description={p.description}
      line="thick"
      after={
        <>
          <ShTextField
            id={id}
            inline
            label={p.label}
            width={140}
            value={text}
            onChange={(raw) => {
              const typed = digits(raw);
              setText(typed);
              if (typed !== "")
                p.onChange(clamp(Number.parseInt(typed, 10) || p.fallback, p.min, p.max));
            }}
            onSubmit={() => {
              const n = Number.parseInt(text, 10);
              const kept = Number.isFinite(n) ? clamp(n, p.min, p.max) : p.fallback;
              setText(String(kept));
              p.onChange(kept);
            }}
          />
          {p.unit ? <span className="ds-editor-unit">{p.unit}</span> : null}
        </>
      }
    />
  );
}

/** A recipe in the user's language; a saved one nothing registers, named as unavailable. */
function recipeName(t: Translate, choices: EditorChoices, id: string) {
  const found = choices.recipes().find((r) => r.id === id);
  if (found) return nameOf(t, found.label, id);
  return choices.isOfficialRecipe(id)
    ? t(`smart_template_${id}`)
    : t("filter_type_unavailable", { type: id });
}

// A saved recipe nothing offers stays on offer.
function offeredRecipes(choices: EditorChoices, mode: string) {
  const ids = choices.recipes().map((r) => r.id);
  const kept = mode && !ids.includes(mode) && !choices.isOfficialRecipe(mode);
  return kept ? [...ids, mode] : ids;
}

function RecipeRow({ e }: { e: SmartEditing }) {
  const { t, update } = e;
  const { choices } = e.screen.facade;
  return e.levels.row(
    "shelf:recipe",
    () => (
      <ShDropdownRow
        label={t("smart_mode")}
        menuTitle={t("smart_mode")}
        options={offeredRecipes(choices, e.draft.mode).map((id) => ({
          value: id,
          label: recipeName(t, choices, id),
        }))}
        value={e.draft.mode}
        onChange={(mode) => update((d) => withRecipe(d, mode, choices))}
      />
    ),
    { label: t("smart_mode"), value: recipeName(t, choices, e.draft.mode) },
  );
}

/** The other recipes the shelf joins to its own. */
function Combined({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const { choices } = e.screen.facade;
  const names = draft.compositeModes.map((mode) => recipeName(t, choices, mode)).join(", ");
  return e.levels.row(
    "shelf:combinedRecipes",
    () => <CombinedModes e={e} />,
    draft.compositeModes.length > 0 && {
      label: t("smart_composite_label"),
      value: names,
      back: () => update((d) => ({ ...d, compositeModes: [] })),
      backLabel: t("remove"),
    },
  );
}

function CombinedModes({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const { choices } = e.screen.facade;
  const addable = choices
    .recipes()
    .filter((r) => r.id !== draft.mode && !draft.compositeModes.includes(r.id));
  return (
    <>
      <ShDropdownRow
        label={t("smart_composite_label")}
        description={t("smart_composite_desc")}
        menuTitle={t("smart_composite_label")}
        options={[
          { value: "union", label: t("smart_composite_union") },
          { value: "intersection", label: t("smart_composite_intersection") },
        ]}
        value={draft.compositeCombine}
        onChange={(v) =>
          update((d) => ({
            ...d,
            compositeCombine: v === "intersection" ? "intersection" : "union",
          }))
        }
      />
      {draft.compositeModes.length > 0 ? (
        <ShButtonSet>
          {draft.compositeModes.map((mode) => (
            <ShChip
              key={mode}
              label={`${recipeName(t, choices, mode)} ✕`}
              onActivate={() =>
                update((d) => ({
                  ...d,
                  compositeModes: d.compositeModes.filter((m) => m !== mode),
                }))
              }
            />
          ))}
        </ShButtonSet>
      ) : null}
      {draft.compositeModes.length < 4 ? (
        <ShDropdownRow
          label={t("smart_composite_add")}
          menuTitle={t("smart_composite_add")}
          options={[
            { value: "", label: t("smart_composite_add") },
            ...addable.map((r) => ({ value: r.id, label: recipeName(t, choices, r.id) })),
          ]}
          value=""
          onChange={(mode) => {
            if (mode) update((d) => ({ ...d, compositeModes: [...d.compositeModes, mode] }));
          }}
        />
      ) : null}
    </>
  );
}

const firstKey = <T,>(value: T | readonly T[]) => (Array.isArray(value) ? value[0] : (value as T));

function BaseOrder({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  if (!manualOf(draft)) return null;
  const options = sortOptions(
    t,
    pluginSortsOf(e.screen, t),
    (k) => k.id !== "manual" && k.id !== "random" && !k.online,
  );
  const set = (sort: string, reverse: boolean) =>
    update((d) => ({ ...d, manualBaseSort: sort, manualBaseSortReverse: reverse }));
  return e.levels.row(
    "shelf:manualOrder",
    () => (
      <SortField
        label={t("manual_base_sort")}
        options={options}
        sort={draft.manualBaseSort}
        reverse={draft.manualBaseSortReverse}
        onSort={(next) =>
          update((d) => ({ ...d, manualBaseSort: firstKey(next) ?? "alphabetical" }))
        }
        onReverse={(next) => update((d) => ({ ...d, manualBaseSortReverse: !!firstKey(next) }))}
      />
    ),
    toldBaseSort(t, options, draft.manualBaseSort, draft.manualBaseSortReverse, () =>
      set("alphabetical", false),
    ),
  );
}

function RefreshInterval({ e }: { e: SmartEditing }) {
  const { t, update } = e;
  const minutes = e.draft.refreshIntervalMinutes;
  const set = (n: number) => update((d) => ({ ...d, refreshIntervalMinutes: n }));
  const label = t("smart_refresh_interval");
  const unit = t("smart_unit_min");
  return e.levels.row(
    "shelf:refreshInterval",
    () => (
      <DigitsRow
        label={label}
        description={t("smart_refresh_interval_desc")}
        unit={unit}
        value={minutes}
        min={1}
        max={REFRESH_MINUTES_MAX}
        fallback={DEFAULT_REFRESH_MINUTES}
        onChange={set}
      />
    ),
    minutes !== DEFAULT_REFRESH_MINUTES && {
      label,
      value: `${minutes} ${unit}`,
      back: () => set(DEFAULT_REFRESH_MINUTES),
      backLabel: t("binding_reset"),
    },
  );
}

function SmartSourceTab({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const shelf = ofShelf(e);
  return (
    <>
      <RecipeRow e={e} />
      <ShelfOnly when={shelf}>
        <Combined e={e} />
        <SavedFilterBar
          list="savedSmartFilters"
          current={() => smartFilterPayload(draft, e.own.paramKeys, e.screen.facade.choices)}
          onApply={(found) => update((d) => withSmartFilter(d, found, e.screen.facade.choices))}
        />
        <DedupeRow
          levels={e.levels}
          on={draft.dedupeByExactName}
          onChange={(v) => update((d) => ({ ...d, dedupeByExactName: v }))}
        />
      </ShelfOnly>
      <LimitRows
        draft={draft}
        line="thick"
        limitOnly={!shelf}
        onChange={(next) => update((d) => ({ ...d, ...next }))}
      />
      <SortField
        label={t("smart_sort_override")}
        options={sortOptions(
          t,
          pluginSortsOf(e.screen, t),
          (k) => !k.online && offersSort(e.levels, draft.sort, k.id),
        )}
        sort={draft.sort}
        reverse={draft.sortReverse}
        onSort={(next) => update((d) => ({ ...d, sort: next }))}
        onReverse={(next) => update((d) => ({ ...d, sortReverse: next }))}
        chain
      />
      <ShelfOnly when={shelf}>
        <HoldField
          sort={draft.sort}
          hours={draft.randomHoldHours}
          onChange={(hours) => update((d) => ({ ...d, randomHoldHours: hours }))}
        />
      </ShelfOnly>
      <ShelfOnly when={shelf}>
        <BaseOrder e={e} />
      </ShelfOnly>
      <ShelfOnly when={shelf}>
        <RefreshInterval e={e} />
      </ShelfOnly>
    </>
  );
}

type ParamRow = (p: {
  t: Translate;
  control: ParamControl;
  label: string;
  unit: string;
  value: number;
  set: (n: number) => void;
}) => ReactNode;

const PARAM_ROWS: Readonly<Record<"list" | "text" | "slider", ParamRow>> = {
  list: (p) => (
    <ShDropdownRow
      label={p.label}
      menuTitle={p.label}
      line="thick"
      options={(p.control.options ?? []).map((o) => ({
        value: o.value,
        label: nameOf(p.t, o.label),
      }))}
      value={p.value}
      onChange={p.set}
    />
  ),
  text: (p) => (
    <DigitsRow
      label={p.label}
      unit={p.unit}
      value={p.value}
      min={p.control.min}
      max={p.control.max}
      fallback={p.control.min}
      onChange={p.set}
    />
  ),
  slider: (p) => (
    <ShSliderRow
      label={p.label}
      value={p.value}
      min={p.control.min}
      max={p.control.max}
      step={p.control.step}
      line="thick"
      formatValue={(v) => (p.unit ? `${v} ${p.unit}` : String(v))}
      onChange={p.set}
    />
  ),
};

function rowOf(control: ParamControl): keyof typeof PARAM_ROWS {
  if (control.kind === "list" && control.options) return "list";
  return control.kind === "text" ? "text" : "slider";
}

function paramText(t: Translate, control: ParamControl, value: number, unit: string): string {
  const named = control.options?.find((o) => o.value === value);
  return named ? nameOf(t, named.label) : `${value} ${unit}`.trim();
}

/** One control per recipe parameter: a list, a digits field or a slider, each with its unit. */
function Param({ e, name }: { e: SmartEditing; name: string }) {
  const { t, draft, update } = e;
  const control = e.screen.facade.choices.paramControl(draft.mode, name);
  if (!control) return null;
  const Row = PARAM_ROWS[rowOf(control)];
  const first = e.screen.facade.choices.recipeDefaults(draft.mode)[name] ?? 0;
  const value = draft.smartParams[name] ?? 0;
  const label = nameOf(t, control.label);
  const unit = control.unit ? nameOf(t, control.unit) : "";
  const set = (n: number) =>
    update((d) => ({ ...d, smartParams: { ...d.smartParams, [name]: n } }));
  return e.levels.row(
    "shelf:recipe",
    () => <Row t={t} control={control} label={label} unit={unit} value={value} set={set} />,
    value !== first && {
      label,
      value: paramText(t, control, value, unit),
      back: () => set(first),
      backLabel: t("binding_reset"),
    },
  );
}

function TimeOfDayInfo({ e }: { e: SmartEditing }) {
  const { t } = e;
  if (e.shelf.mode !== "time_of_day") return null;
  const windows = TIME_OF_DAY.map(
    (w) =>
      `${String(w.start).padStart(2, "0")}–${String(w.end).padStart(2, "0")} → ${t(`smart_template_${w.recipe}`)}`,
  );
  return <ShRow label={t("smart_time_of_day_info_label")} description={windows.join("  ·  ")} />;
}

function NoDays({ draft }: { draft: SmartDraft }) {
  const t = useTexts();
  if (draft.visibleDaysOfWeek.length > 0) return null;
  return <Hint strong>{t("smart_visible_days_empty_warning")}</Hint>;
}

const toggledDay = (days: readonly number[], day: number) =>
  days.includes(day) ? days.filter((x) => x !== day) : [...days, day].sort();

function DefaultHours({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  if (!draft.visibleHoursEnabled) return null;
  return (
    <>
      <Hint strong>{t("smart_schedule_default_hours")}</Hint>
      <Ranges
        ranges={draft.defaultHours}
        onChange={(defaultHours) => update((d) => ({ ...d, defaultHours }))}
      />
    </>
  );
}

const rangesText = (ranges: readonly HourRange[]) =>
  ranges.map((r) => `${hour(r.start)}–${hour(r.end)}`).join(", ");

function AllowOverrides({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  if (!draft.visibleHoursEnabled) return null;
  const allow = (on: boolean) => {
    update((d) => ({ ...d, allowDayOverrides: on, dayOverrides: on ? d.dayOverrides : {} }));
    if (!on && e.tab === "overrides") e.setTab("smart_filters");
  };
  const days = Object.entries(draft.dayOverrides).map(
    ([day, ranges]) => `${t(`smart_visible_day_${day}`)} ${rangesText(ranges)}`,
  );
  return e.levels.row(
    "shelf:dayHours",
    () => (
      <ShToggleRow
        label={t("smart_allow_day_overrides")}
        description={t("smart_allow_day_overrides_desc")}
        checked={draft.allowDayOverrides}
        onChange={allow}
      />
    ),
    draft.allowDayOverrides && {
      label: t("smart_allow_day_overrides"),
      value: days.join(", ") || onOff(t, true),
      back: () => allow(false),
    },
  );
}

function HoursRows({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const restrict = (on: boolean) => update((d) => ({ ...d, visibleHoursEnabled: on }));
  const label = t("smart_visible_hours_label");
  return e.levels.row(
    "shelf:hours",
    () => (
      <>
        <ShToggleRow
          label={label}
          description={t("smart_visible_hours_desc")}
          checked={draft.visibleHoursEnabled}
          onChange={restrict}
        />
        <DefaultHours e={e} />
      </>
    ),
    draft.visibleHoursEnabled && {
      label,
      value: rangesText(draft.defaultHours),
      back: () => restrict(false),
    },
  );
}

const daysText = (t: Translate, days: readonly number[]) =>
  days.map((d) => t(`smart_visible_day_${d}`)).join(", ") || t("profile_none_option");

function DaysRows({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const days = draft.visibleDaysOfWeek;
  const show = (next: number[]) => update((d) => ({ ...d, visibleDaysOfWeek: next }));
  const label = t("smart_visible_days_label");
  return e.levels.row(
    "shelf:days",
    () => (
      <>
        <ShRow label={label} line="none" />
        <NoDays draft={draft} />
        <Days on={(day) => days.includes(day)} toggle={(day) => show(toggledDay(days, day))} />
      </>
    ),
    days.length < DAYS.length && {
      label,
      value: daysText(t, days),
      back: () => show([...DAYS]),
      backLabel: t("binding_reset"),
    },
  );
}

function VisibilityRules({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  return e.levels.row(
    "shelf:visibility",
    () => (
      <>
        <ShRow label={t("visibility_rules_label")} description={t("visibility_rules_desc")} />
        <RuleListEditor
          value={draft.visibility}
          onChange={(visibility) => update((d) => ({ ...d, visibility }))}
          prefix="vis"
        />
      </>
    ),
    toldRules(t, "visibility_rules_label", draft.visibility, () =>
      update((d) => ({ ...d, visibility: undefined })),
    ),
  );
}

function SmartTab({ e }: { e: SmartEditing }) {
  return (
    <>
      {e.levels.shows("shelf:recipe") ? <TimeOfDayInfo e={e} /> : null}
      {e.own.paramKeys.map((name) => (
        <Param key={name} e={e} name={name} />
      ))}
      <HoursRows e={e} />
      <DaysRows e={e} />
      <AllowOverrides e={e} />
      <ShelfOnly when={ofShelf(e)}>
        <VisibilityRules e={e} />
      </ShelfOnly>
    </>
  );
}

/** What the Overrides tab says is set besides the days' own ranges. */
function configured(t: Translate, draft: SmartDraft): string[] {
  const lines: string[] = [];
  const days = draft.visibleDaysOfWeek;
  if (days.length > 0 && days.length < 7)
    lines.push(
      `${t("smart_visible_days_label")}: ${days.map((d) => t(`smart_visible_day_${d}`)).join(", ")}`,
    );
  if (draft.visibleHoursEnabled && draft.defaultHours.length > 0)
    lines.push(`${t("smart_schedule_default_hours")}: ${rangesText(draft.defaultHours)}`);
  return lines;
}

function toggledOverride(overrides: SmartDraft["dayOverrides"], day: number) {
  const next = { ...overrides };
  if (next[String(day)]) delete next[String(day)];
  else next[String(day)] = [{ ...NEW_RANGE }];
  return next;
}

function OverridesTab({ e }: { e: SmartEditing }) {
  const { t, draft, update } = e;
  const lines = configured(t, draft);
  return (
    <>
      {lines.length > 0 ? (
        <ShRow label={t("smart_overrides_info_label")} description={lines.join("  ·  ")} />
      ) : null}
      <NoDays draft={draft} />
      <Hint strong>{t("smart_schedule_day_overrides")}</Hint>
      <Days
        on={(day) => draft.dayOverrides[String(day)] !== undefined}
        toggle={(day) =>
          update((d) => ({ ...d, dayOverrides: toggledOverride(d.dayOverrides, day) }))
        }
      />
      {DAYS.filter((day) => draft.dayOverrides[String(day)]).map((day) => (
        <div key={day} className="ds-editor-area ds-editor-area--divided">
          <Hint>{t(`smart_visible_day_${day}`)}</Hint>
          <Ranges
            ranges={draft.dayOverrides[String(day)] ?? []}
            onChange={(ranges) =>
              update((d) => ({ ...d, dayOverrides: { ...d.dayOverrides, [String(day)]: ranges } }))
            }
          />
        </div>
      ))}
    </>
  );
}

function ExtraTab({ e }: { e: SmartEditing }) {
  const { draft, update } = e;
  return (
    <>
      <SavedFilterBar
        list="savedFilters"
        current={() => ({ condition: draft.condition })}
        onApply={(found) =>
          update((d) => ({ ...d, condition: found.condition as Condition | undefined }))
        }
      />
      <ConditionEditor
        tree={draft.condition}
        onChange={(tree) => update((d) => ({ ...d, condition: tree }))}
      />
    </>
  );
}

const shelfOnly = (tab: KindTab<SmartDraft, SmartOwn>): KindTab<SmartDraft, SmartOwn> => ({
  ...tab,
  shows: ofShelf,
});

// The tab holds something at its first level, and below it only the lines of what the draft uses.
const showsSmartTab = ({ draft, levels, own, screen }: SmartEditing) =>
  levels.shows("shelf:recipe") ||
  draft.visibleHoursEnabled ||
  draft.visibleDaysOfWeek.length < DAYS.length ||
  ruleList(draft.visibility).rules.length > 0 ||
  Object.keys(changedParams(draft, own.paramKeys, screen.facade.choices)).length > 0;

const SMART_TABS: readonly KindTab<SmartDraft, SmartOwn>[] = [
  {
    id: "source",
    label: key("edit_tab_source"),
    shows: always,
    content: (e) => <SmartSourceTab e={e} />,
  },
  {
    id: "smart_filters",
    label: key("edit_tab_smart_short"),
    icon: <SparkleIcon />,
    shows: showsSmartTab,
    content: (e) => <SmartTab e={e} />,
  },
  {
    id: "overrides",
    label: key("edit_tab_overrides"),
    shows: (e) => e.draft.allowDayOverrides && e.levels.shows("shelf:dayHours"),
    content: (e) => <OverridesTab e={e} />,
  },
  {
    id: "filters",
    label: key("edit_tab_additional_filters"),
    icon: <FunnelIcon />,
    shows: always,
    content: (e) => <ExtraTab e={e} />,
  },
  shelfOnly(visualTab()),
  shelfOnly(displayTab(true)),
  shelfOnly(autoTab()),
];

function useSmartOwn(base: Base<SmartDraft>): SmartOwn {
  const { choices } = base.screen.facade;
  const { mode } = base.draft;
  const saved = base.shelf.smartParams as Record<string, number> | undefined;
  const [refused, setRefused] = useState(0);
  const paramKeys = useMemo(() => choices.recipeParams(mode, saved), [choices, mode, saved]);
  return { paramKeys, refused, refuse: () => setRefused((n) => n + 1) };
}

/** Writes the saved smart filter; an empty name is refused and said under the title field. */
function saveFilter(e: SmartEditing) {
  const payload = smartFilterPayload(e.draft, e.own.paramKeys, e.screen.facade.choices);
  if (storeSmartFilter(e.screen, e.opening.savedFilter ?? "", e.draft.title, payload)) e.close();
  else e.own.refuse();
}

const smartSource = (draft: SmartDraft): Doc => ({
  type: "smart",
  mode: draft.mode,
  ...(draft.compositeModes.length
    ? { compositeModes: draft.compositeModes, compositeCombine: draft.compositeCombine }
    : {}),
});

export const SMART_KIND: Kind<SmartDraft, SmartOwn> = {
  smart: true,
  tabs: SMART_TABS,
  first: (shelf, opening, facade) => firstDraft(shelf, opening, facade.choices),
  useOwn: useSmartOwn,
  patch: (b, own) =>
    smartPatch(
      b.draft,
      b.shelf,
      {
        manual: manualOf(b.draft),
        highlightPickerOpen: b.pickers.highlight.open,
        hiddenPickerOpen: b.pickers.hidden.open,
        paramKeys: own.paramKeys,
      },
      b.screen.facade.choices,
    ),
  changes: (_stored, now, opened) =>
    changedFields(now.patch, opened.patch, [["mode", "smartParams"]]),
  manual: manualOf,
  empty: () => false,
  unfinished: () => false,
  drawn: (draft) => ({ source: smartSource(draft), sort: draft.sort }),
  reorder: (draft, next) => ({ ...draft, manualOrder: reordered(next, []).manualOrder }),
  heading: (e) => smartEditorHeading(e.t, e.opening.savedFilter, String(e.shelf.title ?? "")),
  titleNote: (e) => nameNote(e.t, e.own.refused),
  save: (e) => (ofShelf(e) ? saveShelf(e, "addSmart") : saveFilter(e)),
  usePreview: (_e, row) => row,
  focusCard: () => undefined,
};
