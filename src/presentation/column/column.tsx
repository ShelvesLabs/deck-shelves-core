// The column beside the Quick Access menu: its one tab, and the panel's row that opens and
// closes it. The place draws the column, its tab bar and its back control.
import { useContext, useEffect, useState } from "react";
import type { SidecarPort } from "../../ports";
import { PanelContext, ViewProvider, usePanelDocument } from "../panel/rows";
import { useTexts } from "../screen";
import { type Landing, type Seek, SeekContext, seekTo, useSeekEnd } from "../search-field";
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

// The pick the panel sent here, taken when the column draws and whenever another comes.
function useColumnSeek(control: ColumnControl | undefined) {
  const [seek, setSeek] = useState<Seek>();
  useEffect(() => {
    if (!control) return;
    const land = () => {
      const landing = control.take();
      if (landing) setSeek(seekTo(landing, () => setSeek(undefined)));
    };
    land();
    return control.subscribe(land);
  }, [control]);
  useSeekEnd(seek);
  return seek;
}

export function Column() {
  const t = useTexts();
  const view = usePanelDocument(true);
  const seek = useColumnSeek(useContext(PanelContext).column);
  if (!view) return <div className="ds-loading">{t("loading")}</div>;
  return (
    <ViewProvider value={view}>
      <SeekContext.Provider value={seek}>
        <GeneralTab />
      </SeekContext.Provider>
    </ViewProvider>
  );
}
