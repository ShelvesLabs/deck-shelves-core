// What a saved filter finds: its query resolved as the editors' previews resolve a draft, the count
// and the first twenty games as small cards.
import { FILTER_CARDS } from "../../editor/saved-filter";
import { filterShelf } from "../../shelves/saved-filters";
import { useTexts } from "../screen";
import { type DraftResult, EditorPreview, useDraftResult, useNoGamesText } from "../editor/preview";

type Doc = Record<string, unknown>;

const NONE: readonly number[] = [];

/** The filter's query resolved 500 ms after its last change; `blocked` counts nothing. */
export function useFilterResult(filter: Doc, blocked: boolean): DraftResult {
  return useDraftResult({
    saved: filterShelf(filter, FILTER_CARDS),
    smart: false,
    limit: FILTER_CARDS,
    manual: false,
    manualOrder: NONE,
    hiddenPickerOpen: false,
    empty: blocked,
  });
}

/** The count, as the shelf editor writes it. */
export function CountLine({ count }: { count: number | null }) {
  const t = useTexts();
  const none = useNoGamesText();
  const text =
    count === null
      ? t("preview_loading")
      : count === 0
        ? `⚠️ ${none}`
        : t("preview_count", { count });
  return (
    <div className="ds-editor-count" data-ds-empty={count === 0 ? "true" : undefined}>
      {text}
    </div>
  );
}

const quiet = () => false;
const still = () => {};

/** The first twenty games as the editors' small cards, which take no action. */
export function FilterCards(p: { result: DraftResult; note?: string }) {
  const t = useTexts();
  if (p.note) return <div className="ds-editor-hint">{p.note}</div>;
  if (p.result.count === 0) return null;
  return (
    <EditorPreview
      shelf={{ id: "filter-preview", title: t("filter_preview"), hideSeeMore: true }}
      result={p.result}
      limit={FILTER_CARDS}
      manual={false}
      manualOrder={NONE}
      hiddenAppIds={NONE}
      highlighted={quiet}
      sortingByHand={false}
      onReorder={still}
      marks={{}}
    />
  );
}
