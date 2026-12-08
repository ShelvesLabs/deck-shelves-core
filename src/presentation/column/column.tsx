// The column beside the Quick Access menu: its one tab, and the panel's row that opens and
// closes it. The place draws the column, its tab bar and its back control.
import type { SidecarPort } from "../../ports";
import { ViewProvider, usePanelDocument } from "../panel/rows";
import { useTexts } from "../screen";
import { GeneralTab } from "./general";

export const GENERAL_TAB = "general";

/** Whether the column is open, and the toggle the panel's row runs. */
export interface ColumnControl {
  open(): boolean;
  subscribe(listener: () => void): () => void;
  toggle(): void;
  /** Closes the column while it is open. */
  close(): void;
  stop(): void;
}

/** The control over the place's column; none when the place cannot open it from a row. */
export function columnControl(sidecar: SidecarPort | undefined): ColumnControl | undefined {
  if (!sidecar?.open || !sidecar.close) return undefined;
  const { open, close } = sidecar;
  let shown = false;
  const listeners = new Set<() => void>();
  const stop = sidecar.subscribeOpen((next) => {
    shown = next;
    for (const listener of Array.from(listeners)) listener();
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
    stop,
  };
}

export function Column() {
  const t = useTexts();
  const view = usePanelDocument(true);
  if (!view) return <div className="ds-loading">{t("loading")}</div>;
  return (
    <ViewProvider value={view}>
      <GeneralTab />
    </ViewProvider>
  );
}
