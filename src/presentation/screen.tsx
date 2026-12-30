// What every screen draws in: one library root with the plugin's id and stylesheets, the guard that
// keeps a failing screen to itself, the activation's facade and texts by context, and the dialogs.
import {
  openShConfirm,
  openShModal,
  ShConfirm,
  type ShConfirmProps,
  ShErrorGuard,
  ShProvider,
  focusElement,
  type ShDialogPlace,
  type ShSurface,
} from "@shelveslabs/ui";
import { libraryCss } from "@shelveslabs/ui/css-text";
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createShSectionMemory, type HostUiPort, type ShSectionMemory } from "@shelveslabs/ui";
import type { CacheGroup, EditionCacheId } from "../diagnostics/caches";
import type { SystemInfo } from "../diagnostics/system";
import type { Presentation } from "./facade";
import { stillCss, useLessMotionAsked } from "./motion";
import type { PageOpener } from "./pages/page";
import type { PanelPlaces } from "./panel/rows";
import { ScreenContext, useScreen } from "./screen-context";
import { SnapshotRecovery } from "./snapshots";
import type { LiveTexts } from "./texts";
import { overlayCss } from "./overlays/styles";
import { shelfCss } from "./shelf/styles";
import { themeCss } from "./theme";

export { useImage, useKeptOpen, useReading, useScreen, useTexts } from "./screen-context";

export const PLUGIN_ID = "io.github.shelveslabs.deck-shelves";
/** Every rule the plugin's screens draw with, held by each root in its own document. */
export const SCREEN_CSS = `${libraryCss}\n${themeCss}\n${shelfCss}\n${overlayCss}`;
/** The same rules with nothing moving. */
export const STILL_SCREEN_CSS = `${SCREEN_CSS}\n${stillCss}`;

/** The rules a root of the plugin holds now. */
export const useScreenCss = ({ facade }: Screen): string =>
  useLessMotionAsked(facade.ports.appearance) ? STILL_SCREEN_CSS : SCREEN_CSS;

export type DialogContent = (close: () => void) => ReactElement;

/** The edition's addresses the documentation links to. */
export interface EditionLinks {
  readonly repository?: string;
  readonly releases?: string;
  /** The notes of one version. */
  readonly releaseNotes?: (version: string) => string;
  readonly donation?: { readonly address: string; readonly label: string };
  readonly chat?: string;
  readonly forum?: string;
}

/** Where the problem reports go, and what the edition adds to them. */
export interface EditionReport {
  /** The address of the form that opens a new report. */
  readonly address: string;
  /** The form's own fields for a bug report, with the Diagnostics' Safe Mode value in English. */
  readonly fields?: (
    system: SystemInfo | undefined,
    safeMode: string,
  ) => Readonly<Record<string, string>>;
}

/** What the edition gives the screens besides its rows. */
export interface ScreenEdition {
  readonly pages?: PageOpener;
  readonly links?: EditionLinks;
  readonly report?: EditionReport;
  /** The cache groups whose records are the edition's. */
  readonly caches?: Partial<Record<EditionCacheId, CacheGroup>>;
  /** Lines the edition adds to the copied diagnostics and the report. */
  readonly diagnosticLines?: () => readonly string[] | Promise<readonly string[]>;
  /** Offers "Infinite shelf" in the editor of a shelf and of a smart shelf; off without it. */
  readonly unlimitedShelves?: boolean;
  /** Lets a row's mounted cards follow the focus as well as the row's scroll; off without it. */
  readonly adaptiveWindow?: boolean;
  /** The places a development build draws to fail, to show their guards. */
  readonly failing?: readonly FailingPlace[];
}

export type FailingPlace = "panel" | "home";

function Failing(): never {
  throw new Error("drawn to fail");
}

/** The children, or a part that throws while the edition asks this place to fail. */
export function FailWhen({ place, children }: { place: FailingPlace; children: ReactNode }) {
  const { edition } = useScreen();
  return edition.failing?.includes(place) ? <Failing /> : children;
}

export interface Screen {
  readonly facade: Presentation;
  readonly texts: LiveTexts;
  readonly ui: HostUiPort;
  /** The edition's rows in the screens' named places. */
  readonly places: PanelPlaces;
  /** The sections' open state, kept by id across openings. */
  readonly sections: ShSectionMemory;
  readonly edition: ScreenEdition;
  /** Opens a dialog on the place's modal stack, or in the layer of the surface it is opened on;
   *  the answer closes it. */
  open(content: DialogContent): () => void;
  /** Asks one question the same way. */
  confirm(props: ShConfirmProps): () => void;
}

