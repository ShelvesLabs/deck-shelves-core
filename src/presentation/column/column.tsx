// The column beside the Quick Access menu: its one tab, and the panel's row that opens and
// closes it. The place draws the column, its tab bar and its back control.
import { type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { SidecarPort } from "../../ports";
import { PanelContext, ViewProvider, usePanelDocument } from "../panel/rows";
import { useTexts } from "../screen";
import { type Landing, type Seek, seekTo, useSeekEnd } from "../search-field";
import { GeneralTab } from "./general";

export const GENERAL_TAB = "general";

/** Whether the column is open, and the toggle the panel's row runs. */
export interface ColumnControl {
  open(): boolean;
  subscribe(listener: () => void): () => void;
  toggle(): void;
  /** Closes the column while it is open. */
  close(): void;
  /** Opens the column to take the focus to a row the panel hides. */
  reach(landing: Landing): void;
  /** The landing the column has yet to take, once. */
  take(): Landing | undefined;
  stop(): void;
}

/** The control over the place's column; none when the place cannot open it from a row. */
export function columnControl(sidecar: SidecarPort | undefined): ColumnControl | undefined {
  if (!sidecar?.open || !sidecar.close) return undefined;
  const { open, close } = sidecar;
  let shown = false;
  let waiting: Landing | undefined;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  const stop = sidecar.subscribeOpen((next) => {
    shown = next;
    tell();
  });
  return {
    open: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle: () => (shown ? close.call(sidecar) : open.call(sidecar, GENERAL_TAB)),
    close: () => {
      if (shown) close.call(sidecar);
    },
    reach(landing) {
      waiting = landing;
      if (shown) tell();
      else open.call(sidecar, GENERAL_TAB);
    },
    take() {
      const landing = waiting;
      waiting = undefined;
      return landing;
    },
    stop,
  };
}

// Runs once the focus is inside the column: the place moves it in when the column opens, after
// the column drew, and a focus taken before that would be lost to its first row.
function onceFocused(root: HTMLElement | null, run: () => void): () => void {
  if (!root || root.contains(root.ownerDocument.activeElement)) {
    run();
    return () => {};
  }
  root.addEventListener("focusin", run, { once: true });
  return () => root.removeEventListener("focusin", run);
}

// The pick the panel sent here, taken when the column draws and whenever another comes.
function useColumnSeek(control: ColumnControl | undefined, root: RefObject<HTMLDivElement | null>) {
  const [seek, setSeek] = useState<Seek>();
  const pick = useCallback(
    (landing: Landing) => setSeek(seekTo(landing, () => setSeek(undefined))),
    [],
  );
  useEffect(() => {
    if (!control) return;
    let waiting = () => {};
    const land = () => {
      const landing = control.take();
      if (!landing) return;
      waiting();
      waiting = onceFocused(root.current, () => pick(landing));
    };
    land();
    const stop = control.subscribe(land);
    return () => {
      waiting();
      stop();
    };
  }, [control, root, pick]);
  useSeekEnd(seek);
  return [seek, pick] as const;
}

export function Column() {
  const t = useTexts();
  const view = usePanelDocument(true);
  const root = useRef<HTMLDivElement>(null);
  const [seek, pick] = useColumnSeek(useContext(PanelContext).column, root);
  return (
    <div ref={root} className="ds-column">
      {view ? (
        <ViewProvider value={view} seek={seek} land={pick}>
          <GeneralTab />
        </ViewProvider>
      ) : (
        <div className="ds-loading">{t("loading")}</div>
      )}
    </div>
  );
}
