// The plugin's area on the Home: the rows of the Home's order as the user meets them. Under plain
// hiding the first row that draws sits on top, held open, with the smart rows under it.
import type { Result } from "@santojon/resolver";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HomeRow } from "../../visibility/home";
import { openRewind } from "../rewind/entries";
import { RewindNotice } from "../rewind/highlight";
import { useReading, useScreen, useTexts } from "../screen";
import type { HeroPlace } from "../shelf/hero";
import { RewindPlayer } from "../shelf/rewind-card";
import { LiveShelfRow, ShelfRow } from "../shelf/row";
import { clientRecents } from "../shelf/theme-hooks";
import { SingleHero } from "./backdrop";
import { DebugPanel } from "./debug";
import type { HomeTracker } from "./tracker";
import type { Stored } from "../../settings/values";

// The first rows draw their cards at once; the others when they come near, or when the focus
// reaches the row above.
const EAGER_ROWS = 2;
const FIRST_PICK_MS = 3_000;
const IDLE_MS = 60_000;
const IDLE_RESTART_MS = 1_000;
const INPUT_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"] as const;

/** Whether the client's recents row is hidden outright: "Hide recent games" without "Use shelf as
 *  Recents", or with it when the row cannot show the shelf. */
export function plainHiding(doc: Stored, recentsFailed: boolean): boolean {
  return doc.hideRecents === true && (doc.recentsReplaceSource !== true || recentsFailed);
}

/** Whether any shelf is on and not hidden. */
export const shelfShown = (doc: Stored): boolean =>
  ((doc.shelves ?? []) as Stored[]).some((s) => s?.enabled !== false && s?.hidden !== true);

/** The first visible row, then the other smart rows, then the other shelves. */
export function underFirst(rows: readonly HomeRow[], first: string): readonly HomeRow[] {
  const at = rows.findIndex((r) => r.id === first);
  if (at < 0) return rows;
  const rest = rows.filter((_, i) => i !== at);
  return [rows[at] as HomeRow, ...rest.filter((r) => r.smart), ...rest.filter((r) => !r.smart)];
}

// Each row's live result, heard together.
function useResults(rows: readonly HomeRow[]): ReadonlyMap<string, Result | undefined> {
  const { facade } = useScreen();
  const readings = useMemo(
    () => rows.map((r) => [r.id, facade.shelf(r.id)] as const),
    [rows, facade],
  );
  const [, setTick] = useState(0);
  useEffect(() => {
    const stops = readings.map(([, reading]) => reading.subscribe(() => setTick((n) => n + 1)));
    return () => {
      for (const stop of stops) stop();
    };
  }, [readings]);
  return new Map(readings.map(([id, reading]) => [id, reading.current()]));
}

const eagerAt = (index: number, reached: number) => index < EAGER_ROWS || index <= reached + 1;

// The furthest row the focus has reached, by its place in the Home's order.
function useReached(root: { readonly current: HTMLElement | null }, order: readonly string[]) {
  const [reached, setReached] = useState(-1);
  const ids = useRef(order);
  ids.current = order;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const into = (e: Event) => {
      const row = (e.target as HTMLElement).closest?.(".ds-shelf[data-shelfid]");
      const at = ids.current.indexOf(row?.getAttribute("data-shelfid") ?? "");
      setReached((was) => Math.max(was, at));
    };
    el.addEventListener("focusin", into);
    return () => el.removeEventListener("focusin", into);
  }, [root]);
  return reached;
}

const SCROLLS = new Set(["auto", "scroll"]);

// The Home's list is the area's nearest ancestor that scrolls up and down; the client's other
// blocks sit in it beside the area, and a page opened from a card does not.
function onHome(area: HTMLElement, to: Node | null): boolean {
  const view = area.ownerDocument.defaultView;
  if (!to || !view) return false;
  for (let at = area.parentElement; at; at = at.parentElement)
    if (SCROLLS.has(view.getComputedStyle(at).overflowY)) return at.contains(to);
  return false;
}

// The plugin's own block at the top of the Home, above the recents row.
const TOP = "[data-ds-top]";

// The area goes right under the client's recents row, so the focus on the Home's list above the
// area is on that row, unless it is on the plugin's block at the top.
export function focusAbove(area: HTMLElement | undefined): boolean {
  const focused = area?.ownerDocument.activeElement;
  if (!area || !focused || area.contains(focused) || focused.closest(TOP)) return false;
  const after = focused.compareDocumentPosition(area) & area.DOCUMENT_POSITION_FOLLOWING;
  return after !== 0 && onHome(area, focused);
}

// A row draws while it has no result yet, is still loading or has games.
const draws = (result: Result | undefined) =>
  result === undefined || result.state === "loading" || result.ids.length > 0;
const answered = (result: Result | undefined) => result !== undefined && result.state !== "loading";

/** The first row that draws, once every row has its answer or 3 s after the rows changed: a row
 *  still loading may yet come first. */
export function firstRow(
  rows: readonly HomeRow[],
  results: ReadonlyMap<string, Result | undefined>,
  settled: boolean,
): string | undefined {
  if (!settled && !rows.every((r) => answered(results.get(r.id)))) return undefined;
  return rows.find((r) => draws(results.get(r.id)))?.id;
}

function SurpriseRow({ row, eager, layer }: { row: HomeRow; eager: boolean; layer: number }) {
  const { facade } = useScreen();
  const t = useTexts();
  const reading = useMemo(() => facade.shelf(row.id), [facade, row.id]);
  const result = useReading(reading);
  const shelf = useMemo(
    () => ({ id: row.id, mode: row.mode, title: t(`smart_template_${row.mode}`), limit: 20 }),
    [row.id, row.mode, t],
  );
  return <ShelfRow shelf={shelf} smart result={result} eager={eager} layer={layer} />;
}

