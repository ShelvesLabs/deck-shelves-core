// The editors' preview: the draft resolved as a save would write it, a moment after each change,
// and drawn as the Home's row with small cards and the editor's marks.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addedGames,
  cappedGames,
  effectiveOrder,
  type FoundLine,
  foundLine,
  lacksStoreData,
  moved,
  orderingShelf,
  PREVIEW_DELAY_MS,
  placedFirst,
  previewShelf,
  shownCount,
} from "../../editor/preview";
import { placedPrefix } from "../../editor/shelf-draft";
import { isOnlineSource } from "../../settings/sources";
import type { ShelfResult } from "../../shelves/resolve";
import type { SelectionMark } from "../shelf/cards";
import { ShelfRow } from "../shelf/row";
import { useScreen, useTexts } from "../screen";

type Doc = Record<string, unknown>;

export interface DraftResult {
  /** The games read, unset while the draft resolves. */
  readonly count: number | null;
  /** What the count line says of them, unset while the draft resolves. */
  readonly line: FoundLine | null;
  /** The games the preview shows, in the resolver's order. */
  readonly resolved: readonly number[];
  /** Some games wait for store data that is not there. */
  readonly missingData: boolean;
  /** The store was asked nothing: the games are what the records hold. */
  readonly kept: boolean;
  /** Resolves again with a new random draw. */
  refresh(): void;
}

export interface DraftAsked {
  /** The draft as a save writes it, over the stored shelf or smart shelf. */
  readonly saved: Doc;
  readonly smart: boolean;
  readonly limit: number;
  readonly manual: boolean;
  readonly manualOrder: readonly number[];
  readonly hiddenPickerOpen: boolean;
  /** A tab source with no tab picked resolves to nothing. */
  readonly empty?: boolean;
  /** The store is asked only once the draft is refreshed, never by opening or changing it. */
  readonly kept?: boolean;
}

// The draft as text, and whether it keeps to the records: until its refresh, and again once it
// changes.
function useKept(asked: DraftAsked, shelf: Doc) {
  const text = JSON.stringify(shelf);
  const latest = useRef(text);
  latest.current = text;
  const [refreshed, setRefreshed] = useState<string>();
  useEffect(() => () => setRefreshed((at) => (at === text ? undefined : at)), [text]);
  return {
    kept: asked.kept === true && refreshed !== text,
    ask: () => setRefreshed(latest.current),
  };
}

/** The text of a count that found no game: none matches, or the place gives no library to match. */
export function useNoGamesText(): string {
  const { facade } = useScreen();
  return useTexts()(facade.ports.library ? "preview_empty" : "place_without_library");
}

const NOTHING_FOUND: FoundLine = { key: "preview_empty", count: 0 };

/** The draft's result, resolved 500 ms after the last change, an earlier resolve cancelled. */
export function useDraftResult(asked: DraftAsked): DraftResult {
  const { facade } = useScreen();
  const [count, setCount] = useState<number | null>(null);
  const [line, setLine] = useState<FoundLine | null>(null);
  const [resolved, setResolved] = useState<readonly number[]>([]);
  const [missingData, setMissingData] = useState(false);
  const [draw, setDraw] = useState(0);
  const id = `${String(asked.saved.id ?? "")}-preview`;
  const draft = previewShelf(
    { ...asked.saved, id },
    asked.limit,
    asked.hiddenPickerOpen,
    asked.smart,
  );
  const { kept, ask } = useKept(asked, draft);
  // As text, so only a change to what resolves resolves again.
  const request = JSON.stringify({
    shelf: draft,
    kept,
    smart: asked.smart,
    empty: asked.empty === true,
    keep: shownCount(asked.limit, asked.manual, asked.manualOrder),
    draw,
  });
  useEffect(() => {
    const { shelf, smart, empty, keep, ...how } = JSON.parse(request) as {
      shelf: Doc;
      kept: boolean;
      smart: boolean;
      empty: boolean;
      keep: number;
    };
    setCount(null);
    setLine(null);
    if (empty) {
      setMissingData(false);
      setCount(0);
      setLine(NOTHING_FOUND);
      setResolved([]);
      return;
    }
    const controller = new AbortController();
    const timers = facade.ports.environment?.timers;
    const run = () =>
      void facade.preview(shelf, { smart, kept: how.kept, signal: controller.signal }).then(
        (result) => {
          if (controller.signal.aborted) return;
          setMissingData(lacksStoreData(result, shelf.source));
          setCount(result.ids.length);
          setLine(foundLine(result, shelf.source));
          setResolved(result.ids.slice(0, keep));
        },
        () => {
          if (controller.signal.aborted) return;
          setMissingData(false);
          setCount(0);
          setLine(NOTHING_FOUND);
          setResolved([]);
        },
      );
    const cancel = timers?.set(PREVIEW_DELAY_MS, run);
    return () => {
      controller.abort();
      cancel?.();
    };
  }, [facade, request]);
  usePreviewReads(id, asked, () => setDraw((n) => n + 1));
  return {
    count,
    line,
    resolved,
    missingData,
    kept,
    refresh() {
      facade.previewing.refresh(id, asked.saved, asked.smart, () => {
        ask();
        setDraw((n) => n + 1);
      });
    },
  };
}

