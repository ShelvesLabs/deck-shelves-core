// A shelf's filter tabs: Filters, one area per filter source, and the child filters tab, one area
// per collection, tab or online source; with several sources, the filter on the combined result.
import type { Condition } from "../../conditions";
import { JOINED_TYPES } from "../../editor/conditions";
import { filterTabPlan, hasConditions, type ShelfDraft } from "../../editor/shelf-draft";
import { useFilterSummary } from "../filters/summary";
import { ConditionEditor } from "./conditions";
import { Hint, SavedFilterBar } from "./fields";
import { atRow, type ShelfEditing } from "./shelf-source";

type Doc = Record<string, unknown>;
type SetTree = (tree?: Condition) => void;

interface Slot {
  readonly key: string;
  readonly tree: Condition | undefined;
  readonly set: SetTree;
  /** The area's name, while the tab holds more than one. */
  readonly name?: string;
  readonly online?: boolean;
}

const several = (draft: ShelfDraft) => draft.additionalSources.length > 0;

function withFilterTree(source: Doc, tree?: Condition): Doc {
  const { condition: _drop, ...filter } = (source.filter ?? { sort: "alphabetical" }) as Doc;
  return { ...source, filter: tree ? { ...filter, condition: tree } : filter };
}

function withChildFilter(source: Doc, tree?: Condition): Doc {
  const { childFilter: _drop, ...rest } = source;
  return tree ? { ...rest, childFilter: tree } : rest;
}

/** The trees of the filter sources, the first one's then the extra ones'. */
export function filterSlots(e: ShelfEditing): Slot[] {
  const { draft, update } = e;
  const first: Slot = {
    key: "first",
    tree: draft.condition,
    set: (tree) => update((d) => ({ ...d, condition: tree })),
  };
  const extra = draft.additionalSources.flatMap((s, row): Slot[] =>
    s?.type === "filter"
      ? [
          {
            key: `row-${row}`,
            tree: ((s.filter ?? {}) as Doc).condition as Condition | undefined,
            set: (tree) => update(atRow(row, (c) => withFilterTree(c, tree))),
          },
        ]
      : [],
  );
  return draft.sourceType === "filter" ? [first, ...extra] : extra;
}

/** The child filters of the first source, when it takes them, and of each online extra one. */
export function childSlots(e: ShelfEditing): Slot[] {
  const { t, draft, update } = e;
  const plan = filterTabPlan(draft);
  const first: Slot = {
    key: "first",
    online: plan.firstOnline,
    name: t(`source_${draft.sourceType}`),
    tree: draft.childFilter,
    set: (tree) => update((d) => ({ ...d, childFilter: tree })),
  };
  const extra = plan.onlineRows.map((row): Slot => {
    const s = draft.additionalSources[row] as Doc;
    return {
      key: `row-${row}`,
      online: true,
      name: t(`source_${String(s.type)}`),
      tree: s.childFilter as Condition | undefined,
      set: (tree) => update(atRow(row, (c) => withChildFilter(c, tree))),
    };
  });
  return plan.firstLocal || plan.firstOnline ? [first, ...extra] : extra;
}

function Area(p: { e: ShelfEditing; name?: string; slot: Slot; allowOnline: boolean }) {
  const { e, slot } = p;
  const empty = several(e.draft) && !hasConditions(slot.tree);
  return (
    <div className="ds-editor-area">
      {p.name ? <Hint strong>{p.name}</Hint> : null}
      {empty ? <Hint>{e.t("composite_no_conditions")}</Hint> : null}
      <SavedFilterBar
        list="savedFilters"
        current={() => ({ condition: slot.tree })}
        onApply={(found) => slot.set(found.condition as Condition | undefined)}
      />
      <ConditionEditor
        tree={slot.tree}
        onChange={slot.set}
        allowOnlineFilters={p.allowOnline}
        name={p.name}
      />
    </div>
  );
}

interface JoinedProps {
  e: ShelfEditing;
  divided: boolean;
  allowOnline: boolean;
}

const drawsJoined = ({ draft, levels }: ShelfEditing) =>
  levels.shows("filter:joined") || hasConditions(draft.postFilter);

/** The filter on the combined result of several sources, or its line below its level. */
function JoinedArea(p: JoinedProps) {
  const { t, draft, levels, update } = p.e;
  const summary = useFilterSummary();
  return levels.row(
    "filter:joined",
    () => <JoinedRows {...p} />,
    hasConditions(draft.postFilter) && {
      label: t("composite_post_filter_title"),
      value: summary({ condition: draft.postFilter }, false),
      back: () => update((d) => ({ ...d, postFilter: undefined })),
      backLabel: t("remove"),
    },
  );
}

function JoinedRows(p: JoinedProps) {
  const { e } = p;
  const { t, draft, update } = e;
  const { choices } = e.screen.facade;
  const way = draft.compositeCombine === "intersection" ? "intersection" : "union";
  return (
    <div className={p.divided ? "ds-editor-area ds-editor-area--divided" : "ds-editor-area"}>
      <Hint>{t("composite_combine_summary", { mode: t(`composite_combine_${way}`) })}</Hint>
      <Hint strong>{t("composite_post_filter_title")}</Hint>
      <Hint>{t("composite_post_filter_hint")}</Hint>
      <SavedFilterBar
        list="savedFilters"
        current={() => ({ condition: draft.postFilter })}
        onApply={(found) =>
          update((d) => ({ ...d, postFilter: found.condition as Condition | undefined }))
        }
        accepts={(found) => choices.readsJoined(found.condition)}
      />
      <ConditionEditor
        tree={draft.postFilter}
        onChange={(tree) => update((d) => ({ ...d, postFilter: tree }))}
        allowOnlineFilters={p.allowOnline}
        only={JOINED_TYPES}
      />
    </div>
  );
}

export function FiltersTab({ e }: { e: ShelfEditing }) {
  const slots = filterSlots(e);
  const plan = filterTabPlan(e.draft);
  const named = slots.length > 1 || plan.joinedInFilters;
  const nameAt = (i: number) => (named ? `${e.t("source_filter")} ${i + 1}` : undefined);
  return (
    <>
      {slots.map((slot, i) => (
        <Area key={slot.key} e={e} name={nameAt(i)} slot={slot} allowOnline={false} />
      ))}
      {plan.joinedInFilters ? <JoinedArea e={e} divided allowOnline={false} /> : null}
    </>
  );
}

export function showsChildFilters(e: ShelfEditing) {
  const plan = filterTabPlan(e.draft);
  return plan.showTab && (childSlots(e).length > 0 || (plan.showJoined && drawsJoined(e)));
}

export function ChildFiltersTab({ e }: { e: ShelfEditing }) {
  const slots = childSlots(e);
  const plan = filterTabPlan(e.draft);
  const named = slots.length > 1 || plan.showJoined;
  const legacy = plan.allowOnline && e.draft.sharedChildFilter;
  return (
    <>
      {legacy ? <Hint>{e.t("composite_legacy_shared_filter")}</Hint> : null}
      {slots.map((slot) => (
        <Area
          key={slot.key}
          e={e}
          name={named ? slot.name : undefined}
          slot={slot}
          allowOnline={slot.online === true}
        />
      ))}
      {plan.showJoined ? (
        <JoinedArea e={e} divided={slots.length > 0} allowOnline={plan.allowOnline} />
      ) : null}
    </>
  );
}