// A surface's dialogs belong to it: another surface never draws them, and they go with it.
type Owner = object;

interface Placed {
  readonly id: number;
  readonly element: ReactElement;
  readonly owner?: Owner;
}

interface Place {
  readonly owner: Owner;
  readonly kind: ShSurface;
}

/** Where a dialog is asked to draw: the surface it was opened on, or one of the kind given. */
interface DialogAsk {
  readonly owner?: Owner;
  readonly kind?: ShSurface;
}

/** The dialogs drawn in the surfaces when the place has no modal stack. */
function dialogLayer() {
  let open: readonly Placed[] = [];
  let places: readonly Place[] = [];
  let next = 0;
  const listeners = new Set<() => void>();
  const put = (dialogs: readonly Placed[]) => {
    open = dialogs;
    for (const listener of Array.from(listeners)) listener();
  };
  const newest = (kind?: ShSurface) => places.filter((p) => p.kind === kind).at(-1)?.owner;
  // Surfaces that went; a dialog asked of one goes elsewhere.
  const gone = new WeakSet<Owner>();
  // A dialog opened away from any surface with dialogs goes to the newest of its kind, else the
  // newest page, the screen the user is on, else the newest of all.
  const ownerOf = (ask: DialogAsk) =>
    ask.owner && !gone.has(ask.owner)
      ? ask.owner
      : (newest(ask.kind) ?? newest("page") ?? places.at(-1)?.owner);
  return {
    current: () => open,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(content: DialogContent, ask: DialogAsk = {}): () => void {
      const id = next++;
      const close = () => put(open.filter((d) => d.id !== id));
      put([...open, { id, element: content(close), owner: ownerOf(ask) }]);
      return close;
    },
    /** A surface with dialogs comes: it takes the ones that found none; going, it drops its own. */
    mount(place: Place): () => void {
      places = [...places, place];
      gone.delete(place.owner);
      if (open.some((d) => !d.owner))
        put(open.map((d) => (d.owner ? d : { ...d, owner: place.owner })));
      return () => {
        places = places.filter((p) => p !== place);
        gone.add(place.owner);
        put(open.filter((d) => d.owner !== place.owner));
      };
    },
  };
}

export type DialogLayer = ReturnType<typeof dialogLayer>;

interface ScreenKit {
  readonly layer: DialogLayer;
  /** The same screen, whose dialogs go where `ask` says. */
  readonly on: (ask: DialogAsk) => Screen;
}

const kits = new WeakMap<Screen, ScreenKit>();

/** The screen over one activation: what the panel and its dialogs share. */
export function screenOf(
  facade: Presentation,
  texts: LiveTexts,
  ui: HostUiPort,
  places: PanelPlaces = {},
  sections: ShSectionMemory = createShSectionMemory(),
  edition: ScreenEdition = {},
): Screen {
  const layer = dialogLayer();
  const place: ShDialogPlace = { ui, pluginId: PLUGIN_ID };
  const on = (ask: DialogAsk): Screen => {
    const screen: Screen = {
      facade,
      texts,
      ui,
      places,
      sections,
      edition,
      open(content) {
        const provided: DialogContent = (close) => (
          <ScreenContext.Provider value={screen}>{content(close)}</ScreenContext.Provider>
        );
        const handle = openShModal(place, provided);
        facade.logger.debug("screens: a dialog opened", { host: handle !== null });
        return handle ? () => handle.close() : layer.show(provided, ask);
      },
      confirm(props) {
        const handle = openShConfirm(place, props);
        return handle
          ? () => handle.close()
          : layer.show((close) => <ShConfirm {...props} closeModal={close} />, ask);
      },
    };
    kits.set(screen, { layer, on });
    return screen;
  };
  return on({});
}

// Whether `at` is on the surface a dialog sits on: any root of the same plugin and surface, as a
// panel's title row is drawn in a root of its own.
function onSameSurface(box: HTMLElement, at: Element): boolean {
  const own = box.closest(".sh-root");
  const other = at.closest(".sh-root");
  if (!own || !other) return false;
  return ["data-sh-plugin", "data-sh-surface"].every(
    (name) => own.getAttribute(name) === other.getAttribute(name),
  );
}

// Focus that leaves the newest dialog for the screen behind it goes back where it was, once the
// move is done; a dialog over it, another surface or the client's own panels may still take it.
function holdFocus(box: HTMLElement, ui: HostUiPort): () => void {
  const left = (event: FocusEvent) => {
    const to = event.relatedTarget as Element | null;
    if (!to || to.closest(".ds-dialog-layer") || !onSameSurface(box, to)) return;
    const from = event.target as Element;
    queueMicrotask(() => from.isConnected && focusElement(ui, from));
  };
  box.addEventListener("focusout", left);
  return () => box.removeEventListener("focusout", left);
}

