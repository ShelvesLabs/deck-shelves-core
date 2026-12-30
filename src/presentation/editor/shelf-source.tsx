// A shelf's Source tab: the source type and its pick, the extra sources with how they combine and
// each one's order, the owned games rows of the online sources, the sort and the limit.
import {
  ShButton,
  ShButtonSet,
  type ShChoiceOption,
  ShDropdownRow,
  ShRow,
  ShSliderRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import {
  type Dispatch,
  Fragment,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  BUILT_IN_LISTS,
  type EditorChoices,
  FOLLOW_SHELF,
  SHELF_LIMIT_MAX,
  SORT_KEYS,
  type SourceType,
} from "../../editor/choices";
import {
  type ChildType,
  childNeedsValue,
  childOf,
  childType,
  childTypes,
  childValue,
  childValues,
  nextChild,
  primarySortKey,
  removalAsks,
  type Reverse,
  type ShelfDraft,
  type Sort,
  type SourceOptions,
  type SourceOrder,
  shownSort,
  sourceTypes,
  takesChildFilter,
  withChildValue,
  withExternal,
  withoutSource,
  withSourceType,
} from "../../editor/shelf-draft";
import { patchSourceOrder } from "../../editor/shelf-save";
import { withParam } from "../../editor/source-params";
import { nativeTabText } from "../../editor/tabs";
import { hiddenLeftOut, type LibraryList } from "../../ports";
import { confirmAction } from "../dialogs";
import { onOff } from "../in-use";
import { BoltIcon, SteamIcon } from "../icons";
import type { Translate } from "../texts";
import {
  DedupeRow,
  Hint,
  HoldField,
  LimitRows,
  nameOf,
  offersSort,
  onlineMark,
  pluginSortsOf,
  SortField,
  sortOptions,
  toldBaseSort,
  withUnavailable,
} from "./fields";
import type { Editing } from "./kind";
import { SourceParams } from "./source-params";

type Doc = Record<string, unknown>;
type Named = { readonly id: string; readonly name: string };

/** The lists the Source tab offers. */
export interface SourceLists {
  readonly collections: readonly LibraryList[];
  /** The library's tabs on offer, the collections tab left out. */
  readonly tabs: readonly Named[];
  readonly externals: ReturnType<EditorChoices["sources"]>;
  readonly recipeIds: readonly string[];
  readonly online: boolean;
  readonly options: SourceOptions;
}

/** A shelf's own state beside its draft. */
export interface ShelfOwn {
  readonly lists: SourceLists;
  /** The extra source drawn alone in the preview to be ordered by hand, -1 the first. */
  readonly orderingRow: number | null;
  readonly setOrderingRow: Dispatch<SetStateAction<number | null>>;
  /** The preview card that last had the focus, where a new decoration card goes. */
  readonly focusedAt: RefObject<number>;
  readonly focusCard: (at: number) => void;
}

export type ShelfEditing = Editing<ShelfDraft, ShelfOwn>;

export const isOnlineType = (type: unknown) => type === "wishlist" || type === "store";

const unavailable = (t: Translate, id: string) => t("filter_type_unavailable", { type: id });

export function tabName(t: Translate, item: Named) {
  const text = nativeTabText(item);
  return text ? t(text) : item.name;
}

function collectionOption(lists: SourceLists, id: string): ShChoiceOption<string> {
  const found = lists.collections.find((c) => c.id === id);
  return { value: id, label: found?.name ?? id, icon: found?.dynamic ? <BoltIcon /> : undefined };
}

function tabOption(t: Translate, lists: SourceLists, id: string): ShChoiceOption<string> {
  const found = lists.tabs.find((item) => item.id === id);
  if (!found) return { value: id, label: id };
  const native = nativeTabText(found) ? <SteamIcon size={14} /> : undefined;
  return { value: id, label: tabName(t, found), icon: native };
}

function externalName(t: Translate, lists: SourceLists, id: string) {
  const found = lists.externals.find((e) => e.id === id);
  return found ? nameOf(t, found.label, id) : unavailable(t, id);
}

function listName(t: Translate, id: string) {
  const found = BUILT_IN_LISTS.find((l) => l.id === id);
  return found ? nameOf(t, found.label) : unavailable(t, id);
}

function recipeName(t: Translate, choices: EditorChoices, id: string) {
  const found = choices.recipes().find((r) => r.id === id);
  return found ? nameOf(t, found.label, id) : unavailable(t, id);
}

type ValueOption = (e: ShelfEditing, id: string) => ShChoiceOption<string>;

const recipeOption: ValueOption = (e, id) => ({
  value: id,
  label: recipeName(e.t, e.screen.facade.choices, id),
});

const VALUE_OPTIONS: Partial<Record<ChildType, ValueOption>> = {
  collection: (e, id) => collectionOption(e.own.lists, id),
  tab: (e, id) => tabOption(e.t, e.own.lists, id),
  external: (e, id) => ({ value: id, label: externalName(e.t, e.own.lists, id) }),
  builtin: (e, id) => ({ value: id, label: listName(e.t, id) }),
};

function valueOptions(e: ShelfEditing, type: ChildType, ids: readonly string[]) {
  const option = VALUE_OPTIONS[type] ?? recipeOption;
  return ids.map((id) => option(e, id));
}

function typeOption(t: Translate, type: ChildType): ShChoiceOption<string> {
  const icon = isOnlineType(type) ? onlineMark() : undefined;
  return { value: type, label: t(`source_${type}`), icon };
}

/** "Select" first while the saved value is not among the choices, alone without any. */
function pickerOptions(t: Translate, all: ShChoiceOption<string>[], current: string) {
  const placeholder = { value: "", label: t("select_placeholder") };
  if (all.length === 0) return [placeholder];
  return all.some((o) => o.value === current) || !current ? all : [placeholder, ...all];
}

const selected = (all: ShChoiceOption<string>[], current: string) =>
  all.some((o) => o.value === current) ? current : "";

function ListPicker(p: {
  e: ShelfEditing;
  label: string;
  all: ShChoiceOption<string>[];
  current: string;
  onChange: (id: string) => void;
}) {
  const label = p.e.t(p.label);
  return (
    <ShDropdownRow
      label={label}
      menuTitle={label}
      line="thick"
      options={pickerOptions(p.e.t, p.all, p.current)}
      value={selected(p.all, p.current)}
      onChange={p.onChange}
    />
  );
}

function CollectionPicker({ e }: { e: ShelfEditing }) {
  const { collections } = e.own.lists;
  return (
    <ListPicker
      e={e}
      label="source_collection"
      all={collections.map((c) => collectionOption(e.own.lists, c.id))}
      current={e.draft.collectionId}
      onChange={(id) =>
        e.update((d) => ({
          ...d,
          collectionId: id,
          title: collections.find((c) => c.id === id)?.name ?? d.title,
        }))
      }
    />
  );
}

/** Under the client's hidden section, where the place does not tell the hidden apps. */
function HiddenSection({ e, tab }: { e: ShelfEditing; tab: string }) {
  const found = e.own.lists.tabs.find((item) => item.id === tab) ?? { id: tab, name: "" };
  const hidden = nativeTabText(found) === "tab_hidden";
  if (!hidden || !hiddenLeftOut(e.screen.facade.ports.library)) return null;
  return <Hint>{e.t("filter_hidden_unavailable")}</Hint>;
}

function TabPicker({ e }: { e: ShelfEditing }) {
  const { t } = e;
  const { lists } = e.own;
  const titled = (id: string, title: string) => {
    const found = lists.tabs.find((item) => item.id === id);
    return found ? tabName(t, found) : title;
  };
  return (
    <>
      <ListPicker
        e={e}
        label="source_tab"
        all={lists.tabs.map((item) => tabOption(t, lists, item.id))}
        current={e.draft.tab}
        onChange={(id) => e.update((d) => ({ ...d, tab: id, title: titled(id, d.title) }))}
      />
      {e.draft.tab.trim() ? null : <Hint>{t("source_tab_to_pick")}</Hint>}
      <HiddenSection e={e} tab={e.draft.tab} />
    </>
  );
}

function ExternalPicker({ e }: { e: ShelfEditing }) {
  const { externals } = e.own.lists;
  if (externals.length === 0) return null;
  return (
    <ListPicker
      e={e}
      label="source_external"
      all={externals.map((x) => ({ value: x.id, label: nameOf(e.t, x.label, x.id) }))}
      current={e.draft.externalSourceId}
      onChange={(id) => e.update((d) => withExternal(d, id))}
    />
  );
}

function BuiltinPicker({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  const ids = BUILT_IN_LISTS.map((l) => l.id);
  return (
    <ShDropdownRow
      label={t("source_builtin")}
      menuTitle={t("source_builtin")}
      line="thick"
      options={withUnavailable(t, valueOptions(e, "builtin", ids), [draft.builtinSourceId])}
      value={draft.builtinSourceId}
      onChange={(id) => e.update((d) => ({ ...d, builtinSourceId: id }))}
    />
  );
}

// A saved recipe nothing offers stays on offer.
function offeredRecipes(e: ShelfEditing) {
  const { recipeIds } = e.own.lists;
  const mode = e.draft.smartMode;
  const kept = mode && !recipeIds.includes(mode) && !e.screen.facade.choices.isOfficialRecipe(mode);
  return kept ? [...recipeIds, mode] : recipeIds;
}

function RecipePicker({ e }: { e: ShelfEditing }) {
  const { t } = e;
  return (
    <ShDropdownRow
      label={t("source_smart")}
      menuTitle={t("source_smart")}
      line="thick"
      options={valueOptions(e, "smart", offeredRecipes(e))}
      value={e.draft.smartMode}
      onChange={(id) => e.update((d) => ({ ...d, smartMode: id }))}
    />
  );
}

function ExternalFields({ e }: { e: ShelfEditing }) {
  const { externalSourceId, externalParams } = e.draft;
  return (
    <>
      <ExternalPicker e={e} />
      <SourceParams
        id={externalSourceId}
        sources={e.own.lists.externals}
        stored={externalParams}
        line="thick"
        onChange={(name, value) =>
          e.update((d) => ({ ...d, externalParams: { ...d.externalParams, [name]: value } }))
        }
      />
    </>
  );
}

const FIRST_PICKERS: Partial<Record<SourceType, (e: ShelfEditing) => ReactNode>> = {
  collection: (e) => <CollectionPicker e={e} />,
  tab: (e) => <TabPicker e={e} />,
  external: (e) => <ExternalFields e={e} />,
  builtin: (e) => <BuiltinPicker e={e} />,
  smart: (e) => <RecipePicker e={e} />,
  wishlist: (e) => <Hint>{e.t("source_wishlist_hint")}</Hint>,
  store: (e) => <Hint>{e.t("source_store_hint")}</Hint>,
};

/** A new type starts at its first choice; the filter tabs it no longer has close. */
function changeType(e: ShelfEditing, type: SourceType) {
  const { t, tab, setTab } = e;
  const { collections, tabs, externals, recipeIds } = e.own.lists;
  e.update((d) =>
    withSourceType(d, type, {
      collections: collections.map((c) => ({ id: c.id, title: c.name })),
      tabs: tabs.map((item) => ({ id: item.id, title: tabName(t, item) })),
      externals: externals.map((x) => ({ id: x.id, title: nameOf(t, x.label, x.id) })),
      recipes: [...recipeIds],
      newShelf: t("new_shelf"),
    }),
  );
  if (type !== "filter" && tab === "filters") setTab("source");
  if (!takesChildFilter(type) && tab === "childFilters") setTab("source");
}

function TypeRow({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  const { externals, online } = e.own.lists;
  const types = sourceTypes(externals.length > 0, online, draft.sourceType).filter(
    (type) => type === draft.sourceType || e.levels.shows(`source:${type}`),
  );
  return (
    <ShDropdownRow
      label={t("source")}
      menuTitle={t("source")}
      line="thick"
      options={types.map((type) => typeOption(t, type))}
      value={draft.sourceType}
      onChange={(v) => changeType(e, v as SourceType)}
    />
  );
}

/** Sets a source's own order: -1 the first source's, else the extra source's at `row`. */
export function setOrderAt(e: ShelfEditing, row: number, next: SourceOrder) {
  e.update((d) =>
    row < 0
      ? { ...d, primaryOrder: { ...d.primaryOrder, ...next } }
      : {
          ...d,
          additionalSources: d.additionalSources.map((s, i) =>
            i === row ? patchSourceOrder(s, next) : s,
          ),
        },
  );
}

const followsShelf = (draft: ShelfDraft) => primarySortKey(shownSort(draft)) !== "source_order";

// A source's sorts: the price ones only for an online source, the friends' ones while online is on.
function orderSorts(e: ShelfEditing, type: string) {
  const { t } = e;
  const { online } = e.own.lists;
  const sorts = [
    ...SORT_KEYS.filter((k) =>
      k.online === "price" ? isOnlineType(type) : online || !k.online,
    ).map((k) => ({ value: k.id, label: nameOf(t, k.label) })),
    ...pluginSortsOf(e.screen, t).map((p) => ({ value: p.id, label: p.label })),
  ];
  if (!followsShelf(e.draft)) return sorts;
  return [{ value: FOLLOW_SHELF, label: t("composite_source_sort_shelf") }, ...sorts];
}

function ArrangeButton({ e, row }: { e: ShelfEditing; row: number }) {
  const text = e.t(
    e.own.orderingRow === row ? "composite_source_order_done" : "composite_source_order_games",
  );
  const toggle = () => e.own.setOrderingRow((current) => (current === row ? null : row));
  return (
    <ShButtonSet fill>
      <ShButton okLabel={text} onActivate={toggle}>
        {text}
      </ShButton>
    </ShButtonSet>
  );
}

interface OrderProps {
  e: ShelfEditing;
  type: string;
  order?: SourceOrder;
  row: number;
}

const sourceName = (t: Translate, row: number) => `${t("composite_source_label")} ${row + 2}`;

function toldSort({ e, type, order = {}, row }: OrderProps) {
  const { t } = e;
  if (order.sort === undefined) return false;
  const names = orderSorts(e, type);
  const nameOfKey = (key: string) => String(names.find((o) => o.value === key)?.label ?? key);
  return {
    label: `${sourceName(t, row)}: ${t("composite_source_sort")}`,
    value: [order.sort].flat().map(nameOfKey).join(", "),
    back: () => setOrderAt(e, row, { sort: undefined, sortReverse: undefined }),
    backLabel: t("binding_reset"),
  };
}

function toldLimit({ e, order = {}, row }: OrderProps) {
  const { t } = e;
  if (!order.limit) return false;
  return {
    label: `${sourceName(t, row)}: ${t("composite_source_limit")}`,
    value: String(order.limit),
    back: () => setOrderAt(e, row, { limit: undefined }),
    backLabel: t("binding_reset"),
  };
}

/** A source's own sort and limit among several, and "Arrange games" under a manual sort. */
function OrderFields(p: OrderProps) {
  const { levels } = p.e;
  return (
    <>
      {levels.row(
        "shelf:sourceSort",
        () => (
          <SourceSort {...p} />
        ),
        toldSort(p),
      )}
      {levels.row(
        "shelf:sourceLimit",
        () => (
          <SourceLimit {...p} />
        ),
        toldLimit(p),
      )}
      {primarySortKey(p.order?.sort) === "manual" && levels.shows("shelf:sourceSort") ? (
        <ArrangeButton e={p.e} row={p.row} />
      ) : null}
    </>
  );
}

function SourceSort({ e, type, order = {}, row }: OrderProps) {
  const { t } = e;
  const unset = followsShelf(e.draft) ? FOLLOW_SHELF : "source_order";
  return (
    <SortField
      label={t("composite_source_sort")}
      options={orderSorts(e, type)}
      sort={order.sort ?? unset}
      reverse={order.sortReverse ?? false}
      onSort={(next) => setOrderAt(e, row, { sort: next === unset ? undefined : next })}
      onReverse={(next) => setOrderAt(e, row, { sortReverse: next })}
      chain
      line="none"
    />
  );
}

function SourceLimit({ e, order = {}, row }: OrderProps) {
  const { t } = e;
  return (
    <ShSliderRow
      label={t("composite_source_limit")}
      value={order.limit ?? 0}
      min={0}
      max={SHELF_LIMIT_MAX}
      step={1}
      line="none"
      formatValue={(v) => (v > 0 ? String(v) : t("composite_source_limit_all"))}
      onChange={(v) => setOrderAt(e, row, { limit: v > 0 ? v : undefined })}
    />
  );
}

function FocusNote({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  const external = e.own.lists.externals.find((x) => x.id === draft.externalSourceId);
  if (draft.sourceType !== "external" || !external?.needsFocus) return null;
  return (
    <ShRow
      label={t("context_aware_seed_label")}
      description={t("context_aware_seed_desc")}
      line="thick"
    />
  );
}

function CombineRow({ e }: { e: ShelfEditing }) {
  const { t } = e;
  return (
    <ShDropdownRow
      label={t("composite_combine_label")}
      description={t("composite_combine_desc")}
      menuTitle={t("composite_combine_label")}
      options={[
        { value: "union", label: t("composite_combine_union") },
        { value: "intersection", label: t("composite_combine_intersection") },
      ]}
      value={e.draft.compositeCombine}
      onChange={(v) =>
        e.update((d) => ({
          ...d,
          compositeCombine: v === "intersection" ? "intersection" : "union",
        }))
      }
    />
  );
}

/** Removes an extra source, asking first when the combined result's filter would go. */
function removeSource(e: ShelfEditing, row: number) {
  const { t } = e;
  const go = () => {
    e.own.setOrderingRow(null);
    e.update((d) => withoutSource(d, row));
  };
  if (!removalAsks(e.draft)) return go();
  confirmAction(e.screen, {
    title: t("composite_post_filter_drop_title"),
    body: t("composite_post_filter_drop_body"),
    okText: t("composite_remove_source"),
    cancelText: t("cancel"),
    onConfirm: go,
  });
}

/** A change to the extra source at `row`. */
export const atRow = (row: number, change: (source: Doc) => Doc) => (d: ShelfDraft) => ({
  ...d,
  additionalSources: d.additionalSources.map((s, i) => (i === row ? change(s) : s)),
});

function ExtraValue(p: { e: ShelfEditing; child: Doc; type: ChildType; row: number }) {
  const { e, type, row } = p;
  const { t, draft } = e;
  if (!childNeedsValue(type)) return null;
  const value = childValue(p.child, type);
  return (
    <>
      <ShDropdownRow
        label={t(`source_${type}`)}
        menuTitle={t(`source_${type}`)}
        options={valueOptions(e, type, childValues(draft, e.own.lists.options, type, row))}
        value={value}
        line="none"
        onChange={(next) => e.update(atRow(row, (s) => withChildValue(s, type, next)))}
      />
      {type === "tab" ? <HiddenSection e={e} tab={value} /> : null}
    </>
  );
}

function ExtraSource({ e, child, row }: { e: ShelfEditing; child: Doc; row: number }) {
  const { t, draft } = e;
  const { options } = e.own.lists;
  const type = childType(child?.type);
  const types = childTypes(draft, options, row).map((x) => typeOption(t, x));
  if (!types.some((o) => o.value === type)) types.unshift(typeOption(t, type));
  return (
    <div className="ds-editor-source">
      <ShDropdownRow
        label={sourceName(t, row)}
        menuTitle={t("composite_source_label")}
        options={types}
        value={type}
        line="none"
        onChange={(next) =>
          e.update((d) => atRow(row, () => childOf(d, options, childType(next), row))(d))
        }
        after={
          <ShButton
            shape="square"
            ariaLabel={t("composite_remove_source")}
            okLabel={t("composite_remove_source")}
            onActivate={() => removeSource(e, row)}
          >
            ×
          </ShButton>
        }
      />
      <ExtraValue e={e} child={child} type={type} row={row} />
      {type === "external" ? (
        <SourceParams
          id={String(child.sourceId)}
          sources={e.own.lists.externals}
          stored={child.params}
          line="none"
          onChange={(name, value) => e.update(atRow(row, (s) => withParam(s, name, value)))}
        />
      ) : null}
      <OrderFields e={e} type={type} order={child as SourceOrder} row={row} />
    </div>
  );
}

// An extra source by its type and its value.
function toldSource(e: ShelfEditing, child: Doc, row: number) {
  const { t } = e;
  const type = childType(child?.type);
  const [picked] = childNeedsValue(type) ? valueOptions(e, type, [childValue(child, type)]) : [];
  return {
    label: sourceName(t, row),
    value: [t(`source_${type}`), picked && String(picked.label)].filter(Boolean).join(": "),
    back: () => removeSource(e, row),
    backLabel: t("composite_remove_source"),
  };
}

/** The extra sources below their level: each one's line, with those of its own order. */
function ToldSources({ e }: { e: ShelfEditing }) {
  const { t, draft, levels } = e;
  const combined = draft.compositeCombine === "intersection" && {
    label: t("composite_combine_label"),
    value: t("composite_combine_intersection"),
    back: () => e.update((d) => ({ ...d, compositeCombine: "union" })),
    backLabel: t("binding_reset"),
  };
  const none = () => null;
  if (draft.additionalSources.length === 0) return null;
  return (
    <>
      {levels.row("shelf:sources", none, combined)}
      {draft.additionalSources.map((child, row) => (
        <Fragment key={row}>
          {levels.row("shelf:sources", none, toldSource(e, child, row))}
          <OrderFields e={e} type={childType(child?.type)} order={child as SourceOrder} row={row} />
        </Fragment>
      ))}
    </>
  );
}

function ExtraSources({ e }: { e: ShelfEditing }) {
  return e.levels.shows("shelf:sources") ? (
    e.levels.row("shelf:sources", () => <SourceRows e={e} />)
  ) : (
    <ToldSources e={e} />
  );
}

function SourceRows({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  const add = () =>
    e.update((d) => {
      const next = nextChild(d, e.own.lists.options);
      return next ? { ...d, additionalSources: [...d.additionalSources, next] } : d;
    });
  return (
    <>
      {draft.additionalSources.length > 0 ? <CombineRow e={e} /> : null}
      {draft.additionalSources.map((child, row) => (
        <ExtraSource key={row} e={e} child={child} row={row} />
      ))}
      <ShButtonSet fill>
        <ShButton okLabel={t("composite_add_source")} onActivate={add}>
          {`+ ${t("composite_add_source")}`}
        </ShButton>
      </ShButtonSet>
    </>
  );
}

interface OwnedSlot {
  readonly key: string;
  readonly type: ChildType;
  readonly source: Doc;
  set(patch: Doc): void;
}

const OWNED_FIELDS = ["excludeOwned", "excludeOwnedNonSteam", "hideOwnedNonSteamCloud"];

// An extra source keeps only the owned games rows that are on.
function withOwned(source: Doc, patch: Doc): Doc {
  const next: Doc = { ...source, ...patch };
  for (const field of OWNED_FIELDS) if (next[field] !== true) delete next[field];
  return next;
}

function ownedSlots(e: ShelfEditing): OwnedSlot[] {
  const { draft } = e;
  const first: OwnedSlot = {
    key: "first",
    type: draft.sourceType,
    source: draft as unknown as Doc,
    set: (patch) => e.update((d) => ({ ...d, ...patch })),
  };
  const extra = draft.additionalSources.flatMap((child, row) =>
    isOnlineType(child?.type)
      ? [
          {
            key: `row-${row}`,
            type: child.type as ChildType,
            source: child,
            set: (patch: Doc) => e.update(atRow(row, (s) => withOwned(s, patch))),
          },
        ]
      : [],
  );
  return isOnlineType(draft.sourceType) ? [first, ...extra] : extra;
}

/** "Ignore games I already own", each row turning off the rows under it. */
function OwnedRows({ e, slot, named }: { e: ShelfEditing; slot: OwnedSlot; named: boolean }) {
  const { t } = e;
  const owned = slot.source.excludeOwned === true;
  const nonSteam = owned && slot.source.excludeOwnedNonSteam === true;
  const cloud = nonSteam && slot.source.hideOwnedNonSteamCloud === true;
  return (
    <div>
      {named ? <Hint strong>{t(`source_${slot.type}`)}</Hint> : null}
      <ShToggleRow
        label={t("exclude_owned_label")}
        checked={owned}
        onChange={(v) =>
          slot.set({
            excludeOwned: v,
            excludeOwnedNonSteam: v && nonSteam,
            hideOwnedNonSteamCloud: v && cloud,
          })
        }
      />
      <NonSteamRows e={e} slot={slot} nonSteam={nonSteam} cloud={cloud} shown={owned} />
    </div>
  );
}

function NonSteamRows(p: {
  e: ShelfEditing;
  slot: OwnedSlot;
  nonSteam: boolean;
  cloud: boolean;
  shown: boolean;
}) {
  const { e, slot, nonSteam, cloud } = p;
  const { t } = e;
  if (!p.shown) return null;
  return (
    <>
      <ShToggleRow
        label={t("hide_owned_non_steam")}
        checked={nonSteam}
        indent={1}
        onChange={(v) => slot.set({ excludeOwnedNonSteam: v, hideOwnedNonSteamCloud: v && cloud })}
      />
      {nonSteam ? (
        <ShToggleRow
          label={t("hide_owned_non_steam_cloud")}
          checked={cloud}
          indent={2}
          onChange={(v) => slot.set({ hideOwnedNonSteamCloud: v })}
        />
      ) : null}
    </>
  );
}

const OWNED_TEXTS: Readonly<Record<string, string>> = {
  excludeOwned: "exclude_owned_label",
  excludeOwnedNonSteam: "hide_owned_non_steam",
  hideOwnedNonSteamCloud: "hide_owned_non_steam_cloud",
};

// Turning one off takes the ones under it along, as its row does.
function toldOwned(e: ShelfEditing, slot: OwnedSlot) {
  const { t } = e;
  const last = OWNED_FIELDS.findIndex((field) => slot.source[field] !== true);
  const held = last < 0 ? OWNED_FIELDS : OWNED_FIELDS.slice(0, last);
  return held.map((field, i) => ({
    label: `${t(`source_${slot.type}`)}: ${t(OWNED_TEXTS[field] ?? "")}`,
    value: onOff(t, true),
    back: () => slot.set(Object.fromEntries(OWNED_FIELDS.slice(i).map((f) => [f, false]))),
    indent: i,
  }));
}

function OwnedGroups({ e }: { e: ShelfEditing }) {
  const slots = ownedSlots(e);
  if (slots.length === 0) return null;
  return e.levels.row(
    "shelf:excludeOwned",
    () =>
      slots.map((slot) => <OwnedRows key={slot.key} e={e} slot={slot} named={slots.length > 1} />),
    slots.flatMap((slot) => toldOwned(e, slot)),
  );
}

// A lone filter source sorts by the filter's own sort, the one it saves.
const sortOf = (d: ShelfDraft): Sort =>
  d.sourceType === "filter" ? (d.filter.sort ?? "alphabetical") : d.sort;
const reverseOf = (d: ShelfDraft): Reverse =>
  d.sourceType === "filter" ? (d.filter.sortReverse ?? false) : d.sortReverse;
const withSort = (d: ShelfDraft, sort: Sort): ShelfDraft =>
  d.sourceType === "filter" ? { ...d, filter: { ...d.filter, sort } } : { ...d, sort };
const withReverse = (d: ShelfDraft, sortReverse: Reverse): ShelfDraft =>
  d.sourceType === "filter"
    ? { ...d, filter: { ...d.filter, sortReverse } }
    : { ...d, sortReverse };

function MainSort({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  const firstOnline = isOnlineType(draft.sourceType);
  return (
    <SortField
      label={t("filter_mode")}
      options={sortOptions(
        t,
        pluginSortsOf(e.screen, t),
        (k) => (firstOnline || !k.online) && offersSort(e.levels, sortOf(draft), k.id),
      )}
      sort={sortOf(draft)}
      reverse={reverseOf(draft)}
      onSort={(next) => e.update((d) => withSort(d, next))}
      onReverse={(next) => e.update((d) => withReverse(d, next))}
      chain
    />
  );
}

function BaseSort({ e }: { e: ShelfEditing }) {
  const { t, draft } = e;
  if (primarySortKey(shownSort(draft)) !== "manual") return null;
  const firstOnline = isOnlineType(draft.sourceType);
  const options = sortOptions(
    t,
    pluginSortsOf(e.screen, t),
    (k) => k.id !== "manual" && k.id !== "random" && (firstOnline || !k.online),
  );
  return e.levels.row(
    "shelf:manualOrder",
    () => (
      <SortField
        label={t("manual_base_sort")}
        options={options}
        sort={draft.manualBaseSort}
        reverse={draft.manualBaseSortReverse}
        onSort={(next) => e.update((d) => ({ ...d, manualBaseSort: next }))}
        onReverse={(next) => e.update((d) => ({ ...d, manualBaseSortReverse: next }))}
        chain
      />
    ),
    toldBaseSort(t, options, draft.manualBaseSort, draft.manualBaseSortReverse, () =>
      e.update((d) => ({ ...d, manualBaseSort: "alphabetical", manualBaseSortReverse: false })),
    ),
  );
}

export function SourceTab({ e }: { e: ShelfEditing }) {
  const { draft } = e;
  return (
    <>
      <TypeRow e={e} />
      {FIRST_PICKERS[draft.sourceType]?.(e)}
      {draft.additionalSources.length > 0 ? (
        <OrderFields e={e} type={draft.sourceType} order={draft.primaryOrder} row={-1} />
      ) : null}
      <FocusNote e={e} />
      <ExtraSources e={e} />
      <OwnedGroups e={e} />
      <DedupeRow
        levels={e.levels}
        on={draft.dedupeByExactName}
        onChange={(v) => e.update((d) => ({ ...d, dedupeByExactName: v }))}
      />
      <MainSort e={e} />
      <HoldField
        sort={shownSort(draft)}
        hours={draft.randomHoldHours}
        onChange={(hours) => e.update((d) => ({ ...d, randomHoldHours: hours }))}
      />
      <BaseSort e={e} />
      <LimitRows
        draft={draft}
        line="none"
        onChange={(next) => e.update((d) => ({ ...d, ...next }))}
      />
    </>
  );
}
