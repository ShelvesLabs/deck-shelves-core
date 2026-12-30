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
import { placeGives } from "../../panel/place";
import { levelDraws } from "../../settings/controls";
import { hiddenRowKeys } from "../../settings/level";
import { TABLE } from "../../settings/table";
import type { ColumnControl } from "../column/column";
import type { Presentation } from "../facade";
import { InUse, InUseRow, LevelPlaceProvider, onOff } from "../in-use";
import { type Landing, type Seek, SeekContext, Target, useOpenedBySeek } from "../search-field";
import { EyeIcon, EyeOffIcon } from "../icons";
import { useKeptOpen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { useStaying } from "./staying";
import { landingOf, rowTarget, sectionTarget } from "./targets";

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
};

export function hiddenWithParents(key: string, hidden: readonly string[]): boolean {
  if (hidden.includes(key)) return true;
  const parent = PARENTS[key];
  return parent ? hiddenWithParents(parent, hidden) : false;
}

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
  /** The column beside the panel, where every row and section shows with its eye. */
  readonly column: boolean;
  isHidden(key: string): boolean;
  /** Whether a control drawn for being on stays, turned off since, until the user leaves. */
  stays(id: string): boolean;
  /** Whether the place gives what a control acts through and the interface level draws it here,
   *  or it stays. */
  shows(id: string): boolean;
  /** Whether the place gives what a row acts through and the user lets it show here: the column
   *  has every row the place gives. */
  lets(hideKey: string): boolean;
  /** Whether a row draws here: its level does, and in the panel the user did not hide it. */
  draws(field: string, hideKey?: string): boolean;
  set(field: string, value: unknown): void;
}

const ViewContext = createContext<PanelView | undefined>(undefined);