// While open, the preview counts as a shelf on show for the fields the place loads, and a change
// of the data its draft reads, what the place loaded for it included, resolves it again.
function usePreviewReads(id: string, asked: DraftAsked, again: () => void) {
  const { facade } = useScreen();
  const reads = JSON.stringify([asked.saved, asked.smart]);
  const heard = useRef(again);
  heard.current = again;
  useEffect(() => {
    const [saved, smart] = JSON.parse(reads) as [Doc, boolean];
    facade.previewing.show(id, saved, smart);
    return facade.previewing.follow(saved, smart, () => heard.current());
  }, [facade, id, reads]);
  useEffect(() => () => facade.previewing.hide(id), [facade, id]);
}

export interface PreviewMarks {
  readonly mode?: "highlight" | "hidden";
  readonly picked?: ReadonlySet<number>;
  toggle?(appId: number): void;
}

// Without a game there is no row, but for the Refresh card of an online draft that lacks its data.
const drawsNothing = ({ resolved, missingData }: DraftResult, source: unknown) =>
  resolved.length === 0 && !(missingData && isOnlineSource(source));

/** The row under the editor's tabs. */
export function EditorPreview(p: {
  /** The shelf as the preview draws it: its own look fields, source and decorations. */
  shelf: Doc;
  result: DraftResult;
  limit: number;
  manual: boolean;
  manualOrder: readonly number[];
  hiddenAppIds: readonly number[];
  highlighted: (appId: number, index: number) => boolean;
  /** Under a manual sort on the Source tab, A grabs a card and the D-pad moves it. */
  sortingByHand: boolean;
  onReorder(order: number[]): void;
  marks: PreviewMarks;
  /** Hears which card took the focus, by its place among the row's cards. */
  onFocusCard?: (index: number) => void;
}) {
  const t = useTexts();
  const [grabbed, setGrabbed] = useState<number>();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const { onFocusCard } = p;
  useEffect(() => {
    if (!box || !onFocusCard) return;
    const heard = (event: Event) => {
      const card = (event.target as HTMLElement | null)?.closest?.(".ds-card");
      const at = card ? Array.from(box.querySelectorAll(".ds-card")).indexOf(card) : -1;
      if (at >= 0) onFocusCard(at);
    };
    box.addEventListener("focusin", heard);
    return () => box.removeEventListener("focusin", heard);
  }, [box, onFocusCard]);
  const decorations = (Array.isArray(p.shelf.syntheticCards) ? p.shelf.syntheticCards : []) as {
    position: number;
  }[];
  const added = useMemo(
    () => addedGames(p.manualOrder, p.result.resolved),
    [p.manualOrder, p.result.resolved],
  );
  const order = useMemo(
    () => effectiveOrder(p.result.resolved, p.manual, p.manualOrder, decorations),
    [p.result.resolved, p.manual, p.manualOrder, decorations],
  );
  const games = useMemo(() => cappedGames(order, p.limit, added), [order, p.limit, added]);
  // A move reorders the cards on screen, the decorations among them.
  const shown = useMemo(() => {
    const drawn = new Set(games);
    return order.filter((id) => id < 0 || drawn.has(id));
  }, [order, games]);
  useEffect(() => {
    if (!p.sortingByHand) setGrabbed(undefined);
  }, [p.sortingByHand]);

  const hidden = new Set(p.hiddenAppIds);
  const selections = new Map<number, SelectionMark>();
  games.forEach((id, index) => {
    const mark: SelectionMark | undefined =
      p.sortingByHand && grabbed === id
        ? "grabbed"
        : hidden.has(id)
          ? "hidden"
          : p.highlighted(id, index)
            ? "highlight"
            : added.has(id)
              ? "added"
              : undefined;
    if (mark) selections.set(id, mark);
  });
  const toggle = p.sortingByHand
    ? (id: number) => setGrabbed((held) => (held === id ? undefined : id))
    : p.marks.mode
      ? p.marks.toggle
      : undefined;
  const move = (id: number, step: -1 | 1) => {
    const next = moved(shown, id, step);
    if (next) p.onReorder(next);
    return true;
  };

  if (drawsNothing(p.result, p.shelf.source))
    return <div className="ds-editor-preview ds-editor-hint">{t("preview_loading")}</div>;
  const result: ShelfResult = {
    ids: games,
    state: "ready",
    absent: [],
    revision: games.join(","),
    from: new Map(),
    children: [],
    complete: true,
    cut: [],
  };
  return (
    <div className="ds-editor-preview" ref={setBox}>
      <ShelfRow
        shelf={p.shelf}
        smart={false}
        result={result}
        preview
        kept={p.result.kept}
        selections={selections}
        onToggleSelection={toggle}
        onRefresh={p.result.refresh}
        grabbed={grabbed}
        onMove={p.sortingByHand && grabbed !== undefined ? move : undefined}
      />
      {p.result.missingData ? (
        <div className="ds-editor-hint">{t("preview_missing_data")}</div>
      ) : null}
    </div>
  );
}

