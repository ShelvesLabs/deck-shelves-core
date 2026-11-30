// A panel over the Home for finding what costs: the frame rate, the area's elements per row, the
// device's readings and the focused element. It takes no input and reads only the area's own DOM.
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { HomeRow } from "../../visibility/home";
import { useReading, useScreen } from "../screen";

// biome-ignore lint/suspicious/noExplicitAny: the document's shapes are validated by its reader
type Doc = Record<string, any>;

const EVERY_MS = 500;
const OUTLINE_CAP = 800;
const OUTLINED = "data-ds-outline";
const CORNERS = new Set(["tl", "tr", "bl", "br"]);

interface Stats {
  readonly fps: number;
  readonly frameMs: number;
  readonly rows: number;
  readonly nodes: number;
  readonly stops: number;
  readonly perRow: readonly { readonly id: string; readonly nodes: number }[];
  readonly focus: readonly string[];
}

function weight(count: number): string {
  if (count < 8) return "#5aa9ff";
  if (count < 30) return "#3ddc84";
  if (count < 80) return "#ffa23a";
  return "#ff5a5a";
}

function outline(root: Element, on: boolean): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(`[${OUTLINED}]`))) {
    el.style.outline = "";
    el.removeAttribute(OUTLINED);
  }
  if (!on) return;
  const marked = Array.from(root.querySelectorAll<HTMLElement>('[class*="ds-"]'));
  for (const el of marked.slice(0, OUTLINE_CAP)) {
    el.style.outline = `1px solid ${weight(el.querySelectorAll("*").length)}`;
    el.setAttribute(OUTLINED, "1");
  }
}

// The focused element and its parents, named by tag and first class.
function focusChain(doc: Document): string[] {
  const chain: string[] = [];
  let el: Element | null = doc.activeElement;
  for (let depth = 0; el && el !== doc.documentElement && depth < 12; depth++) {
    const first = typeof el.className === "string" ? el.className.trim().split(/\s+/)[0] : "";
    chain.push(`${el.tagName.toLowerCase()}${first ? `.${first}` : ""}`);
    el = el.parentElement;
  }
  return chain;
}

// Fixed to the view's corner and kept apart from the rows' styles, so its look is inline.
function panelStyle(at: string, vertical: boolean, transparent: boolean): CSSProperties {
  const where = CORNERS.has(at) ? at : "br";
  return {
    position: "fixed",
    zIndex: 99999,
    [where[0] === "t" ? "top" : "bottom"]: 8,
    [where[1] === "l" ? "left" : "right"]: 8,
    pointerEvents: "none",
    background: transparent ? "rgba(12,14,18,0.6)" : "rgba(10,12,16,0.97)",
    color: "#dfe6ee",
    font: "11px/1.45 monospace",
    padding: "8px 10px",
    borderRadius: 6,
    border: "1px solid rgba(255,255,255,0.12)",
    display: "flex",
    flexDirection: vertical ? "column" : "row",
    flexWrap: "wrap",
    gap: vertical ? 2 : 16,
    alignItems: vertical ? "flex-start" : "center",
    maxWidth: vertical ? 300 : "94vw",
  };
}

const DIM: CSSProperties = { opacity: 0.85 };

export function DebugPanel({ rows }: { rows: readonly HomeRow[] }) {
  const { facade } = useScreen();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const anchor = useRef<HTMLSpanElement>(null);
  const [stats, setStats] = useState<Stats>();
  const device = facade.ports.environment?.device;
  const [readings, setReadings] = useState(() => device?.read());
  useEffect(() => device?.subscribe(() => setReadings(device.read())), [device]);
  const outlines = doc.debugOverlayOutlines === true;
  const withFocus = doc.debugOverlayFocus === true;

  useEffect(() => {
    const root = anchor.current?.closest(".deck-shelves-root");
    if (!root) return;
    let frames = 0;
    let since = performance.now();
    let frame = requestAnimationFrame(function tick() {
      const now = performance.now();
      frames++;
      const spent = now - since;
      if (spent >= EVERY_MS) {
        const shelves = Array.from(root.querySelectorAll(".ds-shelf[data-shelfid]"));
        outline(root, outlines);
        setStats({
          fps: Math.round((frames * 1000) / spent),
          frameMs: Math.round((spent / frames) * 10) / 10,
          rows: shelves.length,
          nodes: root.querySelectorAll("*").length,
          stops: root.querySelectorAll("[tabindex]").length,
          perRow: shelves.map((el) => ({
            id: el.getAttribute("data-shelfid") ?? "?",
            nodes: el.querySelectorAll("*").length,
          })),
          focus: withFocus ? focusChain(root.ownerDocument) : [],
        });
        frames = 0;
        since = now;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      outline(root, false);
    };
  }, [outlines, withFocus]);

  const vertical = doc.debugOverlayVertical !== false;
  const titleOf = (id: string) => {
    const row = rows.find((r) => r.id === id);
    const all = [...(doc.shelves ?? []), ...(doc.smartShelves ?? [])] as Doc[];
    return String(all.find((s) => s.id === id)?.title ?? row?.mode ?? id);
  };
  const context: string[] = [];
  if (readings?.screenWidth && readings.screenHeight)
    context.push(`${readings.screenWidth}×${readings.screenHeight}`);
  if (readings?.externalDisplay) context.push("docked");
  if (readings?.batteryLevel !== undefined)
    context.push(`bat ${Math.round(readings.batteryLevel)}%${readings.charging ? "⚡" : ""}`);
  if (readings?.cpuPercent !== undefined) context.push(`cpu ${readings.cpuPercent}%`);
  if (readings?.memoryAvailablePercent !== undefined)
    context.push(`mem ${readings.memoryAvailablePercent}%↑`);
  if (readings?.gameRunning) context.push("in-game");

  const panel = stats ? (
    <div
      className="ds-debug-panel"
      style={panelStyle(
        String(doc.debugOverlayCorner ?? "br"),
        vertical,
        doc.debugOverlayTransparent === true,
      )}
    >
      <div style={{ fontWeight: 700, opacity: 0.7 }}>DS·debug</div>
      {doc.debugOverlayFps !== false ? (
        <div>
          {stats.fps} fps · {stats.frameMs} ms
        </div>
      ) : null}
      {doc.debugOverlayStats !== false ? (
        <>
          <div>
            shelves {stats.rows} · nodes {stats.nodes} · focus {stats.stops}
          </div>
          {context.length ? <div style={DIM}>{context.join(" · ")}</div> : null}
        </>
      ) : null}
      {doc.debugOverlayPerShelf !== false && stats.perRow.length ? (
        <div
          style={{
            ...DIM,
            display: "flex",
            flexDirection: vertical ? "column" : "row",
            gap: vertical ? 0 : 12,
          }}
        >
          {stats.perRow.map((r) => (
            <div key={r.id}>
              {titleOf(r.id)}: {r.nodes}
            </div>
          ))}
        </div>
      ) : null}
      {withFocus ? (
        <div style={{ ...DIM, wordBreak: "break-all" }}>focus {stats.focus.join(" › ") || "—"}</div>
      ) : null}
    </div>
  ) : null;
  return (
    <>
      <span ref={anchor} hidden />
      {panel}
    </>
  );
}