const STOPS = ".sh-focusable, button, input, select, textarea, [tabindex]:not([tabindex='-1'])";

// Whether focus sits on the screen this dialog opens over, or nowhere in its document.
function onScreenBehind(box: HTMLElement, at: Element | null): boolean {
  if (!at || box.contains(at)) return false;
  return at === box.ownerDocument.body || onSameSurface(box, at);
}

// Where the focus was when a dialog opened over its screen, or nothing when it was elsewhere.
function openerOf(box: HTMLElement): Element | null {
  const at = box.ownerDocument.activeElement;
  return onScreenBehind(box, at) ? at : null;
}

// A closing dialog gives the focus back to its opener, unless something else took it meanwhile.
function giveBack(box: HTMLElement, opener: Element | null, ui: HostUiPort): void {
  const at = box.ownerDocument.activeElement;
  const ours = !at || at === box.ownerDocument.body || box.contains(at);
  if (ours && opener?.isConnected) focusElement(ui, opener);
}

// The dialog takes the focus from the screen it opens over, and gives it back before it goes, so
// nothing else picks a stop in between.
function DialogBox({ element, newest }: { element: ReactElement; newest: boolean }) {
  const { ui } = useScreen();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const first = useRef(newest);
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return undefined;
    if (first.current) opener.current = openerOf(at);
    return () => giveBack(at, opener.current, ui);
  }, [ui]);
  useEffect(() => {
    if (opener.current) focusElement(ui, box.current?.querySelector(STOPS));
  }, [ui]);
  useEffect(() => (newest && box.current ? holdFocus(box.current, ui) : undefined), [newest, ui]);
  return (
    <div ref={box} className="ds-dialog-layer">
      {element}
    </div>
  );
}

function Layer({ layer, owner }: { layer: DialogLayer; owner: Owner }) {
  const all = useSyncExternalStore(layer.subscribe, layer.current, layer.current);
  const own = all.filter((d) => d.owner === owner);
  return own.map((dialog, i) => (
    <DialogBox key={dialog.id} element={dialog.element} newest={i === own.length - 1} />
  ));
}

function Guarded({ children }: { children: ReactNode }) {
  const { facade } = useScreen();
  const [message, setMessage] = useState<string>();
  const failed = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    setMessage(text);
    facade.logger.error("a screen failed to draw", { error: text });
  };
  return (
    <ShErrorGuard
      title="Deck Shelves"
      body={
        <>
          <div>The settings UI failed to render.</div>
          {message ? <div className="ds-error-text">{message}</div> : null}
          <SnapshotRecovery />
        </>
      }
      onError={failed}
    >
      {children}
    </ShErrorGuard>
  );
}

interface SurfacePlace {
  readonly screen: Screen;
  readonly layer?: DialogLayer;
  readonly owner?: Owner;
}

// A surface with dialogs draws the ones opened on it; one without sends them to a surface of its
// kind.
function placeOf(screen: Screen, kind: ShSurface, dialogs?: boolean): SurfacePlace {
  const kit = kits.get(screen);
  if (!kit) return { screen };
  if (!dialogs) return { screen: kit.on({ kind }) };
  const owner: Owner = {};
  return { screen: kit.on({ owner, kind }), layer: kit.layer, owner };
}

/** One surface of the plugin: its root and its guard, and with `dialogs` the layer where the
 *  dialogs opened on it draw when the place has no modal stack. */
export function Surface({
  screen,
  surface,
  dialogs,
  children,
}: {
  screen: Screen;
  surface: ShSurface;
  dialogs?: boolean;
  children: ReactNode;
}) {
  const own = useMemo(() => placeOf(screen, surface, dialogs), [screen, surface, dialogs]);
  const { layer, owner } = own;
  const css = useScreenCss(screen);
  useLayoutEffect(
    () => (layer && owner ? layer.mount({ owner, kind: surface }) : undefined),
    [own],
  );
  return (
    <ScreenContext.Provider value={own.screen}>
      <ShProvider pluginId={PLUGIN_ID} ui={screen.ui} surface={surface} css={css}>
        <Guarded>{children}</Guarded>
        {layer && owner ? <Layer layer={layer} owner={owner} /> : null}
      </ShProvider>
    </ScreenContext.Provider>
  );
}
