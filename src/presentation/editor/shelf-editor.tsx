// The shelf editor: the draft of one shelf, its tabs, its preview and what a save writes.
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
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Condition } from "../../conditions";
import {
  BUILT_IN_LISTS,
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
  filterTabPlan,
  hasConditions,
  nextChild,
  orderingChild,
  primarySortKey,
  removalAsks,
  type Reverse,
  type ShelfDraft,
  type Sort,
  type SourceOptions,
  type SourceOrder,
  shelfDraft,
  shownSort,
  sourceTypes,
  withChildValue,
  withoutSource,
  withSourceType,
} from "../../editor/shelf-draft";
import { JOINED_TYPES } from "../../editor/conditions";
import { withNewCard } from "../../editor/decorations";
import { reordered } from "../../editor/preview";
import { patchSourceOrder, shelfPatch } from "../../editor/shelf-save";
import { isUnsupportedTab, nativeTabText, offeredTabs } from "../../editor/tabs";
import type { LibraryList } from "../../ports";
import { confirmAction } from "../dialogs";
import { BoltIcon, EyeIcon, FunnelIcon, OnlineIcon, SteamIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { ConditionEditor } from "./conditions";
import { DecorationTab } from "./decoration";
import { Hint, HoldField, nameOf, SavedFilterBar, SortField, withUnavailable } from "./fields";
import { EditorFrame, type EditorTab } from "./frame";
import { DisplayTab, type Update, VisualTab } from "./look-tabs";
import { EditorPreview, SourceOrderPreview, useDraftResult, useSourceOrdering } from "./preview";
import { AutoTab } from "./rules";

type Doc = Record<string, unknown>;

export interface EditorOpening {
  readonly mode: "create" | "edit";
  /** The tab to open on, when the editor has it. */
  readonly tab?: string;
}

const TABS = ["source", "filters", "childFilters", "visual", "display", "decoration", "behavior"];
const NO_LISTS: readonly LibraryList[] = [];

/** Opens the editor of a stored shelf, or of a draft in create mode. */
export function openShelfEditor(screen: Screen, shelf: Doc, opening: EditorOpening): void {
  screen.open((close) => <ShelfEditor shelf={shelf} opening={opening} close={close} />);
}

function useLists() {
  const { facade } = useScreen();
  const library = facade.ports.library;
  const subscribe = useCallback(
    (listener: () => void) => library?.subscribe(() => listener()) ?? (() => {}),
    [library],
  );
  const collections = useSyncExternalStore(subscribe, () => library?.collections() ?? NO_LISTS);
  const tabs = useSyncExternalStore(subscribe, () => library?.tabs() ?? NO_LISTS);
  return { collections, tabs };
}

const online = (): ShChoiceOption<string>["icon"] => <OnlineIcon size={14} />;

/** The sort keys a list offers, with the plugins' after them. */
export function sortOptions(
  t: Translate,
  plugins: readonly { id: string; label: string }[],
  keep: (key: (typeof SORT_KEYS)[number]) => boolean,
): ShChoiceOption<string>[] {
  return [
    ...SORT_KEYS.filter(keep).map((k) => ({
      value: k.id,
      label: nameOf(t, k.label),
      icon: k.online ? online() : undefined,
    })),
    ...plugins.map((p) => ({ value: p.id, label: p.label })),
  ];
}

const isOnlineType = (type: unknown) => type === "wishlist" || type === "store";

function ShelfEditor({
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
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const { collections, tabs: listed } = useLists();
  const { choices } = facade;
  const externals = choices.sources();
  const [draft, setDraft] = useState<ShelfDraft>(() =>
    shelfDraft(shelf, {
      mode: opening.mode,
      collections,
      tabs: offeredTabs(listed),
      externalSources: externals,
    }),
  );
  const update: Update<ShelfDraft> = (change) => setDraft(change);
  // The preview card that last had the focus, where a new decoration card goes.
  const focusedAt = useRef(0);
  const focusCard = useCallback((at: number) => {
    focusedAt.current = at;
  }, []);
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
  const [orderingRow, setOrderingRow] = useState<number | null>(null);
  const onlineOn = doc.onlineFeaturesEnabled === true;
  const newShelf = t("new_shelf");

  // The lists as the pickers show them.
  const tabs = offeredTabs(listed).filter((item) => !isUnsupportedTab(item));
  const tabName = (item: { id: string; name: string }) => {
    const key = nativeTabText(item);
    return key ? t(key) : item.name;
  };
  const recipes = choices.recipes();
  const recipeIds = recipes.map((r) => r.id);
  const recipeName = (id: string) => {
    const found = recipes.find((r) => r.id === id);
    return found ? nameOf(t, found.label, id) : t("filter_type_unavailable", { type: id });
  };
  const externalName = (id: string) => {
    const found = externals.find((e) => e.id === id);
    return found ? nameOf(t, found.label, id) : t("filter_type_unavailable", { type: id });
  };
  const listName = (id: string) => {
    const found = BUILT_IN_LISTS.find((l) => l.id === id);
    return found ? nameOf(t, found.label) : t("filter_type_unavailable", { type: id });
  };
  const options: SourceOptions = {
    collections: collections.map((c) => c.id),
    tabs: tabs.map((item) => item.id),
    externals: externals.map((e) => e.id),
    recipes: recipeIds,
    online: onlineOn,
  };
  const typeName = (type: ChildType) => t(`source_${type}`);
  const typeOption = (type: ChildType): ShChoiceOption<string> => ({
    value: type,
    label: typeName(type),
    icon: isOnlineType(type) ? online() : undefined,
  });
  const collectionOption = (id: string): ShChoiceOption<string> => {
    const found = collections.find((c) => c.id === id);
    return { value: id, label: found?.name ?? id, icon: found?.dynamic ? <BoltIcon /> : undefined };
  };
  const tabOption = (id: string): ShChoiceOption<string> => {
    const found = tabs.find((item) => item.id === id);
    return {
      value: id,
      label: found ? tabName(found) : id,
      icon: found && nativeTabText(found) ? <SteamIcon size={14} /> : undefined,
    };
  };
  const valueOptions = (type: ChildType, ids: readonly string[]): ShChoiceOption<string>[] =>
    ids.map((id) =>
      type === "collection"
        ? collectionOption(id)
        : type === "tab"
          ? tabOption(id)
          : type === "external"
            ? { value: id, label: externalName(id) }
            : type === "builtin"
              ? { value: id, label: listName(id) }
              : { value: id, label: recipeName(id) },
    );

  const manualShown = primarySortKey(shownSort(draft)) === "manual";
  const patch = shelfPatch(draft, {
    highlightPickerOpen: highlightOpen,
    hiddenPickerOpen: hiddenOpen,
    newShelf,
  });
  const saved = { ...shelf, ...patch };
  const result = useDraftResult({
    saved,
    smart: false,
    limit: draft.limit,
    manual: manualShown,
    manualOrder: draft.manualOrder,
    hiddenPickerOpen: hiddenOpen,
    empty: draft.sourceType === "tab" && !draft.tab.trim() && draft.additionalSources.length === 0,
  });
  const ordering = useSourceOrdering(
    tab === "source" ? orderingChild(saved.source, orderingRow) : undefined,
    String(shelf.id ?? ""),
    draft.hiddenAppIds,
  );

  const pluginSorts = choices
    .pluginSorts()
    .map((s) => ({ id: s.id, label: nameOf(t, s.label, s.id) }));
  const firstOnline = isOnlineType(draft.sourceType);
  const mainSorts = sortOptions(t, pluginSorts, (k) => firstOnline || !k.online);
  const baseSorts = sortOptions(
    t,
    pluginSorts,
    (k) => k.id !== "manual" && k.id !== "random" && (firstOnline || !k.online),
  );
  const several = draft.additionalSources.length > 0;
  const followsShelf = primarySortKey(shownSort(draft)) !== "source_order";

  const setOrderAt = (row: number, next: SourceOrder) =>
    update((d) =>
      row < 0
        ? { ...d, primaryOrder: { ...d.primaryOrder, ...next } }
        : {
            ...d,
            additionalSources: d.additionalSources.map((s, i) =>
              i === row ? patchSourceOrder(s, next) : s,
            ),
          },
    );
  const toggleOrdering = (row: number) =>
    setOrderingRow((current) => (current === row ? null : row));

  const changeType = (type: SourceType) => {
    update((d) =>
      withSourceType(d, type, {
        collections: collections.map((c) => ({ id: c.id, title: c.name })),
        tabs: tabs.map((item) => ({ id: item.id, title: tabName(item) })),
        externals: externals.map((e) => ({ id: e.id, title: nameOf(t, e.label, e.id) })),
        recipes: recipeIds,
        newShelf,
      }),
    );
    if (type !== "filter" && tab === "filters") setTab("source");
    if (!["collection", "tab", "wishlist", "store"].includes(type) && tab === "childFilters")
      setTab("source");
  };

  const save = () => {
    close();
    if (opening.mode === "create") {
      void facade.commands.add({ ...shelf, ...patch }).then((row) => {
        if (row) toast(screen, "success", t("toast_shelf_created"), "shelves");
      });
      return;
    }
    void facade.commands.change(String(shelf.id), patch).then(() => {
      toast(screen, "success", t("toast_shelf_saved"), "shelves");
    });
  };

  const placeholder = { value: "", label: t("select_placeholder") };
  const pickerOptions = (all: ShChoiceOption<string>[], current: string) =>
    all.length === 0
      ? [placeholder]
      : all.some((o) => o.value === current) || !current
        ? all
        : [placeholder, ...all];
  const selected = (all: ShChoiceOption<string>[], current: string) =>
    all.some((o) => o.value === current) ? current : "";

  const firstPicker = (): ReactNode => {
    switch (draft.sourceType) {
      case "collection": {
        const all = collections.map((c) => collectionOption(c.id));
        return (
          <ShDropdownRow
            label={t("source_collection")}
            menuTitle={t("source_collection")}
            line="thick"
            options={pickerOptions(all, draft.collectionId)}
            value={selected(all, draft.collectionId)}
            onChange={(id) =>
              update((d) => ({
                ...d,
                collectionId: id,
                title: collections.find((c) => c.id === id)?.name ?? d.title,
              }))
            }
          />
        );
      }
      case "tab": {
        const all = tabs.map((item) => tabOption(item.id));
        return (
          <ShDropdownRow
            label={t("source_tab")}
            menuTitle={t("source_tab")}
            line="thick"
            options={pickerOptions(all, draft.tab)}
            value={selected(all, draft.tab)}
            onChange={(id) => {
              const found = tabs.find((item) => item.id === id);
              update((d) => ({ ...d, tab: id, title: found ? tabName(found) : d.title }));
            }}
          />
        );
      }
      case "external": {
        if (externals.length === 0) return null;
        const all = externals.map((e) => ({ value: e.id, label: nameOf(t, e.label, e.id) }));
        return (
          <ShDropdownRow
            label={t("source_external")}
            menuTitle={t("source_external")}
            line="thick"
            options={pickerOptions(all, draft.externalSourceId)}
            value={selected(all, draft.externalSourceId)}
            onChange={(id) => update((d) => ({ ...d, externalSourceId: id }))}
          />
        );
      }
      case "builtin":
        return (
          <ShDropdownRow
            label={t("source_builtin")}
            menuTitle={t("source_builtin")}
            line="thick"
            options={withUnavailable(
              t,
              valueOptions(
                "builtin",
                BUILT_IN_LISTS.map((l) => l.id),
              ),
              [draft.builtinSourceId],
            )}
            value={draft.builtinSourceId}
            onChange={(id) => update((d) => ({ ...d, builtinSourceId: id }))}
          />
        );
      case "smart": {
        const ids =
          draft.smartMode &&
          !recipeIds.includes(draft.smartMode) &&
          !choices.isOfficialRecipe(draft.smartMode)
            ? [...recipeIds, draft.smartMode]
            : recipeIds;
        return (
          <ShDropdownRow
            label={t("source_smart")}
            menuTitle={t("source_smart")}
            line="thick"
            options={valueOptions("smart", ids)}
            value={draft.smartMode}
            onChange={(id) => update((d) => ({ ...d, smartMode: id }))}
          />
        );
      }
      case "wishlist":
        return <Hint>{t("source_wishlist_hint")}</Hint>;
      case "store":
        return <Hint>{t("source_store_hint")}</Hint>;
      default:
        return null;
    }
  };

  const orderFields = (type: string, order: SourceOrder | undefined, row: number) => {
    const sorts = [
      ...SORT_KEYS.filter((k) =>
        k.online === "price" ? isOnlineType(type) : onlineOn || !k.online,
      ).map((k) => ({
        value: k.id,
        label: nameOf(t, k.label),
      })),
      ...pluginSorts.map((p) => ({ value: p.id, label: p.label })),
    ];
    const all = followsShelf
      ? [{ value: FOLLOW_SHELF, label: t("composite_source_sort_shelf") }, ...sorts]
      : sorts;
    const limit = order?.limit ?? 0;
    const arranging = orderingRow === row;
    const arrange = t(arranging ? "composite_source_order_done" : "composite_source_order_games");
    return (
      <>
        <SortField
          label={t("composite_source_sort")}
          options={all}
          sort={order?.sort ?? (followsShelf ? FOLLOW_SHELF : "source_order")}
          reverse={order?.sortReverse ?? false}
          onSort={(next) =>
            setOrderAt(row, {
              sort: next === (followsShelf ? FOLLOW_SHELF : "source_order") ? undefined : next,
            })
          }
          onReverse={(next) => setOrderAt(row, { sortReverse: next })}
          chain
          line="none"
        />
        <ShSliderRow
          label={t("composite_source_limit")}
          value={limit}
          min={0}
          max={SHELF_LIMIT_MAX}
          step={1}
          line="none"
          formatValue={(v) => (v > 0 ? String(v) : t("composite_source_limit_all"))}
          onChange={(v) => setOrderAt(row, { limit: v > 0 ? v : undefined })}
        />
        {primarySortKey(order?.sort) === "manual" ? (
          <ShButtonSet fill>
            <ShButton okLabel={arrange} onActivate={() => toggleOrdering(row)}>
              {arrange}
            </ShButton>
          </ShButtonSet>
        ) : null}
      </>
    );
  };

  const extraSources = (): ReactNode => (
    <>
      {several ? (
        <ShDropdownRow
          label={t("composite_combine_label")}
          description={t("composite_combine_desc")}
          menuTitle={t("composite_combine_label")}
          options={[
            { value: "union", label: t("composite_combine_union") },
            { value: "intersection", label: t("composite_combine_intersection") },
          ]}
          value={draft.compositeCombine}
          onChange={(v) =>
            update((d) => ({
              ...d,
              compositeCombine: v === "intersection" ? "intersection" : "union",
            }))
          }
        />
      ) : null}
      {draft.additionalSources.map((child, row) => {
        const type = childType(child?.type);
        const types = childTypes(draft, options, row).map(typeOption);
        if (!types.some((o) => o.value === type)) types.unshift(typeOption(type));
        const remove = () => {
          const go = () => {
            setOrderingRow(null);
            update((d) => withoutSource(d, row));
          };
          if (!removalAsks(draft)) return go();
          confirmAction(screen, {
            title: t("composite_post_filter_drop_title"),
            body: t("composite_post_filter_drop_body"),
            okText: t("composite_remove_source"),
            cancelText: t("cancel"),
            onConfirm: go,
          });
        };
        return (
          <div key={row} className="ds-editor-source">
            <ShDropdownRow
              label={`${t("composite_source_label")} ${row + 2}`}
              menuTitle={t("composite_source_label")}
              options={types}
              value={type}
              line="none"
              onChange={(next) =>
                update((d) => ({
                  ...d,
                  additionalSources: d.additionalSources.map((s, i) =>
                    i === row ? childOf(d, options, childType(next), row) : s,
                  ),
                }))
              }
              after={
                <ShButton
                  shape="square"
                  ariaLabel={t("composite_remove_source")}
                  okLabel={t("composite_remove_source")}
                  onActivate={remove}
                >
                  ×
                </ShButton>
              }
            />
            {childNeedsValue(type) ? (
              <ShDropdownRow
                label={typeName(type)}
                menuTitle={typeName(type)}
                options={valueOptions(type, childValues(draft, options, type, row))}
                value={childValue(child, type)}
                line="none"
                onChange={(value) =>
                  update((d) => ({
                    ...d,
                    additionalSources: d.additionalSources.map((s, i) =>
                      i === row ? withChildValue(s, type, value) : s,
                    ),
                  }))
                }
              />
            ) : null}
            {several ? orderFields(type, child as SourceOrder, row) : null}
          </div>
        );
      })}
      <ShButtonSet fill>
        <ShButton
          okLabel={t("composite_add_source")}
          onActivate={() =>
            update((d) => {
              const next = nextChild(d, options);
              return next ? { ...d, additionalSources: [...d.additionalSources, next] } : d;
            })
          }
        >
          {`+ ${t("composite_add_source")}`}
        </ShButton>
      </ShButtonSet>
    </>
  );

  const ownedRows = (): ReactNode => {
    const slots: { key: string; label: string; source: Doc; set(patch: Doc): void }[] = [];
    if (firstOnline)
      slots.push({
        key: "first",
        label: typeName(draft.sourceType),
        source: draft as unknown as Doc,
        set: (patch) => update((d) => ({ ...d, ...patch })),
      });
    draft.additionalSources.forEach((child, row) => {
      if (!isOnlineType(child?.type)) return;
      slots.push({
        key: `row-${row}`,
        label: typeName(child.type as ChildType),
        source: child,
        set: (patch) =>
          update((d) => ({
            ...d,
            additionalSources: d.additionalSources.map((s, i) => {
              if (i !== row) return s;
              const next: Doc = { ...s, ...patch };
              for (const k of ["excludeOwned", "excludeOwnedNonSteam", "hideOwnedNonSteamCloud"])
                if (next[k] !== true) delete next[k];
              return next;
            }),
          })),
      });
    });
    const named = slots.length > 1;
    return slots.map((slot) => {
      const owned = slot.source.excludeOwned === true;
      const nonSteam = owned && slot.source.excludeOwnedNonSteam === true;
      const cloud = nonSteam && slot.source.hideOwnedNonSteamCloud === true;
      return (
        <div key={slot.key}>
          {named ? <Hint strong>{slot.label}</Hint> : null}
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
          {owned ? (
            <ShToggleRow
              label={t("hide_owned_non_steam")}
              checked={nonSteam}
              indent={1}
              onChange={(v) =>
                slot.set({ excludeOwnedNonSteam: v, hideOwnedNonSteamCloud: v && cloud })
              }
            />
          ) : null}
          {nonSteam ? (
            <ShToggleRow
              label={t("hide_owned_non_steam_cloud")}
              checked={cloud}
              indent={2}
              onChange={(v) => slot.set({ hideOwnedNonSteamCloud: v })}
            />
          ) : null}
        </div>
      );
    });
  };

  const types = sourceTypes(externals.length > 0, onlineOn, draft.sourceType).map(typeOption);
  const sourceTab = (
    <>
      <ShDropdownRow
        label={t("source")}
        menuTitle={t("source")}
        line="thick"
        options={types}
        value={draft.sourceType}
        onChange={(v) => changeType(v as SourceType)}
      />
      {firstPicker()}
      {several ? orderFields(draft.sourceType, draft.primaryOrder, -1) : null}
      {draft.sourceType === "external" &&
      externals.find((e) => e.id === draft.externalSourceId)?.needsFocus ? (
        <ShRow
          label={t("context_aware_seed_label")}
          description={t("context_aware_seed_desc")}
          line="thick"
        />
      ) : null}
      {extraSources()}
      {ownedRows()}
      <ShToggleRow
        label={t("edit_dedupe_by_name")}
        checked={draft.dedupeByExactName}
        onChange={(v) => update((d) => ({ ...d, dedupeByExactName: v }))}
      />
      <SortField
        label={t("filter_mode")}
        options={mainSorts}
        sort={draft.sourceType === "filter" ? (draft.filter.sort ?? "alphabetical") : draft.sort}
        reverse={
          draft.sourceType === "filter" ? (draft.filter.sortReverse ?? false) : draft.sortReverse
        }
        onSort={(next: Sort) =>
          update((d) =>
            d.sourceType === "filter"
              ? { ...d, filter: { ...d.filter, sort: next } }
              : { ...d, sort: next },
          )
        }
        onReverse={(next: Reverse) =>
          update((d) =>
            d.sourceType === "filter"
              ? { ...d, filter: { ...d.filter, sortReverse: next } }
              : { ...d, sortReverse: next },
          )
        }
        chain
      />
      <HoldField
        sort={shownSort(draft)}
        hours={draft.randomHoldHours}
        onChange={(hours) => update((d) => ({ ...d, randomHoldHours: hours }))}
      />
      {manualShown ? (
        <SortField
          label={t("manual_base_sort")}
          options={baseSorts}
          sort={draft.manualBaseSort}
          reverse={draft.manualBaseSortReverse}
          onSort={(next) => update((d) => ({ ...d, manualBaseSort: next }))}
          onReverse={(next) => update((d) => ({ ...d, manualBaseSortReverse: next }))}
          chain
        />
      ) : null}
      <ShSliderRow
        label={t("limit")}
        value={draft.limit}
        min={1}
        max={SHELF_LIMIT_MAX}
        step={1}
        line="none"
        onChange={(v) => update((d) => ({ ...d, limit: v }))}
      />
    </>
  );

  const area = (
    key: string,
    name: string | undefined,
    tree: Condition | undefined,
    set: (tree?: Condition) => void,
    allowOnline: boolean,
  ) => (
    <div key={key} className="ds-editor-area">
      {name ? <Hint strong>{name}</Hint> : null}
      {several && !hasConditions(tree) ? <Hint>{t("composite_no_conditions")}</Hint> : null}
      <SavedFilterBar
        list="savedFilters"
        current={() => ({ condition: tree })}
        onApply={(found) => set(found.condition as Condition | undefined)}
      />
      <ConditionEditor tree={tree} onChange={set} allowOnlineFilters={allowOnline} />
    </div>
  );
  const combineName = t(
    draft.compositeCombine === "intersection"
      ? "composite_combine_intersection"
      : "composite_combine_union",
  );
  const joinedArea = (divided: boolean, allowOnline: boolean) => (
    <div className={divided ? "ds-editor-area ds-editor-area--divided" : "ds-editor-area"}>
      <Hint>{t("composite_combine_summary", { mode: combineName })}</Hint>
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
        allowOnlineFilters={allowOnline}
        only={JOINED_TYPES}
      />
    </div>
  );

  const plan = filterTabPlan(draft);
  const filterSlots = [
    ...(draft.sourceType === "filter"
      ? [
          {
            key: "first",
            tree: draft.condition,
            set: (tree?: Condition) => update((d) => ({ ...d, condition: tree })),
          },
        ]
      : []),
    ...draft.additionalSources.flatMap((s, row) =>
      s?.type === "filter"
        ? [
            {
              key: `row-${row}`,
              tree: ((s.filter ?? {}) as Doc).condition as Condition | undefined,
              set: (tree?: Condition) =>
                update((d) => ({
                  ...d,
                  additionalSources: d.additionalSources.map((c, i) => {
                    if (i !== row) return c;
                    const { condition: _drop, ...filter } = (c.filter ?? {
                      sort: "alphabetical",
                    }) as Doc;
                    return { ...c, filter: tree ? { ...filter, condition: tree } : filter };
                  }),
                })),
            },
          ]
        : [],
    ),
  ];
  const childSlots = [
    ...(plan.firstLocal || plan.firstOnline
      ? [
          {
            key: "first",
            online: plan.firstOnline,
            name: t(
              isOnlineType(draft.sourceType)
                ? `source_${draft.sourceType}`
                : draft.sourceType === "tab"
                  ? "source_tab"
                  : "source_collection",
            ),
            tree: draft.childFilter,
            set: (tree?: Condition) => update((d) => ({ ...d, childFilter: tree })),
          },
        ]
      : []),
    ...plan.onlineRows.map((row) => {
      const s = draft.additionalSources[row] as Doc;
      return {
        key: `row-${row}`,
        online: true,
        name: t(`source_${String(s.type)}`),
        tree: s.childFilter as Condition | undefined,
        set: (tree?: Condition) =>
          update((d) => ({
            ...d,
            additionalSources: d.additionalSources.map((c, i) => {
              if (i !== row) return c;
              const { childFilter: _drop, ...rest } = c;
              return tree ? { ...rest, childFilter: tree } : rest;
            }),
          })),
      };
    }),
  ];

  const editorTabs: EditorTab[] = [
    { id: "source", label: t("edit_tab_source"), content: sourceTab },
  ];
  if (filterSlots.length > 0) {
    const named = filterSlots.length > 1 || plan.joinedInFilters;
    editorTabs.push({
      id: "filters",
      label: t("edit_tab_filters"),
      icon: <FunnelIcon />,
      content: (
        <>
          {filterSlots.map((slot, i) =>
            area(
              slot.key,
              named ? `${t("source_filter")} ${i + 1}` : undefined,
              slot.tree,
              slot.set,
              false,
            ),
          )}
          {plan.joinedInFilters ? joinedArea(true, false) : null}
        </>
      ),
    });
  }
  if (plan.showTab && (childSlots.length > 0 || plan.showJoined)) {
    const named = childSlots.length > 1 || plan.showJoined;
    editorTabs.push({
      id: "childFilters",
      label: t(plan.label),
      icon: <FunnelIcon />,
      content: (
        <>
          {plan.allowOnline && draft.sharedChildFilter ? (
            <Hint>{t("composite_legacy_shared_filter")}</Hint>
          ) : null}
          {childSlots.map((slot) =>
            area(slot.key, named ? slot.name : undefined, slot.tree, slot.set, slot.online),
          )}
          {plan.showJoined ? joinedArea(childSlots.length > 0, plan.allowOnline) : null}
        </>
      ),
    });
  }
  const order = result.resolved;
  editorTabs.push(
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
            order,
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
          discount={{
            mode: draft.discountBadgeMode,
            focusMode: draft.discountBadgeFocusMode,
            set: (mode, focusMode) =>
              update((d) => ({ ...d, discountBadgeMode: mode, discountBadgeFocusMode: focusMode })),
          }}
          place={screen.places.shelfDisplay?.(facade, {
            smart: false,
            get: (field) => (draft as unknown as Doc)[field],
            set: (field, value) => update((d) => ({ ...d, [field]: value })),
          })}
        />
      ),
    },
    {
      id: "decoration",
      label: t("edit_tab_decoration"),
      content: (
        <DecorationTab
          cards={draft.syntheticCards}
          onCards={(next) => update((d) => ({ ...d, syntheticCards: next }))}
          onAdd={() => update((d) => withNewCard(d, focusedAt.current, result.resolved))}
        />
      ),
    },
    {
      id: "behavior",
      label: t("edit_tab_auto"),
      content: <AutoTab fields={draft} update={(patch) => update((d) => ({ ...d, ...patch }))} />,
    },
  );

  const highlighted = new Set(draft.highlightedAppIds);
  const look = useMemo(
    () => ({
      id: shelf.id,
      title: draft.title || newShelf,
      source: patch.source,
      sort: patch.sort,
      limit: draft.limit,
      syntheticCards: draft.syntheticCards,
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
    }),
    [shelf.id, draft, newShelf, patch.source, patch.sort],
  );
  const selection =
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
  const preview = ordering.active ? (
    <SourceOrderPreview
      look={look}
      row={orderingRow ?? -1}
      limit={(orderingChild(saved.source, orderingRow)?.limit as number | undefined) ?? undefined}
      ids={ordering.ids}
      onReorder={(next) => setOrderAt(orderingRow ?? -1, { manualOrder: ordering.placed(next) })}
    />
  ) : (
    <EditorPreview
      shelf={look}
      result={result}
      limit={draft.limit}
      manual={manualShown}
      manualOrder={draft.manualOrder}
      hiddenAppIds={draft.hiddenAppIds}
      highlighted={(id, index) =>
        draft.highlightAll || (draft.highlightFirst && index === 0) || highlighted.has(id)
      }
      sortingByHand={manualShown && tab === "source"}
      onReorder={(next) =>
        update((d) => {
          const { manualOrder, decorations } = reordered(next, d.syntheticCards);
          return { ...d, manualOrder, syntheticCards: decorations };
        })
      }
      marks={selection}
      onFocusCard={focusCard}
    />
  );

  return (
    <EditorFrame
      heading={t("editing", { name: String(shelf.title ?? "") })}
      title={draft.title}
      onTitle={(title) => update((d) => ({ ...d, title }))}
      count={result.count}
      tabs={editorTabs}
      active={tab}
      onTab={setTab}
      preview={preview}
      onSave={save}
      close={close}
    />
  );
}