/** What the rows of the panel or of the column draw in: the view, and the pick on its way. */
export function ViewProvider(p: {
  value: PanelView;
  seek: Seek | undefined;
  land: (landing: Landing) => void;
  children: ReactNode;
}) {
  const { column, doc } = p.value;
  const surface = column ? "column" : "panel";
  return (
    <ViewContext.Provider value={p.value}>
      <LevelPlaceProvider value={{ surface, doc, landing: landingOf, land: p.land }}>
        <SeekContext.Provider value={p.seek}>{p.children}</SeekContext.Provider>
      </LevelPlaceProvider>
    </ViewContext.Provider>
  );
}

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
  const surface = column ? "column" : "panel";
  const staying = useStaying(doc, surface);
  if (!doc) return undefined;
  const hidden = hiddenRowKeys(Array.isArray(doc.qamHiddenToggles) ? doc.qamHiddenToggles : []);
  const isHidden = (key: string) =>
    column ? hidden.includes(key) : hiddenWithParents(key, hidden);
  const stays = (id: string) => staying.has(id);
  const leveled = (id: string) => stays(id) || levelDraws(doc, surface, id);
  const shows = (id: string) => placeGives(facade.ports, id) && leveled(id);
  const lets = (hideKey: string) =>
    placeGives(facade.ports, hideKey) && (column || !isHidden(hideKey));
  return {
    facade,
    t,
    doc,
    failed: failure !== undefined,
    column,
    isHidden,
    stays,
    shows,
    lets,
    draws: (field, hideKey = field) => shows(field) && lets(hideKey),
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

/** The declared control of the eyes. */
export const EYES = "panelEyes";

function SectionEye({ id }: { id: string }) {
  const { facade, doc } = usePanelView();
  const hidden = Array.isArray(doc.qamHiddenSections) && doc.qamHiddenSections.includes(id);
  return <Eye hidden={hidden} onToggle={() => void facade.preferences.hideSection(id, !hidden)} />;
}

// The eyes are in the column alone, from their level up.
const hasEyes = ({ column, shows }: PanelView) => column && shows(EYES);

/** The eye a row takes in the column; none in the panel. */
export function useEye(hideKey: string): ReactNode {
  return hasEyes(usePanelView()) ? <RowEye hideKey={hideKey} /> : undefined;
}

/** Rows hidden together by one key: left out of the panel while hidden, with one eye in the
 *  column. */
export function Hideable({ hideKey, children }: { hideKey: string; children: ReactNode }) {
  const view = usePanelView();
  if (!view.draws(hideKey)) return null;
  if (!hasEyes(view)) return children;
  return (
    <div className="ds-hide-row">
      <div className="ds-hide-row__rows">{children}</div>
      <RowEye hideKey={hideKey} />
    </div>
  );
}

// An edition's row, in the edition's words: below its level it still draws while it is on.
function EditionRow({ field, children }: { field: string; children: ReactNode }) {
  const view = usePanelView();
  if (view.shows(field))
    return (
      <Target id={rowTarget(field)}>
        <Hideable hideKey={field}>{children}</Hideable>
      </Target>
    );
  const told = view.doc[field] === true && view.lets(field);
  return told ? <InUseRow id={field}>{children}</InUseRow> : null;
}

/** Whether a place's row draws: from its level up, or while it is on. */
export const placeDraws = ({ shows, doc }: PanelView, field: string) =>
  shows(field) || doc[field] === true;

/** The rows a place of the edition draws with. */
export function usePlaceRows(): PlaceRows {
  const view = usePanelView();
  const screen = useScreen();
  return {
    column: view.column,
    confirm: (question) => screen.confirm(question),
    row: (key, node) => (
      <EditionRow key={key} field={key}>
        {node}
      </EditionRow>
    ),
  };
}

interface SectionProps {
  id: string;
  icon: ReactNode;
  title: string;
  count: number;
  initialOpen?: boolean;
  /** Whether something in it is in use, which draws the section below its level too. */
  inUse?: boolean;
  children: ReactNode;
}

/** A section with its header, where its interface level draws it or something in it is in use. */
export function Section(p: SectionProps) {
  const { shows } = usePanelView();
  return shows(sectionTarget(p.id)) || p.inUse ? <KeptSection {...p} /> : null;
}

function KeptSection(p: SectionProps) {
  const { sections } = useContext(PanelContext);
  const eyes = hasEyes(usePanelView());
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
        after={eyes ? <SectionEye id={p.id} /> : undefined}
      >
        {p.children}
      </ShKeptSection>
    </Target>
  );
}

/**
 * A short line under a row, with an optional icon before it; `of` leaves it out with that row,
 * and `indent` lines it up with a row set in by as many levels.
 */
export function Note({
  icon,
  center,
  of,
  hideKey,
  indent,
  children,
}: {
  icon?: ReactNode;
  center?: boolean;
  of?: string;
  hideKey?: string;
  indent?: number;
  children: ReactNode;
}) {
  const view = useContext(ViewContext);
  if (of && !view?.draws(of, hideKey)) return null;
  return (
    <div className={center ? "ds-note ds-note--center" : "ds-note"} data-sh-indent={indent}>
      {icon}
      <span>{children}</span>
    </div>
  );
}

interface RowProps {
  field: string;
  label: string;
  /** The key the column hides it by, when it is not the field. */
  hideKey?: string;
  indent?: number;
}

/** A row over one field: drawn where its level and the user's eye let it, told by a line below its
 *  level while `inUse`, marked for a pick to land on. */
export function FieldRow(
  p: RowProps & {
    inUse: boolean;
    shown: string;
    back: () => void;
    backLabel?: string;
    children: (eye: ReactNode) => ReactNode;
  },
) {
  const view = usePanelView();
  const hideKey = p.hideKey ?? p.field;
  const eye = useEye(hideKey);
  if (!view.lets(hideKey)) return null;
  if (view.shows(p.field)) return <Target id={rowTarget(p.field)}>{p.children(eye)}</Target>;
  if (!p.inUse) return null;
  return (
    <InUse
      id={p.field}
      label={p.label}
      value={p.shown}
      back={p.back}
      backLabel={p.backLabel}
      indent={p.indent}
    />
  );
}