// The recap's card on the area's top, for a place that has no top of the Home of its own.
function AreaNotice({ drawn }: { drawn: boolean }) {
  return drawn ? <RewindNotice /> : null;
}

/** The area; `notice` draws the recap's card on its top, for a place that has no top of the Home
 *  of its own. */
export function HomeArea({ tracker, notice }: { tracker: HomeTracker; notice: boolean }) {
  const screen = useScreen();
  const { facade } = screen;
  const play = useCallback((year: number) => void openRewind(screen, year), [screen]);
  const doc = (useReading(facade.document) ?? undefined) as Stored | undefined;
  const rows = useReading(facade.home);
  const failed = useReading({
    current: () => facade.mounts.failure("recents") !== undefined,
    subscribe: facade.mounts.subscribe,
  });
  const blocked = useReading({
    current: facade.recents.blocked,
    subscribe: facade.recents.subscribe,
  });
  const filled = useReading({
    current: facade.recents.inUse,
    subscribe: facade.recents.subscribe,
  });
  const results = useResults(rows);
  const root = useRef<HTMLDivElement>(null);
  const plain = !!doc && plainHiding(doc, failed || blocked);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    setSettled(false);
    const stop = facade.ports.environment?.timers.set(FIRST_PICK_MS, () => setSettled(true));
    return () => stop?.();
  }, [rows, facade]);

  const first = plain ? firstRow(rows, results, settled) : undefined;
  const interleaved =
    first !== undefined && doc?.unifiedListEnabled !== true && doc?.smartShelvesAtBottom !== true;
  const ordered = interleaved && first ? underFirst(rows, first) : rows;
  const on = !!doc && doc.enabled !== false && (shelfShown(doc) || rows.some((r) => r.smart));
  const firstAt = first === undefined ? -1 : ordered.findIndex((r) => r.id === first);
  const placeOf = (index: number): HeroPlace =>
    index === firstAt ? "first" : firstAt >= 0 && index === firstAt + 1 ? "after-first" : "plain";
  const games = rows.some((r) => (results.get(r.id)?.ids.length ?? 0) > 0);
  const drawn = ordered.filter((r) => (results.get(r.id)?.ids.length ?? 0) > 0).map((r) => r.id);
  const reached = useReached(
    root,
    ordered.map((r) => r.id),
  );

  useEffect(() => {
    tracker.drew(on && rows.length > 0, games, drawn, first);
  });
  useEffect(() => {
    tracker.completed();
  }, [tracker]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const into = (e: Event) => {
      const card = (e.target as HTMLElement).closest?.(".ds-card");
      const shelfId = card?.closest(".ds-shelf[data-shelfid]")?.getAttribute("data-shelfid");
      if (shelfId) tracker.focused(shelfId, Number(card?.getAttribute("data-appid")) || 0);
    };
    const out = (e: Event) => {
      const to = (e as FocusEvent).relatedTarget as Node | null;
      if (!el.contains(to)) tracker.left(onHome(el, to));
    };
    el.addEventListener("focusin", into);
    el.addEventListener("focusout", out);
    return () => {
      el.removeEventListener("focusin", into);
      el.removeEventListener("focusout", out);
    };
  }, [tracker]);
  // A minute without input stops the art's zoom; any input starts it and counts again.
  useEffect(() => {
    const el = root.current;
    const { environment, input } = facade.ports;
    if (!el || !environment) return;
    let last = Number.NEGATIVE_INFINITY;
    let stop: (() => void) | undefined;
    const arm = () => {
      stop?.();
      stop = environment.timers.set(IDLE_MS, () => el.setAttribute("data-ds-idle", "true"));
    };
    const heard = () => {
      const now = environment.clock.now();
      if (now - last < IDLE_RESTART_MS) return;
      last = now;
      el.removeAttribute("data-ds-idle");
      arm();
    };
    const page = el.ownerDocument;
    for (const name of INPUT_EVENTS)
      page.addEventListener(name, heard, { capture: true, passive: true });
    const unhear = input?.subscribe(heard);
    arm();
    return () => {
      for (const name of INPUT_EVENTS) page.removeEventListener(name, heard, { capture: true });
      unhear?.();
      stop?.();
      el.removeAttribute("data-ds-idle");
    };
  }, [facade]);
  useEffect(() => tracker.rooted(root.current));
  const focusWanted = `${on && rows.length > 0}:${plain}:${ordered.length}:${first ?? ""}`;
  useEffect(() => {
    if (on && rows.length > 0) tracker.askFirstFocus(plain, first);
  }, [focusWanted]);
  if (!doc || !on) return <div ref={root} hidden />;
  return (
    <div
      ref={root}
      className="deck-shelves-root"
      data-ds-client-recents={clientRecents(plain, filled)}
      hidden={rows.length === 0}
    >
      <SingleHero on={doc.globalSingleHero === true} root={root} />
      <AreaNotice drawn={notice} />
      <RewindPlayer.Provider value={play}>
        {ordered.map((row, index) =>
          row.mode !== undefined ? (
            <SurpriseRow
              key={row.id}
              row={row}
              eager={eagerAt(index, reached)}
              layer={ordered.length - index}
            />
          ) : (
            <LiveShelfRow
              key={row.id}
              shelfId={row.id}
              smart={row.smart}
              eager={eagerAt(index, reached)}
              locked={plain && row.id === first}
              place={placeOf(index)}
              layer={ordered.length - index}
            />
          ),
        )}
      </RewindPlayer.Provider>
      {doc.advancedModeEnabled === true && doc.debugOverlayEnabled === true ? (
        <DebugPanel rows={ordered} />
      ) : null}
    </div>
  );
}
