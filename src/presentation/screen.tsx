// What every screen draws in: one library root with the plugin's id and stylesheets, the guard that
// keeps a failing screen to itself, the activation's facade and texts by context, and the dialogs.
import {
  openShConfirm,
  openShModal,
  ShConfirm,
  type ShConfirmProps,
  ShErrorGuard,
  ShProvider,
  type ShDialogPlace,
  type ShSurface,
} from "@shelveshub/ui";
import { libraryCss } from "@shelveshub/ui/css-text";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import type { HostUiPort } from "@shelveshub/ui";
import type { CacheGroup, CacheGroupId } from "../diagnostics/caches";
import type { SystemInfo } from "../diagnostics/system";
import type { Presentation, Reading } from "./facade";
import type { PageOpener } from "./pages/page";
import { localImages } from "./images";
import type { KeptSections, PanelPlaces } from "./panel/rows";
import { SnapshotRecovery } from "./snapshots";
import type { LiveTexts, Translate } from "./texts";
import { overlayCss } from "./overlays/styles";
import { shelfCss } from "./shelf/styles";
import { themeCss } from "./theme";

export const PLUGIN_ID = "io.github.shelveslabs.deck-shelves";
const CSS = `${libraryCss}\n${themeCss}\n${shelfCss}\n${overlayCss}`;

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
  /** The form's own fields for a bug report. */
  readonly fields?: (system: SystemInfo | undefined) => Readonly<Record<string, string>>;
}

/** What the edition gives the screens besides its rows. */
export interface ScreenEdition {
  readonly pages?: PageOpener;
  readonly links?: EditionLinks;
  readonly report?: EditionReport;
  /** The cache groups whose records are the edition's. */
  readonly caches?: Partial<Record<CacheGroupId, CacheGroup>>;
  /** Lines the edition adds to the copied diagnostics and the report. */
  readonly diagnosticLines?: () => readonly string[] | Promise<readonly string[]>;
}

export interface Screen {
  readonly facade: Presentation;
  readonly texts: LiveTexts;
  readonly ui: HostUiPort;
  /** The edition's rows in the screens' named places. */
  readonly places: PanelPlaces;
  /** The sections' open state, kept by id across openings. */
  readonly sections: KeptSections;
  readonly edition: ScreenEdition;
  /** Opens a dialog on the place's modal stack, or in the opening surface's layer; the answer
   *  closes it. */
  open(content: DialogContent): () => void;
  /** Asks one question the same way. */
  confirm(props: ShConfirmProps): () => void;
}

const ScreenContext = createContext<Screen | undefined>(undefined);

export function useScreen(): Screen {
  const screen = useContext(ScreenContext);
  if (!screen) throw new Error("a Deck Shelves screen drawn outside its surface");
  return screen;
}

export function useReading<T>(reading: Reading<T>): T {
  return useSyncExternalStore(reading.subscribe, reading.current, reading.current);
}

const NO_IMAGES = localImages(undefined);

/** What to draw for a stored image, drawn again when a read arrives; outside a screen, an address
 *  only. */
export function useImage(value: string | undefined): string | undefined {
  const images = useContext(ScreenContext)?.facade.images ?? NO_IMAGES;
  return useSyncExternalStore(images.subscribe, () => images.address(value));
}

export function useTexts(): Translate {
  const { texts } = useScreen();
  return useSyncExternalStore(texts.subscribe, texts.current, texts.current);
}

/** The dialogs drawn in a surface when the place has no modal stack. */
function dialogLayer() {
  let open: { readonly id: number; readonly element: ReactElement }[] = [];
  let next = 0;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  return {
    current: () => open,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(content: DialogContent): () => void {
      const id = next++;
      const close = () => {
        open = open.filter((d) => d.id !== id);
        tell();
      };
      open = [...open, { id, element: content(close) }];
      tell();
      return close;
    },
  };
}

export type DialogLayer = ReturnType<typeof dialogLayer>;

/** The screen over one activation: what the panel and its dialogs share. */
const UNKEPT: KeptSections = { open: () => undefined, keep: () => {} };

export function screenOf(
  facade: Presentation,
  texts: LiveTexts,
  ui: HostUiPort,
  places: PanelPlaces = {},
  sections: KeptSections = UNKEPT,
  edition: ScreenEdition = {},
): Screen {
  const layer = dialogLayer();
  const place: ShDialogPlace = { ui, pluginId: PLUGIN_ID };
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
      return handle ? () => handle.close() : layer.show(provided);
    },
    confirm(props) {
      const handle = openShConfirm(place, props);
      return handle
        ? () => handle.close()
        : layer.show((close) => <ShConfirm {...props} closeModal={close} />);
    },
  };
  layers.set(screen, layer);
  return screen;
}

const layers = new WeakMap<Screen, DialogLayer>();

function Layer({ layer }: { layer: DialogLayer }) {
  const open = useSyncExternalStore(layer.subscribe, layer.current, layer.current);
  return open.map((dialog) => (
    <div key={dialog.id} className="ds-dialog-layer">
      {dialog.element}
    </div>
  ));
}

function Guarded({ children }: { children: ReactNode }) {
  const { facade } = useScreen();
  const [message, setMessage] = useState<string>();
  const failed = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    setMessage(text);
    facade.ports.notifications?.log.error("a screen failed to draw", { error: text });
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

/** One surface of the plugin: its root and its guard, and with `dialogs` the layer where the
 *  screen's dialogs draw when the place has no modal stack. */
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
  const layer = dialogs ? layers.get(screen) : undefined;
  return (
    <ScreenContext.Provider value={screen}>
      <ShProvider pluginId={PLUGIN_ID} ui={screen.ui} surface={surface} css={CSS}>
        <Guarded>{children}</Guarded>
        {layer ? <Layer layer={layer} /> : null}
      </ShProvider>
    </ScreenContext.Provider>
  );
}
