// The shelf in the editor: its sources, filters, decoration cards and what a save writes.
import { type ReactNode, useCallback, useRef, useState, useSyncExternalStore } from "react";
import { shelfChanges } from "../../editor/changed";
import { withNewCard } from "../../editor/decorations";
import { reordered } from "../../editor/preview";
import {
  filterTabPlan,
  orderingChild,
  primarySortKey,
  type ShelfDraft,
  shelfDraft,
  shownSort,
} from "../../editor/shelf-draft";
import { shelfPatch } from "../../editor/shelf-save";
import { isUnsupportedTab, offeredTabs } from "../../editor/tabs";
import type { LibraryList } from "../../ports";
import type { Presentation } from "../facade";
import { FunnelIcon } from "../icons";
import { DecorationTab } from "./decoration";
import {
  always,
  autoTab,
  type Base,
  type DiscountModes,
  displayTab,
  type Kind,
  type KindTab,
  key,
  saveShelf,
  useDrawn,
  visualTab,
} from "./kind";
import { SourceOrderPreview, useSourceOrdering } from "./preview";
import { ChildFiltersTab, FiltersTab, filterSlots, showsChildFilters } from "./shelf-filters";
import { parametersIn } from "./source-params";
import { type ShelfEditing, type ShelfOwn, SourceTab, setOrderAt } from "./shelf-source";

type Doc = Record<string, unknown>;

const NO_LISTS: readonly LibraryList[] = [];

function useLists(facade: Presentation) {
  const library = facade.ports.library;
  const subscribe = useCallback(
    (listener: () => void) => library?.subscribe(() => listener()) ?? (() => {}),
    [library],
  );
  const collections = useSyncExternalStore(subscribe, () => library?.collections() ?? NO_LISTS);
  const tabs = useSyncExternalStore(subscribe, () => library?.tabs() ?? NO_LISTS);
  return { collections, tabs };
}

function useShelfOwn(base: Base<ShelfDraft>): ShelfOwn {
  const { facade } = base.screen;
  const { collections, tabs: listed } = useLists(facade);
  const [orderingRow, setOrderingRow] = useState<number | null>(null);
  const focusedAt = useRef(0);
  const focusCard = useCallback((at: number) => {
    focusedAt.current = at;
  }, []);
  const externals = facade.choices.sources();
  const recipeIds = facade.choices.recipes().map((r) => r.id);
  const tabs = offeredTabs(listed).filter((item) => !isUnsupportedTab(item));
  const online = base.doc.onlineFeaturesEnabled === true;
  const options = {
    collections: collections.map((c) => c.id),
    tabs: tabs.map((item) => item.id),
    externals: externals.map((x) => x.id),
    recipes: recipeIds,
    online,
  };
  const lists = { collections, tabs, externals, recipeIds, online, options };
  return { lists, orderingRow, setOrderingRow, focusedAt, focusCard };
}

function firstShelfDraft(shelf: Doc, opening: { mode: "create" | "edit" }, facade: Presentation) {
  const library = facade.ports.library;
  return shelfDraft(shelf, {
    mode: opening.mode,
    collections: library?.collections() ?? NO_LISTS,
    tabs: offeredTabs(library?.tabs() ?? NO_LISTS),
    externalSources: facade.choices.sources(),
  });
}

const manualOf = (draft: ShelfDraft) => primarySortKey(shownSort(draft)) === "manual";

// A library section still to pick: the model takes no shelf on a section without a name.
const noSection = (draft: ShelfDraft) => draft.sourceType === "tab" && !draft.tab.trim();

// While "Arrange games" is on, the preview draws that source alone to order it by hand.
function useShelfPreview(e: ShelfEditing, row: ReactNode) {
  const { own, draft } = e;
  const saved = { ...e.shelf, ...e.patch };
  const child = e.tab === "source" ? orderingChild(saved.source, own.orderingRow) : undefined;
  const ordering = useSourceOrdering(child, String(e.shelf.id ?? ""), draft.hiddenAppIds);
  const drawn = useDrawn(SHELF_KIND, e);
  if (!ordering.active) return row;
  const at = own.orderingRow ?? -1;
  return (
    <SourceOrderPreview
      look={drawn}
      row={at}
      limit={child?.limit as number | undefined}
      ids={ordering.ids}
      onReorder={(next) => setOrderAt(e, at, { manualOrder: ordering.placed(next) })}
    />
  );
}

const discountOf = (e: ShelfEditing): DiscountModes => ({
  mode: e.draft.discountBadgeMode,
  focusMode: e.draft.discountBadgeFocusMode,
  set: (mode, focusMode) =>
    e.update((d) => ({ ...d, discountBadgeMode: mode, discountBadgeFocusMode: focusMode })),
});

const SHELF_TABS: readonly KindTab<ShelfDraft, ShelfOwn>[] = [
  {
    id: "source",
    label: key("edit_tab_source"),
    shows: always,
    content: (e) => <SourceTab e={e} />,
  },
  {
    id: "filters",
    label: key("edit_tab_filters"),
    icon: <FunnelIcon />,
    shows: (e) => filterSlots(e).length > 0,
    content: (e) => <FiltersTab e={e} />,
  },
  {
    id: "childFilters",
    label: (e) => filterTabPlan(e.draft).label,
    icon: <FunnelIcon />,
    shows: showsChildFilters,
    content: (e) => <ChildFiltersTab e={e} />,
  },
  visualTab(),
  displayTab(false, discountOf),
  {
    id: "decoration",
    label: key("edit_tab_decoration"),
    shows: always,
    content: (e) => (
      <DecorationTab
        cards={e.draft.syntheticCards}
        onCards={(next) => e.update((d) => ({ ...d, syntheticCards: next }))}
        onAdd={() => e.update((d) => withNewCard(d, e.own.focusedAt.current, e.result.resolved))}
      />
    ),
  },
  autoTab(),
];

export const SHELF_KIND: Kind<ShelfDraft, ShelfOwn> = {
  smart: false,
  tabs: SHELF_TABS,
  first: firstShelfDraft,
  useOwn: useShelfOwn,
  patch: (b, own) =>
    shelfPatch(b.draft, {
      highlightPickerOpen: b.pickers.highlight.open,
      hiddenPickerOpen: b.pickers.hidden.open,
      newShelf: b.t("new_shelf"),
      parametersOf: (id) => parametersIn(own.lists.externals, id),
    }),
  changes: shelfChanges,
  manual: manualOf,
  empty: (d) => noSection(d) && d.additionalSources.length === 0,
  unfinished: noSection,
  drawn: (draft, patch) => ({
    source: patch.source,
    sort: patch.sort,
    syntheticCards: draft.syntheticCards,
  }),
  reorder: (draft, next) => {
    const { manualOrder, decorations } = reordered(next, draft.syntheticCards);
    return { ...draft, manualOrder, syntheticCards: decorations };
  },
  heading: (e) => e.t("editing", { name: String(e.shelf.title ?? "") }),
  titleNote: () => undefined,
  save: (e) => saveShelf(e, "add"),
  usePreview: useShelfPreview,
  focusCard: (e) => e.own.focusCard,
};
