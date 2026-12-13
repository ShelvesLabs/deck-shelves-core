// A saved filter's preview: its summary, description, source, count and first games, with Create
// shelf, Edit and Close; and the shelf drafts Create shelf opens.
import { ShButton, ShButtonSet, ShModal } from "@shelveslabs/ui";
import {
  FILTER_CARDS,
  shelfFromFilter,
  smartFromFilter,
  sourceValue,
} from "../../editor/saved-filter";
import type { SavedFilterList } from "../../shelves/saved-filters";
import { openEditor } from "../editor/editor";
import { EditorPreview, useDraftResult } from "../editor/preview";
import { type Screen, useScreen, useTexts } from "../screen";
import { openFilterDialog } from "./filter-dialog";
import { CountLine, FilterCards, useFilterResult } from "./games";
import { useFilterSources } from "./sources";
import { useFilterSummary } from "./summary";

type Doc = Record<string, unknown>;

const random = (screen: Screen) => screen.facade.ports.environment?.random ?? Math.random;

/** Opens the editor on a new shelf holding the filter, or on a new smart shelf with the smart
 *  filter's fields; nothing is saved until the editor saves. */
export function createShelfFrom(screen: Screen, list: SavedFilterList, filter: Doc): void {
  if (list === "savedSmartFilters") {
    openEditor(screen, smartFromFilter(filter, random(screen)), {
      kind: "smart",
      mode: "create",
      apply: filter,
    });
    return;
  }
  openEditor(screen, shelfFromFilter(filter, random(screen)), { kind: "shelf", mode: "create" });
}

/** Opens the editor of a saved filter or saved smart filter. */
export function editFilter(screen: Screen, list: SavedFilterList, filter?: Doc): void {
  if (list === "savedFilters") {
    openFilterDialog(screen, filter);
    return;
  }
  const shelf = smartFromFilter(filter ?? { mode: "custom" }, random(screen));
  openEditor(screen, filter ? { ...shelf, id: filter.id } : shelf, {
    kind: "smart",
    mode: filter ? "edit" : "create",
    apply: filter,
    savedFilter: filter ? String(filter.id) : "",
  });
}

export function openFilterDetails(screen: Screen, list: SavedFilterList, filter: Doc): void {
  screen.open((close) => <FilterDetails list={list} filter={filter} close={close} />);
}

function PreviewButtons(p: { list: SavedFilterList; filter: Doc; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const then = (run: () => void) => () => {
    p.close();
    run();
  };
  return (
    <ShButtonSet fill>
      <ShButton
        shape="wide"
        variant="primary"
        onActivate={then(() => createShelfFrom(screen, p.list, p.filter))}
      >
        {t("filter_create_shelf")}
      </ShButton>
      <ShButton shape="wide" onActivate={then(() => editFilter(screen, p.list, p.filter))}>
        {t("filter_edit")}
      </ShButton>
      <ShButton shape="wide" onActivate={p.close}>
        {t("close")}
      </ShButton>
    </ShButtonSet>
  );
}

function FilterDetails(p: { list: SavedFilterList; filter: Doc; close: () => void }) {
  const summary = useFilterSummary();
  const smart = p.list === "savedSmartFilters";
  return (
    <ShModal
      title={String(p.filter.name ?? "")}
      size="full"
      onCancel={p.close}
      closeModal={p.close}
      actions={<PreviewButtons list={p.list} filter={p.filter} close={p.close} />}
    >
      <div className="ds-editor-heading">{summary(p.filter, smart)}</div>
      {p.filter.description ? (
        <div className="ds-editor-hint">{String(p.filter.description)}</div>
      ) : null}
      {smart ? <SmartGames filter={p.filter} /> : <FilterGames filter={p.filter} />}
    </ShModal>
  );
}

function FilterGames({ filter }: { filter: Doc }) {
  const t = useTexts();
  const sources = useFilterSources(t, filter.source as Doc | undefined);
  const value = sourceValue(filter.source as Doc | undefined);
  const blocked = sources.blocked(value);
  const result = useFilterResult(filter, !!blocked);
  return (
    <>
      <div className="ds-editor-hint">
        {t("filter_preview_source_line", { source: sources.nameOf(value) })}
      </div>
      <CountLine count={blocked ? 0 : result.count} />
      <FilterCards
        result={result}
        note={blocked === "online" ? t("filter_online_needed") : undefined}
      />
    </>
  );
}

const NONE: readonly number[] = [];
const quiet = () => false;
const still = () => {};

// A saved smart filter resolves as a smart shelf of its fields.
function SmartGames({ filter }: { filter: Doc }) {
  const t = useTexts();
  const shelf = { ...filter, id: `${String(filter.id ?? "")}-filter`, title: "" };
  const result = useDraftResult({
    saved: shelf,
    smart: true,
    limit: FILTER_CARDS,
    manual: false,
    manualOrder: NONE,
    hiddenPickerOpen: false,
  });
  return (
    <>
      <CountLine count={result.count} />
      {result.count === 0 ? null : (
        <EditorPreview
          shelf={{ id: shelf.id, title: t("filter_preview"), hideSeeMore: true }}
          result={result}
          limit={FILTER_CARDS}
          manual={false}
          manualOrder={NONE}
          hiddenAppIds={NONE}
          highlighted={quiet}
          sortingByHand={false}
          onReorder={still}
          marks={{}}
        />
      )}
    </>
  );
}
