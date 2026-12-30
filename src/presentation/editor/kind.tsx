// What every kind of shelf shares in the editor: the draft, the tab, the pickers of the look tabs,
// the preview resolved as a save would write it, the Visual, Display and Auto tabs, and the save
// through the shelf commands. A kind gives its draft, its own tabs and what its save writes.
import { type ReactNode, type RefObject, useMemo, useRef, useState } from "react";
import { previewLimit } from "../../editor/preview";
import type { Presentation } from "../facade";
import { EyeIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { EditorFrame, type EditorTab } from "./frame";
import { EditorPlace, type Levels, levelsOf } from "./levels";
import {
  type DiscountModes,
  DisplayTab,
  type LookDraft,
  type Picker,
  type Update,
  VisualTab,
} from "./look-tabs";
import { type DraftResult, EditorPreview, type PreviewMarks, useDraftResult } from "./preview";
import { type AutoFields, AutoTab, hasAutoRules } from "./rules";

type Doc = Record<string, unknown>;

export type ShelfKind = "shelf" | "smart";

export interface EditorOpening {
  readonly kind: ShelfKind;
  readonly mode: "create" | "edit";
  /** The tab to open on, when the shelf has it. */
  readonly tab?: string;
  /** A saved smart filter the smart shelf's draft takes, as the smart filter bar applies it. */
  readonly apply?: Doc;
  /** The smart shelf's fields edit a saved smart filter of this id, or a new one when empty. */
  readonly savedFilter?: string;
}

/** The fields every kind's draft holds. */
export interface EditedDraft extends LookDraft, AutoFields {
  readonly title: string;
  readonly limit: number;
  readonly unlimited: boolean;
  readonly manualOrder: readonly number[];
}

export interface Pickers {
  readonly highlight: Picker;
  readonly hidden: Picker;
  readonly pattern: "odd" | "even" | null;
  setPattern(mode: "odd" | "even" | null): void;
  /** The highlighted games before a pattern, put back when it goes. */
  readonly before: RefObject<readonly number[] | null>;
}

/** The open editor before the kind's own state. */
export interface Base<D extends EditedDraft> {
  readonly screen: Screen;
  readonly t: Translate;
  readonly doc: Doc;
  readonly levels: Levels;
  readonly shelf: Doc;
  readonly opening: EditorOpening;
  readonly draft: D;
  readonly update: Update<D>;
  readonly tab: string;
  setTab(id: string): void;
  readonly pickers: Pickers;
  /** The draft and pickers the shelf opened with, before any edit. */
  readonly opened: { readonly draft: D; readonly pickers: Pickers };
  close(): void;
}

/** What a save would write of a draft. */
export interface Written<D> {
  readonly draft: D;
  readonly patch: Doc;
}

/** The open editor as its tabs and preview read it. */
export interface Editing<D extends EditedDraft, X> extends Base<D> {
  readonly own: X;
  /** What a save writes over the stored shelf. */
  readonly patch: Doc;
  readonly result: DraftResult;
}

export interface KindTab<D extends EditedDraft, X> {
  readonly id: string;
  /** The text key of the tab's name. */
  label(e: Editing<D, X>): string;
  readonly icon?: ReactNode;
  shows(e: Editing<D, X>): boolean;
  content(e: Editing<D, X>): ReactNode;
}

export interface Kind<D extends EditedDraft, X> {
  /** Resolved, told to the place and given to the edition's rows as a smart shelf. */
  readonly smart: boolean;
  /** The tabs in their order, each shown while the shelf has it. */
  readonly tabs: readonly KindTab<D, X>[];
  first(shelf: Doc, opening: EditorOpening, facade: Presentation): D;
  /** The kind's own state and lists, held beside the draft. */
  useOwn(base: Base<D>): X;
  /** Every field the draft writes. */
  patch(base: Base<D>, own: X): Doc;
  /** The fields to write over the stored shelf, from what it opened with. */
  changes(stored: Doc, now: Written<D>, opened: Written<D>): Doc;
  /** Whether the preview shows the games in the manual order. */
  manual(draft: D): boolean;
  /** A draft that resolves to nothing without asking. */
  empty(draft: D): boolean;
  /** A draft with a choice still to make, which no save writes. */
  unfinished(draft: D): boolean;
  /** The source, sort and cards the preview draws the draft with. */
  drawn(draft: D, patch: Doc): Doc;
  reorder(draft: D, next: readonly number[]): D;
  heading(e: Editing<D, X>): string;
  titleNote(e: Editing<D, X>): { readonly text: string; readonly times: number } | undefined;
  save(e: Editing<D, X>): void;
  /** The preview, given the draft's row. */
  usePreview(e: Editing<D, X>, row: ReactNode): ReactNode;
  /** Hears which card of the preview took the focus. */
  focusCard(e: Editing<D, X>): ((at: number) => void) | undefined;
}

export const always = () => true;
export const key = (text: string) => () => text;

const picked = (ids: unknown) => Array.isArray(ids) && ids.length > 0;

function usePickers(shelf: Doc): Pickers {
  const [highlightOpen, setHighlightOpen] = useState(picked(shelf.highlightedAppIds));
  const [hiddenOpen, setHiddenOpen] = useState(picked(shelf.hiddenAppIds));
  const [pattern, setPattern] = useState<"odd" | "even" | null>(null);
  const before = useRef<readonly number[] | null>(null);
  return {
    highlight: { open: highlightOpen, setOpen: setHighlightOpen },
    hidden: { open: hiddenOpen, setOpen: setHiddenOpen },
    pattern,
    setPattern,
    before,
  };
}

// The pickers' own state says whether each list is written, as the shelf opened.
const openedPickers = (pickers: Pickers, shelf: Doc): Pickers => ({
  ...pickers,
  highlight: { ...pickers.highlight, open: picked(shelf.highlightedAppIds) },
  hidden: { ...pickers.hidden, open: picked(shelf.hiddenAppIds) },
});

function firstTab<D extends EditedDraft, X>(kind: Kind<D, X>, asked: string | undefined) {
  return kind.tabs.some((tab) => tab.id === asked) ? String(asked) : "source";
}

interface Opened {
  readonly shelf: Doc;
  readonly opening: EditorOpening;
  readonly close: () => void;
}

function useBase<D extends EditedDraft, X>(kind: Kind<D, X>, p: Opened): Base<D> {
  const screen = useScreen();
  const t = useTexts();
  const doc = (useReading(screen.facade.document) ?? {}) as Doc;
  const [draft, setDraft] = useState<D>(() => kind.first(p.shelf, p.opening, screen.facade));
  const [first] = useState<D>(() =>
    kind.first(p.shelf, { ...p.opening, apply: undefined }, screen.facade),
  );
  const [tab, setTab] = useState(() => firstTab(kind, p.opening.tab));
  const pickers = usePickers(p.shelf);
  const { shelf, opening, close } = p;
  const levels = levelsOf(doc);
  const base = { screen, t, doc, levels, shelf, opening, draft, tab, setTab, pickers };
  const opened = { draft: first, pickers: openedPickers(pickers, shelf) };
  return { ...base, opened, update: setDraft, close };
}

// A new shelf is written whole; a stored one, only where the edit changed it.
function patchOf<D extends EditedDraft, X>(kind: Kind<D, X>, base: Base<D>, own: X): Doc {
  const patch = kind.patch(base, own);
  if (base.opening.mode === "create") return patch;
  const { opened, draft, shelf } = base;
  const before = kind.patch({ ...base, ...opened }, own);
  return kind.changes(shelf, { draft, patch }, { draft: opened.draft, patch: before });
}

function useEditing<D extends EditedDraft, X>(kind: Kind<D, X>, p: Opened): Editing<D, X> {
  const base = useBase(kind, p);
  const own = kind.useOwn(base);
  const patch = patchOf(kind, base, own);
  const { draft, pickers } = base;
  const result = useDraftResult({
    saved: { ...base.shelf, ...patch },
    smart: kind.smart,
    limit: previewLimit(draft),
    manual: kind.manual(draft),
    manualOrder: draft.manualOrder,
    hiddenPickerOpen: pickers.hidden.open,
    empty: kind.empty(draft),
    kept: true,
  });
  return { ...base, own, patch, result };
}

/** The editor of one kind of shelf in the editors' frame. */
export function KindEditor<D extends EditedDraft, X>(p: Opened & { kind: Kind<D, X> }) {
  const { kind } = p;
  const e = useEditing(kind, p);
  const preview = kind.usePreview(e, <DraftPreview kind={kind} e={e} />);
  return (
    <EditorPlace>
      <EditorFrame
        heading={kind.heading(e)}
        title={e.draft.title}
        onTitle={(title) => e.update((d) => ({ ...d, title }))}
        line={e.result.line}
        tabs={shownTabs(kind, e)}
        active={e.tab}
        onTab={e.setTab}
        preview={preview}
        onSave={kind.unfinished(e.draft) ? undefined : () => kind.save(e)}
        close={e.close}
        titleNote={kind.titleNote(e)}
      />
    </EditorPlace>
  );
}

function shownTabs<D extends EditedDraft, X>(kind: Kind<D, X>, e: Editing<D, X>): EditorTab[] {
  return kind.tabs
    .filter((tab) => tab.shows(e))
    .map((tab) => ({
      id: tab.id,
      label: e.t(tab.label(e)),
      icon: tab.icon,
      content: tab.content(e),
    }));
}

const LOOK_FIELDS = [
  "hideShelfTitle",
  "hideStatusLine",
  "hideNewBadge",
  "hideCompatIcons",
  "hideNonSteamBadge",
  "hideGameNames",
  "hideInstallIndicator",
  "hideSeeMore",
  "hideRefreshCard",
  "hideDiscountBadge",
  "highlightFirst",
  "highlightAll",
  "highlightedAppIds",
] as const;

// The shelf as the preview draws it, the same object while nothing it reads changes.
export function useDrawn<D extends EditedDraft, X>(kind: Kind<D, X>, e: Editing<D, X>): Doc {
  const { draft, patch } = e;
  const id = e.shelf.id;
  const title = draft.title || e.t("new_shelf");
  const { source, sort } = { ...e.shelf, ...patch };
  return useMemo(() => {
    const look = Object.fromEntries(
      LOOK_FIELDS.map((field) => [field, (draft as unknown as Doc)[field]]),
    );
    const { limit, unlimited } = draft;
    return { id, title, ...kind.drawn(draft, { source, sort }), limit, unlimited, ...look };
  }, [kind, draft, id, title, source, sort]);
}

function toggled(ids: readonly number[], id: number) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

function highlightMarks<D extends EditedDraft, X>(e: Editing<D, X>): PreviewMarks {
  return {
    mode: "highlight",
    toggle: (id: number) => {
      e.pickers.setPattern(null);
      e.pickers.before.current = null;
      e.update((d) => ({ ...d, highlightedAppIds: toggled(d.highlightedAppIds, id) }));
    },
  };
}

function hiddenMarks<D extends EditedDraft, X>(e: Editing<D, X>): PreviewMarks {
  return {
    mode: "hidden",
    toggle: (id: number) => e.update((d) => ({ ...d, hiddenAppIds: toggled(d.hiddenAppIds, id) })),
  };
}

/** A card in the preview picks a highlighted game on Visual, a hidden one on Display. */
function marksOf<D extends EditedDraft, X>(e: Editing<D, X>): PreviewMarks {
  const picks = (tab: string, picker: Picker, id: string) =>
    e.tab === tab && picker.open && e.levels.shows(id);
  if (picks("visual", e.pickers.highlight, "shelf:highlightedAppIds")) return highlightMarks(e);
  if (picks("display", e.pickers.hidden, "shelf:hiddenAppIds")) return hiddenMarks(e);
  return {};
}

function DraftPreview<D extends EditedDraft, X>({
  kind,
  e,
}: {
  kind: Kind<D, X>;
  e: Editing<D, X>;
}) {
  const { draft } = e;
  const drawn = useDrawn(kind, e);
  const manual = kind.manual(draft);
  const highlighted = new Set(draft.highlightedAppIds);
  return (
    <EditorPreview
      shelf={drawn}
      result={e.result}
      limit={previewLimit(draft)}
      manual={manual}
      manualOrder={draft.manualOrder}
      hiddenAppIds={draft.hiddenAppIds}
      highlighted={(id, index) =>
        draft.highlightAll || (draft.highlightFirst && index === 0) || highlighted.has(id)
      }
      sortingByHand={manual && e.tab === "source"}
      onReorder={(next) => e.update((d) => kind.reorder(d, next))}
      marks={marksOf(e)}
      onFocusCard={kind.focusCard(e)}
    />
  );
}

/** Writes a new shelf first in its list, or the edit in one save; the dialog closes at once. */
export function saveShelf<D extends EditedDraft, X>(e: Editing<D, X>, add: "add" | "addSmart") {
  const { screen, shelf, patch, t } = e;
  const { commands } = screen.facade;
  e.close();
  if (e.opening.mode === "create") {
    void commands[add]({ ...shelf, ...patch }).then((row) => {
      if (row) toast(screen, "success", t("toast_shelf_created"), "shelves");
    });
    return;
  }
  void commands.change(String(shelf.id), patch).then(() => {
    toast(screen, "success", t("toast_shelf_saved"), "shelves");
  });
}

export function visualTab<D extends EditedDraft, X>(): KindTab<D, X> {
  return {
    id: "visual",
    label: key("edit_tab_visual"),
    shows: always,
    content: (e) => (
      <VisualTab
        draft={e.draft}
        update={e.update}
        levels={e.levels}
        highlight={e.pickers.highlight}
        pattern={{
          mode: e.pickers.pattern,
          order: e.result.resolved,
          before: e.pickers.before,
          set: (mode, picks) => {
            e.pickers.setPattern(mode);
            e.update((d) => ({ ...d, highlightedAppIds: [...picks] }));
          },
        }}
      />
    ),
  };
}

export type { DiscountModes };

/** The Display tab; `discount` gives the discount badge's modes to a kind that keeps them. */
export function displayTab<D extends EditedDraft, X>(
  smart: boolean,
  discount?: (e: Editing<D, X>) => DiscountModes,
): KindTab<D, X> {
  return {
    id: "display",
    label: key("edit_tab_display"),
    icon: <EyeIcon />,
    shows: always,
    content: (e) => (
      <DisplayTab
        draft={e.draft}
        update={e.update}
        levels={e.levels}
        hidden={e.pickers.hidden}
        switches={e.screen.places.shelfMenuDisplay?.(e.screen.facade, smart)}
        discount={discount?.(e)}
        place={e.screen.places.shelfDisplay?.(e.screen.facade, {
          smart,
          get: (field) => (e.draft as unknown as Doc)[field],
          set: (field, value) => e.update((d) => ({ ...d, [field]: value })),
        })}
      />
    ),
  };
}

export function autoTab<D extends EditedDraft, X>(): KindTab<D, X> {
  return {
    id: "behavior",
    label: key("edit_tab_auto"),
    shows: (e) => e.levels.shows("shelf:autoPin") || hasAutoRules(e.draft),
    content: (e) => (
      <AutoTab
        fields={e.draft}
        levels={e.levels}
        update={(patch) => e.update((d) => ({ ...d, ...patch }))}
      />
    ),
  };
}