const ORDERING_DELAY_MS = 150;

/** One source of a composite sorted by hand, alone, its placed games first. */
export function useSourceOrdering(
  child: Doc | undefined,
  shelfId: string,
  hidden: readonly number[],
) {
  const { facade } = useScreen();
  const [base, setBase] = useState<readonly number[]>([]);
  const asked = child
    ? JSON.stringify(
        orderingShelf({ ...child, manualOrder: undefined }, `${shelfId}-preview-order`, hidden),
      )
    : "";
  useEffect(() => {
    setBase([]);
    if (!asked) return;
    const controller = new AbortController();
    const cancel = facade.ports.environment?.timers.set(
      ORDERING_DELAY_MS,
      () =>
        void facade
          .preview(JSON.parse(asked) as Doc, { kept: true, signal: controller.signal })
          .then(
            (result) => !controller.signal.aborted && setBase(result.ids),
            () => !controller.signal.aborted && setBase([]),
          ),
    );
    return () => {
      controller.abort();
      cancel?.();
    };
  }, [facade, asked]);
  const placed = child?.manualOrder as number[] | undefined;
  const ids = useMemo(() => placedFirst(base, placed), [base, placed]);
  return {
    active: child !== undefined,
    ids,
    /** Only the run up to the last moved game is kept. */
    placed: (next: readonly number[]) => placedPrefix(next, base),
  };
}

/** The preview while one source is arranged: its games alone in a row the user reorders. */
export function SourceOrderPreview(p: {
  look: Doc;
  row: number;
  limit?: number;
  ids: readonly number[];
  onReorder(order: number[]): void;
}) {
  const t = useTexts();
  const source = `${t("composite_source_label")} ${p.row + 2}`;
  const title = p.limit
    ? t("composite_source_ordering_limit", { source, limit: p.limit })
    : t("composite_source_ordering", { source });
  const result: DraftResult = {
    count: p.ids.length,
    line: null,
    resolved: p.ids,
    missingData: false,
    kept: true,
    refresh() {},
  };
  return (
    <EditorPreview
      shelf={{ ...p.look, title, hideShelfTitle: false, hideSeeMore: true, hideRefreshCard: true }}
      result={result}
      limit={p.ids.length}
      manual
      manualOrder={[]}
      hiddenAppIds={[]}
      highlighted={() => false}
      sortingByHand
      onReorder={p.onReorder}
      marks={{}}
    />
  );
}
