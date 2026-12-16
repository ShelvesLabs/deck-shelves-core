// The pieces every section of the panel is made of: what the panel knows of the document, a
// section that remembers whether it was open, and the rows bound to one preference each.
import {
  createShSectionMemory,
  ShCircleButton,
  ShDropdownRow,
  type ShChoiceOption,
  ShKeptSection,
  type ShSectionMemory,
  ShSliderRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { hiddenRowKeys } from "../../settings/level";
import type { ColumnControl } from "../column/column";
import type { Presentation } from "../facade";
import { Target, useOpenedBySeek } from "../search-field";
import { EyeIcon, EyeOffIcon } from "../icons";
import { useMeanwhile } from "../native/kept";
import { useKeptOpen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { isRowTarget, rowTarget, sectionTarget } from "./targets";

type Doc = Record<string, unknown>;

/** The rows a hidden row takes with it, by its key. */
const PARENTS: Readonly<Record<string, string>> = {
  shelfHeroBackground: "hideRecents",
  recentsReplaceSource: "hideRecents",
  onlineWishlistEnabled: "onlineFeaturesEnabled",
  onlineMetadataEnabled: "onlineFeaturesEnabled",
  onlinePriceSortEnabled: "onlineFeaturesEnabled",
  onlineHideOwnedGames: "onlineFeaturesEnabled",
  onlineHideOwnedNonSteam: "onlineHideOwnedGames",
  onlineHideOwnedNonSteamCloud: "onlineHideOwnedNonSteam",
  smartShelvesAtBottom: "smartShelvesEnabled",
  smartSurpriseMe: "smartShelvesEnabled",
  nativeHideQuickSettings: "nativeAreaQuickSettings",
  nativeHideNotifications: "nativeAreaNotifications",
  notificationsUnreadDotHidden: "nativeAreaNotifications",
};

export function hiddenWithParents(key: string, hidden: readonly string[]): boolean {
  if (hidden.includes(key)) return true;
  const parent = PARENTS[key];
  return parent ? hiddenWithParents(parent, hidden) : false;
}

// A row the client's tab mirrors shows in the panel while that tab's section is away.
const hiddenInPanel = (key: string, hidden: readonly string[], meanwhile: ReadonlySet<string>) =>
  !meanwhile.has(key) && hiddenWithParents(key, hidden);

/** How an edition's rows join the panel or the column: `row` leaves a row out of the panel while
 *  the user hid it, and gives it its eye in the column. */
export interface PlaceRows {
  /** Whether the rows are in the sidecar column rather than the panel. */
  readonly column: boolean;
  /** Wraps an edition's row so the panel's hidden rows leave it out. */
  row(key: string, node: ReactNode): ReactNode;
  /** Asks one question the way the screen's own dialogs do; the answer closes it. */
  confirm(question: PlaceQuestion): () => void;
}

/** A question an edition's row asks: plain texts, so an edition needs none of the UI library's
 *  types. */
export interface PlaceQuestion {
  /** The question's heading. */
  readonly title: string;
  /** More words under the heading. */
  readonly description?: string;
  /** The label of the button that confirms. */
  readonly confirmLabel: string;
  /** The label of the button that cancels. */
  readonly cancelLabel?: string;
  /** A hint shown with the confirming button. */
  readonly confirmHint?: string;
  /** Runs when the user confirms. */
  readonly onConfirm: () => void;
}

/** A shelf editor's draft, field by field, for an edition's rows in it. */
export interface DraftFields {
  /** Whether the draft is a smart shelf. */
  readonly smart: boolean;
  /** A field of the draft. */
  get(field: string): unknown;
  /** Changes a field of the draft. */
  set(field: string, value: unknown): void;
}

/** An edition's item in a documentation overview group: after the core's item of the text key
 *  `after`, first with `"start"`, and at the group's end without one or with a key it lacks. */
export interface OverviewItem {
  readonly text: ReactNode;
  readonly after?: string;
}

/** A switch of one of the shelf's own fields, in the edition's words. */
export interface ShelfSwitch {
  readonly field: string;
  readonly label: string;
}

/** What an edition draws in the panel's, the column's, the shelf editors' and the pages' named
 *  places, with its own texts. */
export interface PanelPlaces {
  /** At the start of the Experimental section. */
  readonly experimental?: (facade: Presentation, rows: PlaceRows) => ReactNode;
  /** After the row that hides the compatibility icons. */
  readonly afterCompatIcons?: (facade: Presentation, rows: PlaceRows) => ReactNode;
  /** In a shelf editor's Display tab, after the row that hides the Refresh card. */
  readonly shelfDisplay?: (facade: Presentation, draft: DraftFields) => ReactNode;
  /** In a shelf menu's Display group, after the switch that hides the compatibility icons. */
  readonly shelfMenuDisplay?: (facade: Presentation, smart: boolean) => readonly ShelfSwitch[];
  /** In the Diagnostics section's software block, after the system line; `refreshes` counts the
   *  section's refresh presses, so the rows read theirs again. */
  readonly diagnosticsSoftware?: (facade: Presentation, refreshes: number) => ReactNode;
  /** In the Diagnostics section, after the software block. */
  readonly diagnostics?: (facade: Presentation, refreshes: number) => ReactNode;
  /** More items of one of the documentation overview's feature groups, by the group's text key. */
  readonly overviewFeatures?: (
    facade: Presentation,
    group: string,
  ) => readonly (ReactNode | OverviewItem)[];
  /** The text of a tour step whose text names other parties (`layout`, `tools`); without it the
   *  step shows its title alone. */
  readonly tourText?: (facade: Presentation, step: string) => ReactNode;
}

export interface PanelState {
  /** The sections' open state, kept by id across the panel's openings. */
  readonly sections: ShSectionMemory;
  readonly places: PanelPlaces;
  /** The column beside the panel, when the place lets a row open it. */
  readonly column?: ColumnControl;
}

export const PanelContext = createContext<PanelState>({
  sections: createShSectionMemory(),
  places: {},
});

export interface PanelView {
  readonly facade: Presentation;
  readonly t: Translate;
  readonly doc: Doc;
  /** The Home failed to mount. */
  readonly failed: boolean;
  readonly light: boolean;
  readonly advanced: boolean;
  /** The column beside the panel, where every row and section shows with its eye. */
  readonly column: boolean;
  isHidden(key: string): boolean;
  set(field: string, value: unknown): void;
}

const ViewContext = createContext<PanelView | undefined>(undefined);
export const ViewProvider = ViewContext.Provider;

export function usePanelView(): PanelView {
  const view = useContext(ViewContext);
  if (!view) throw new Error("a panel row drawn outside the panel");
  return view;
}

/** The view over the shown document; undefined until it arrives. The column reads a row hidden
 *  only by its own key, the panel by its parents' too. */
export function usePanelDocument(column = false): PanelView | undefined {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useReading(facade.document) as Doc | undefined;
  const failure = useReading({
    current: () => facade.mounts.failure("home"),
    subscribe: facade.mounts.subscribe,
  });
  const meanwhile = useMeanwhile(facade);
  if (!doc) return undefined;
  const hidden = hiddenRowKeys(Array.isArray(doc.qamHiddenToggles) ? doc.qamHiddenToggles : []);
  return {
    facade,
    t,
    doc,
    failed: failure !== undefined,
    light: doc.lightModeEnabled === true,
    advanced: doc.advancedModeEnabled === true,
    column,
    isHidden: column
      ? (key) => hidden.includes(key)
      : (key) => hiddenInPanel(key, hidden, meanwhile.keys),
    set: (field, value) => void facade.preferences.set(field, value),
  };
}

function Eye(p: { hidden: boolean; onToggle: () => void }) {
  const { t } = usePanelView();
  return (
    <ShCircleButton
      icon={p.hidden ? <EyeOffIcon /> : <EyeIcon />}
      label={t(p.hidden ? "qam_show" : "qam_hide")}
      pressed={!p.hidden}
      onActivate={p.onToggle}
    />
  );
}

/** A row's eye in the column: whether the panel shows the row. */
export function RowEye({ hideKey }: { hideKey: string }) {
  const { facade, isHidden } = usePanelView();
  const hidden = isHidden(hideKey);
  return <Eye hidden={hidden} onToggle={() => void facade.preferences.hideRow(hideKey, !hidden)} />;
}

function SectionEye({ id }: { id: string }) {
  const { facade, doc } = usePanelView();
  const hidden = Array.isArray(doc.qamHiddenSections) && doc.qamHiddenSections.includes(id);
  return <Eye hidden={hidden} onToggle={() => void facade.preferences.hideSection(id, !hidden)} />;
}

/** The eye a row takes in the column; none in the panel. */
export function useEye(hideKey: string): ReactNode {
  return usePanelView().column ? <RowEye hideKey={hideKey} /> : undefined;
}

/** Rows hidden together by one key: left out of the panel while hidden, with one eye in the
 *  column. */
export function Hideable({ hideKey, children }: { hideKey: string; children: ReactNode }) {
  const view = usePanelView();
  if (!view.column) return view.isHidden(hideKey) ? null : children;
  return (
    <div className="ds-hide-row">
      <div className="ds-hide-row__rows">{children}</div>
      <RowEye hideKey={hideKey} />
    </div>
  );
}

/** The rows a place of the edition draws with. */
export function usePlaceRows(): PlaceRows {
  const view = usePanelView();
  const screen = useScreen();
  return {
    column: view.column,
    confirm: (question) => screen.confirm(question),
    row: (key, node) => (
      <Hideable key={key} hideKey={key}>
        {node}
      </Hideable>
    ),
  };
}

const sectionHidden = (doc: Doc, id: string) =>
  Array.isArray(doc.qamHiddenSections) && (doc.qamHiddenSections as string[]).includes(id);

/** A hidden section the panel draws while the client's tab lacks its section: whole when the tab
 *  stands in for all of it, otherwise only the rows that tab mirrors. */
function SectionRows({ id, children }: { id: string; children: ReactNode }) {
  const view = useContext(ViewContext);
  const meanwhile = useMeanwhile(useScreen().facade);
  if (!view || view.column || !sectionHidden(view.doc, id) || meanwhile.whole.has(id))
    return children;
  return (
    <ViewProvider value={{ ...view, isHidden: (key) => !meanwhile.keys.has(key) }}>
      {children}
    </ViewProvider>
  );
}

export function Section(p: {
  id: string;
  icon: ReactNode;
  title: string;
  count: number;
  initialOpen?: boolean;
  children: ReactNode;
}) {
  const { sections } = useContext(PanelContext);
  const column = useContext(ViewContext)?.column === true;
  // Until the user chooses, the section opens as its count was when it was first drawn.
  const [byDefault] = useState(() => p.initialOpen ?? p.count > 0);
  const open = useKeptOpen(sections, p.id, byDefault);
  useOpenedBySeek(sectionTarget(p.id), open, () => sections.keep(p.id, true));
  return (
    <Target id={sectionTarget(p.id)}>
      <ShKeptSection
        id={p.id}
        memory={sections}
        defaultOpen={byDefault}
        icon={p.icon}
        title={p.title}
        count={p.count > 0 ? p.count : undefined}
        countOnlyClosed
        after={column ? <SectionEye id={p.id} /> : undefined}
      >
        <SectionRows id={p.id}>{p.children}</SectionRows>
      </ShKeptSection>
    </Target>
  );
}

/** A short line under a row, with an optional icon before it. */
export function Note({
  icon,
  center,
  children,
}: {
  icon?: ReactNode;
  center?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={center ? "ds-note ds-note--center" : "ds-note"}>
      {icon}
      <span>{children}</span>
    </div>
  );
}

interface ToggleProps {
  field: string;
  label: string;
  /** The key the column hides it by, when it is not the field. */
  hideKey?: string;
  checked?: boolean;
  disabled?: boolean;
  /** Disabled while the Home failed to mount. */
  failedOff?: boolean;
  indent?: number;
  onChange?: (value: boolean) => void;
}

const failedOffNow = (p: ToggleProps, view: PanelView) =>
  p.failedOff === true && view.failed && !view.column;

function ToggleRow({ p, eye }: { p: ToggleProps; eye: ReactNode }) {
  const view = usePanelView();
  return (
    <ShToggleRow
      label={p.label}
      checked={p.checked ?? view.doc[p.field] === true}
      disabled={p.disabled || failedOffNow(p, view)}
      indent={p.indent}
      after={eye}
      onChange={p.onChange ?? ((value) => view.set(p.field, value))}
    />
  );
}

export function Toggle(p: ToggleProps) {
  const view = usePanelView();
  const key = p.hideKey ?? p.field;
  const eye = useEye(key);
  if (!view.column && view.isHidden(key)) return null;
  const row = <ToggleRow p={p} eye={eye} />;
  return isRowTarget(p.field) ? <Target id={rowTarget(p.field)}>{row}</Target> : row;
}

export function Slider(p: {
  field: string;
  label: string;
  hideKey?: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  fallback: number;
  indent?: number;
}) {
  const view = usePanelView();
  const key = p.hideKey ?? p.field;
  const eye = useEye(key);
  if (!view.column && view.isHidden(key)) return null;
  const value = view.doc[p.field];
  return (
    <ShSliderRow
      label={p.label}
      value={typeof value === "number" ? value : p.fallback}
      min={p.min}
      max={p.max}
      step={p.step ?? 1}
      indent={p.indent}
      after={eye}
      formatValue={(v) => `${v}${p.unit ?? ""}`}
      onChange={(v) => view.set(p.field, v)}
    />
  );
}

export type Position = "left" | "center" | "right";

/** Left, center and right, and with `perShelf` a first choice that leaves it to each shelf. */
export function PositionRow(p: {
  field: string;
  label: string;
  hideKey?: string;
  perShelf?: boolean;
  fallback?: Position;
  indent?: number;
}) {
  const view = usePanelView();
  const { t } = view;
  const key = p.hideKey ?? p.field;
  const eye = useEye(key);
  if (!view.column && view.isHidden(key)) return null;
  const options: ShChoiceOption<Position | null>[] = [
    { value: "left", label: t("logo_position_left") },
    { value: "center", label: t("logo_position_center") },
    { value: "right", label: t("logo_position_right") },
  ];
  if (p.perShelf) options.unshift({ value: null, label: t("per_shelf_option") });
  const shown = view.doc[p.field] as Position | null | undefined;
  return (
    <ShDropdownRow<Position | null>
      label={p.label}
      menuTitle={p.label}
      options={options}
      value={shown ?? (p.perShelf ? null : (p.fallback ?? "left"))}
      indent={p.indent}
      after={eye}
      onChange={(v) => view.set(p.field, v)}
    />
  );
}
