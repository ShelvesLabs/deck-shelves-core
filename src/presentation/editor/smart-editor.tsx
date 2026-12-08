// The smart shelf editor: the recipe and its settings, the hours it shows at, its tree, its look and
// what a save writes.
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
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import type { Condition } from "../../conditions";
import {
  DEFAULT_REFRESH_MINUTES,
  REFRESH_MINUTES_MAX,
  SHELF_LIMIT_MAX,
} from "../../editor/choices";
import { reordered } from "../../editor/preview";
import { primarySortKey } from "../../editor/shelf-draft";
import {
  type HourRange,
  NEW_RANGE,
  type SmartDraft,
  smartDraft,
  smartFilterPayload,
  smartPatch,
  withRecipe,
  withSmartFilter,
} from "../../editor/smart-draft";
import { EyeIcon, FunnelIcon, SparkleIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { ConditionEditor } from "./conditions";
import { Hint, HoldField, nameOf, SavedFilterBar, SortField } from "./fields";
import { AutoTab, RuleListEditor } from "./rules";
import { EditorFrame, type EditorTab } from "./frame";
import { DisplayTab, type Update, VisualTab } from "./look-tabs";
import { EditorPreview, useDraftResult } from "./preview";
import type { EditorOpening } from "./shelf-editor";
import { sortOptions } from "./shelf-editor";

type Doc = Record<string, unknown>;

const TABS = ["source", "smart_filters", "overrides", "filters", "visual", "display", "behavior"];
const DAYS = [0, 1, 2, 3, 4, 5, 6];
// The windows of the time of day recipe, as it reads them.
const TIME_OF_DAY: readonly { start: number; end: number; recipe: string }[] = [
  { start: 5, end: 12, recipe: "quick_play" },
  { start: 12, end: 18, recipe: "deck_picks" },
  { start: 18, end: 5, recipe: "rediscover" },
];

export function openSmartEditor(screen: Screen, shelf: Doc, opening: EditorOpening): void {
  screen.open((close) => <SmartEditor shelf={shelf} opening={opening} close={close} />);
}

const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
const digits = (text: string) => text.replace(/[^0-9]/g, "");
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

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

function SmartEditor({
  shelf,
  opening,
  close,
}: {
  shelf: Doc;
  opening: EditorOpening;
  close: () => void;
}) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  useReading(facade.document);
  const { choices } = facade;
  const [draft, setDraft] = useState<SmartDraft>(() => smartDraft(shelf, choices));
  const update: Update<SmartDraft> = (change) => setDraft(change);
  const [tab, setTab] = useState(() =>
    opening.tab && TABS.includes(opening.tab) ? opening.tab : "source",
  );
  const [highlightOpen, setHighlightOpen] = useState(
    Array.isArray(shelf.highlightedAppIds) && shelf.highlightedAppIds.length > 0,
  );
  const [hiddenOpen, setHiddenOpen] = useState(
    Array.isArray(shelf.hiddenAppIds) && shelf.hiddenAppIds.length > 0,
  );
  const [pattern, setPattern] = useState<"odd" | "even" | null>(null);
  const beforePattern = useRef<readonly number[] | null>(null);
  const paramKeys = useMemo(
    () => choices.recipeParams(draft.mode, shelf.smartParams as Record<string, number> | undefined),
    [choices, draft.mode, shelf.smartParams],
  );
  const manual = primarySortKey(draft.sort) === "manual";
  const patch = smartPatch(
    draft,
    shelf,
    { manual, highlightPickerOpen: highlightOpen, hiddenPickerOpen: hiddenOpen, paramKeys },
    choices,
  );
  const saved = { ...shelf, ...patch };
  const result = useDraftResult({
    saved,
    smart: true,
    limit: draft.limit,
    manual,
    manualOrder: draft.manualOrder,
    hiddenPickerOpen: hiddenOpen,
  });

  const recipes = choices.recipes();
  const recipeName = (id: string) => {
    const found = recipes.find((r) => r.id === id);
    if (found) return nameOf(t, found.label, id);
    return choices.isOfficialRecipe(id)
      ? t(`smart_template_${id}`)
      : t("filter_type_unavailable", { type: id });
  };
  const recipeIds = recipes.map((r) => r.id);
  // A saved recipe nothing offers stays, named as unavailable.
  const offered =
    draft.mode && !recipeIds.includes(draft.mode) && !choices.isOfficialRecipe(draft.mode)
      ? [...recipeIds, draft.mode]
      : recipeIds;
  const pluginSorts = choices
    .pluginSorts()
    .map((s) => ({ id: s.id, label: nameOf(t, s.label, s.id) }));
  const sorts = sortOptions(t, pluginSorts, (k) => !k.online);
  const baseSorts = sortOptions(
    t,
    pluginSorts,
    (k) => k.id !== "manual" && k.id !== "random" && !k.online,
  );

  const save = () => {
    close();
    if (opening.mode === "create") {
      void facade.commands.addSmart({ ...shelf, ...patch }).then((row) => {
        if (row) toast(screen, "success", t("toast_shelf_created"), "shelves");
      });
      return;
    }
    void facade.commands.change(String(shelf.id), patch).then(() => {
      toast(screen, "success", t("toast_shelf_saved"), "shelves");
    });
  };

  const combineOptions = [
    { value: "union", label: t("smart_composite_union") },
    { value: "intersection", label: t("smart_composite_intersection") },
  ];
  const addable = recipes.filter(
    (r) => r.id !== draft.mode && !draft.compositeModes.includes(r.id),
  );
  const sourceTab = (
    <>
      <ShDropdownRow
        label={t("smart_mode")}
        menuTitle={t("smart_mode")}
        options={offered.map((id) => ({ value: id, label: recipeName(id) }))}
        value={draft.mode}
        onChange={(mode) => update((d) => withRecipe(d, mode, choices))}
      />
      <ShDropdownRow
        label={t("smart_composite_label")}
        description={t("smart_composite_desc")}
        menuTitle={t("smart_composite_label")}
        options={combineOptions}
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
              label={`${recipeName(mode)} ✕`}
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
            ...addable.map((r) => ({ value: r.id, label: recipeName(r.id) })),
          ]}
          value=""
          onChange={(mode) => {
            if (mode) update((d) => ({ ...d, compositeModes: [...d.compositeModes, mode] }));
          }}
        />
      ) : null}
      <SavedFilterBar
        list="savedSmartFilters"
        current={() => smartFilterPayload(draft, paramKeys, choices)}
        onApply={(found) => update((d) => withSmartFilter(d, found, choices))}
      />
      <ShToggleRow
        label={t("edit_dedupe_by_name")}
        checked={draft.dedupeByExactName}
        onChange={(v) => update((d) => ({ ...d, dedupeByExactName: v }))}
      />
      <ShSliderRow
        label={t("limit")}
        value={draft.limit}
        min={1}
        max={SHELF_LIMIT_MAX}
        step={1}
        line="thick"
        onChange={(v) => update((d) => ({ ...d, limit: v }))}
      />
      <SortField
        label={t("smart_sort_override")}
        options={sorts}
        sort={draft.sort}
        reverse={draft.sortReverse}
        onSort={(next) => update((d) => ({ ...d, sort: next }))}
        onReverse={(next) => update((d) => ({ ...d, sortReverse: next }))}
        chain
      />
      <HoldField
        sort={draft.sort}
        hours={draft.randomHoldHours}
        onChange={(hours) => update((d) => ({ ...d, randomHoldHours: hours }))}
      />
      {manual ? (
        <SortField
          label={t("manual_base_sort")}
          options={baseSorts}
          sort={draft.manualBaseSort}
          reverse={draft.manualBaseSortReverse}
          onSort={(next) =>
            update((d) => ({
              ...d,
              manualBaseSort: Array.isArray(next) ? (next[0] ?? "alphabetical") : next,
            }))
          }
          onReverse={(next) =>
            update((d) => ({ ...d, manualBaseSortReverse: Array.isArray(next) ? !!next[0] : next }))
          }
        />
      ) : null}
      <DigitsRow
        label={t("smart_refresh_interval")}
        description={t("smart_refresh_interval_desc")}
        unit={t("smart_unit_min")}
        value={draft.refreshIntervalMinutes}
        min={1}
        max={REFRESH_MINUTES_MAX}
        fallback={DEFAULT_REFRESH_MINUTES}
        onChange={(n) => update((d) => ({ ...d, refreshIntervalMinutes: n }))}
      />
    </>
  );

  const param = (key: string): ReactNode => {
    const control = choices.paramControl(draft.mode, key);
    if (!control) return null;
    const label = nameOf(t, control.label);
    const unit = control.unit ? nameOf(t, control.unit) : "";
    const value = draft.smartParams[key] ?? 0;
    const set = (n: number) =>
      update((d) => ({ ...d, smartParams: { ...d.smartParams, [key]: n } }));
    if (control.kind === "list" && control.options)
      return (
        <ShDropdownRow
          key={key}
          label={label}
          menuTitle={label}
          line="thick"
          options={control.options.map((o) => ({ value: o.value, label: nameOf(t, o.label) }))}
          value={value}
          onChange={set}
        />
      );
    if (control.kind === "text")
      return (
        <DigitsRow
          key={key}
          label={label}
          unit={unit}
          value={value}
          min={control.min}
          max={control.max}
          fallback={control.min}
          onChange={set}
        />
      );
    return (
      <ShSliderRow
        key={key}
        label={label}
        value={value}
        min={control.min}
        max={control.max}
        step={control.step}
        line="thick"
        formatValue={(v) => (unit ? `${v} ${unit}` : String(v))}
        onChange={set}
      />
    );
  };
  const toggleDay = (day: number) =>
    update((d) => ({
      ...d,
      visibleDaysOfWeek: d.visibleDaysOfWeek.includes(day)
        ? d.visibleDaysOfWeek.filter((x) => x !== day)
        : [...d.visibleDaysOfWeek, day].sort(),
    }));
  const noDays =
    draft.visibleDaysOfWeek.length === 0 ? (
      <Hint strong>{t("smart_visible_days_empty_warning")}</Hint>
    ) : null;
  const smartTab = (
    <>
      {shelf.mode === "time_of_day" ? (
        <ShRow
          label={t("smart_time_of_day_info_label")}
          description={TIME_OF_DAY.map(
            (w) =>
              `${String(w.start).padStart(2, "0")}–${String(w.end).padStart(2, "0")} → ${t(`smart_template_${w.recipe}`)}`,
          ).join("  ·  ")}
        />
      ) : null}
      {paramKeys.map(param)}
      <ShToggleRow
        label={t("smart_visible_hours_label")}
        description={t("smart_visible_hours_desc")}
        checked={draft.visibleHoursEnabled}
        onChange={(v) => update((d) => ({ ...d, visibleHoursEnabled: v }))}
      />
      {draft.visibleHoursEnabled ? (
        <>
          <Hint strong>{t("smart_schedule_default_hours")}</Hint>
          <Ranges
            ranges={draft.defaultHours}
            onChange={(defaultHours) => update((d) => ({ ...d, defaultHours }))}
          />
        </>
      ) : null}
      <ShRow label={t("smart_visible_days_label")} line="none" />
      {noDays}
      <Days on={(day) => draft.visibleDaysOfWeek.includes(day)} toggle={toggleDay} />
      {draft.visibleHoursEnabled ? (
        <ShToggleRow
          label={t("smart_allow_day_overrides")}
          description={t("smart_allow_day_overrides_desc")}
          checked={draft.allowDayOverrides}
          onChange={(v) => {
            update((d) => ({ ...d, allowDayOverrides: v, dayOverrides: v ? d.dayOverrides : {} }));
            if (!v && tab === "overrides") setTab("smart_filters");
          }}
        />
      ) : null}
      <ShRow label={t("visibility_rules_label")} description={t("visibility_rules_desc")} />
      <RuleListEditor
        value={draft.visibility}
        onChange={(visibility) => update((d) => ({ ...d, visibility }))}
        prefix="vis"
      />
    </>
  );

  const configured: string[] = [];
  if (draft.visibleDaysOfWeek.length > 0 && draft.visibleDaysOfWeek.length < 7)
    configured.push(
      `${t("smart_visible_days_label")}: ${draft.visibleDaysOfWeek.map((d) => t(`smart_visible_day_${d}`)).join(", ")}`,
    );
  if (draft.visibleHoursEnabled && draft.defaultHours.length > 0)
    configured.push(
      `${t("smart_schedule_default_hours")}: ${draft.defaultHours.map((r) => `${hour(r.start)}–${hour(r.end)}`).join(", ")}`,
    );
  const overridesTab = (
    <>
      {configured.length > 0 ? (
        <ShRow label={t("smart_overrides_info_label")} description={configured.join("  ·  ")} />
      ) : null}
      {noDays}
      <Hint strong>{t("smart_schedule_day_overrides")}</Hint>
      <Days
        on={(day) => draft.dayOverrides[String(day)] !== undefined}
        toggle={(day) =>
          update((d) => {
            const next = { ...d.dayOverrides };
            if (next[String(day)]) delete next[String(day)];
            else next[String(day)] = [{ ...NEW_RANGE }];
            return { ...d, dayOverrides: next };
          })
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

  const editorTabs: EditorTab[] = [
    { id: "source", label: t("edit_tab_source"), content: sourceTab },
    {
      id: "smart_filters",
      label: t("edit_tab_smart_short"),
      icon: <SparkleIcon />,
      content: smartTab,
    },
    ...(draft.allowDayOverrides
      ? [{ id: "overrides", label: t("edit_tab_overrides"), content: overridesTab }]
      : []),
    {
      id: "filters",
      label: t("edit_tab_additional_filters"),
      icon: <FunnelIcon />,
      content: (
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
      ),
    },
    {
      id: "visual",
      label: t("edit_tab_visual"),
      content: (
        <VisualTab
          draft={draft}
          update={update}
          highlight={{ open: highlightOpen, setOpen: setHighlightOpen }}
          pattern={{
            mode: pattern,
            order: result.resolved,
            before: beforePattern,
            set: (mode, picks) => {
              setPattern(mode);
              update((d) => ({ ...d, highlightedAppIds: [...picks] }));
            },
          }}
        />
      ),
    },
    {
      id: "display",
      label: t("edit_tab_display"),
      icon: <EyeIcon />,
      content: (
        <DisplayTab
          draft={draft}
          update={update}
          hidden={{ open: hiddenOpen, setOpen: setHiddenOpen }}
          place={screen.places.shelfDisplay?.(facade, {
            smart: true,
            get: (field) => (draft as unknown as Doc)[field],
            set: (field, value) => update((d) => ({ ...d, [field]: value })),
          })}
        />
      ),
    },
    {
      id: "behavior",
      label: t("edit_tab_auto"),
      content: <AutoTab fields={draft} update={(patch) => update((d) => ({ ...d, ...patch }))} />,
    },
  ];

  const highlighted = new Set(draft.highlightedAppIds);
  const look = {
    id: shelf.id,
    title: draft.title || t("new_shelf"),
    source: {
      type: "smart",
      mode: draft.mode,
      ...(draft.compositeModes.length
        ? { compositeModes: draft.compositeModes, compositeCombine: draft.compositeCombine }
        : {}),
    },
    sort: draft.sort,
    limit: draft.limit,
    hideShelfTitle: draft.hideShelfTitle,
    hideStatusLine: draft.hideStatusLine,
    hideNewBadge: draft.hideNewBadge,
    hideCompatIcons: draft.hideCompatIcons,
    hideNonSteamBadge: draft.hideNonSteamBadge,
    hideGameNames: draft.hideGameNames,
    hideInstallIndicator: draft.hideInstallIndicator,
    hideSeeMore: draft.hideSeeMore,
    hideRefreshCard: draft.hideRefreshCard,
    hideDiscountBadge: draft.hideDiscountBadge,
    highlightFirst: draft.highlightFirst,
    highlightAll: draft.highlightAll,
    highlightedAppIds: draft.highlightedAppIds,
  };
  const marks =
    tab === "visual" && highlightOpen
      ? {
          mode: "highlight" as const,
          toggle: (id: number) => {
            setPattern(null);
            beforePattern.current = null;
            update((d) => ({
              ...d,
              highlightedAppIds: d.highlightedAppIds.includes(id)
                ? d.highlightedAppIds.filter((x) => x !== id)
                : [...d.highlightedAppIds, id],
            }));
          },
        }
      : tab === "display" && hiddenOpen
        ? {
            mode: "hidden" as const,
            toggle: (id: number) =>
              update((d) => ({
                ...d,
                hiddenAppIds: d.hiddenAppIds.includes(id)
                  ? d.hiddenAppIds.filter((x) => x !== id)
                  : [...d.hiddenAppIds, id],
              })),
          }
        : {};

  return (
    <EditorFrame
      heading={t("editing", { name: String(shelf.title ?? "") })}
      title={draft.title}
      onTitle={(title) => update((d) => ({ ...d, title }))}
      count={result.count}
      tabs={editorTabs}
      active={tab}
      onTab={setTab}
      onSave={save}
      close={close}
      preview={
        <EditorPreview
          shelf={look}
          result={result}
          limit={draft.limit}
          manual={manual}
          manualOrder={draft.manualOrder}
          hiddenAppIds={draft.hiddenAppIds}
          highlighted={(id, index) =>
            draft.highlightAll || (draft.highlightFirst && index === 0) || highlighted.has(id)
          }
          sortingByHand={manual && tab === "source"}
          onReorder={(next) =>
            update((d) => ({ ...d, manualOrder: reordered(next, []).manualOrder }))
          }
          marks={marks}
        />
      }
    />
  );
}