interface ToggleProps extends RowProps {
  checked?: boolean;
  disabled?: boolean;
  /** Disabled while the Home failed to mount. */
  failedOff?: boolean;
  /** Whether it is on until the user turns it off, where the field's default does not say it. */
  startsOn?: boolean;
  /** The library's own row even where the client lends its switch. */
  own?: boolean;
  onChange?: (value: boolean) => void;
}

const failedOffNow = (p: ToggleProps, view: PanelView) =>
  p.failedOff === true && view.failed && !view.column;

export function Toggle(p: ToggleProps) {
  const view = usePanelView();
  const checked = p.checked ?? view.doc[p.field] === true;
  const start = p.startsOn ?? TABLE.fields[p.field]?.default === true;
  const change = p.onChange ?? ((value: boolean) => view.set(p.field, value));
  return (
    <FieldRow
      {...p}
      inUse={checked !== start}
      shown={onOff(view.t, checked)}
      back={() => change(start)}
      backLabel={view.t(start ? "alert_turn_on" : "alert_turn_off")}
    >
      {(eye) => (
        <ShToggleRow
          own={p.own}
          label={p.label}
          checked={checked}
          disabled={p.disabled || failedOffNow(p, view)}
          indent={p.indent}
          after={eye}
          onChange={change}
        />
      )}
    </FieldRow>
  );
}

export function Slider(
  p: RowProps & { min: number; max: number; step?: number; unit?: string; fallback: number },
) {
  const view = usePanelView();
  const stored = view.doc[p.field];
  const value = typeof stored === "number" ? stored : p.fallback;
  const worded = (v: number) => `${v}${p.unit ?? ""}`;
  return (
    <FieldRow
      {...p}
      inUse={value !== p.fallback}
      shown={worded(value)}
      back={() => view.set(p.field, p.fallback)}
      backLabel={view.t("binding_reset")}
    >
      {(eye) => (
        <ShSliderRow
          label={p.label}
          value={value}
          min={p.min}
          max={p.max}
          step={p.step ?? 1}
          indent={p.indent}
          after={eye}
          formatValue={worded}
          onChange={(v) => view.set(p.field, v)}
        />
      )}
    </FieldRow>
  );
}

/** One of a few choices, kept in a field; one without a value reads as `fallback`. */
export function Choice<T extends string | null>(
  p: RowProps & { options: readonly ShChoiceOption<T>[]; fallback: T; disabled?: boolean },
) {
  const view = usePanelView();
  const chosen = p.options.find((o) => o.value === view.doc[p.field]);
  const value = chosen ? chosen.value : p.fallback;
  return (
    <FieldRow
      {...p}
      inUse={value !== p.fallback}
      shown={String(chosen?.label)}
      back={() => view.set(p.field, p.fallback)}
      backLabel={view.t("binding_reset")}
    >
      {(eye) => (
        <ShDropdownRow<T>
          label={p.label}
          menuTitle={p.label}
          options={[...p.options]}
          value={value}
          disabled={p.disabled}
          indent={p.indent}
          after={eye}
          onChange={(v) => view.set(p.field, v)}
        />
      )}
    </FieldRow>
  );
}

export type Position = "left" | "center" | "right";

/** Left, center and right, and with `perShelf` a first choice that leaves it to each shelf. */
export function PositionRow(p: RowProps & { perShelf?: boolean }) {
  const { t } = usePanelView();
  const places: ShChoiceOption<Position | null>[] = [
    { value: "left", label: t("logo_position_left") },
    { value: "center", label: t("logo_position_center") },
    { value: "right", label: t("logo_position_right") },
  ];
  const shared = { value: null, label: t("per_shelf_option") };
  return (
    <Choice<Position | null>
      {...p}
      options={p.perShelf ? [shared, ...places] : places}
      fallback={p.perShelf ? null : "left"}
    />
  );
}
