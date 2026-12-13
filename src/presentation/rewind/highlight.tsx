// A new edition of the recap on the Home: a wide card above the area's first row, the shelf nav's
// first row and a mark on the plugin's icon, all while the edition waits to be opened. One reading
// per activation feeds the three, so they come and go together.
import { ShBanner, type ShIconMark } from "@shelveslabs/ui";
import type { CSSProperties } from "react";
import type { EditionEntry } from "../../rewind/rewind";
import type { Presentation, Reading } from "../facade";
import { SparkleIcon } from "../icons";
import type { NavLead } from "../overlays/shelf-nav";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { openRewind } from "./entries";

type Highlight = EditionEntry | undefined;

// By the activation's facade, which every surface's screen shares.
const readings = new WeakMap<Presentation, Reading<Highlight>>();
const NONE: Reading<Highlight> = { current: () => undefined, subscribe: () => () => {} };

const keyOf = (entry: Highlight) => (entry ? `${entry.year}:${entry.kind}` : "");

// In line with the rows' own inset.
const CARD_BOX: CSSProperties = { margin: "16px 2.8vw 0" };

/** Follows the edition the card stands for, for the screens of one activation; the answer stops. */
export function followHighlight(screen: Screen): () => void {
  const { facade } = screen;
  let now: Highlight;
  // Only the last read counts; stopping counts as one.
  let asked = 0;
  const heard = new Set<() => void>();
  const tell = (next: Highlight) => {
    if (keyOf(next) === keyOf(now)) return;
    now = next;
    for (const listener of [...heard]) listener();
  };
  const read = () => {
    const at = ++asked;
    void facade.rewind.highlight().then(
      (next) => {
        if (at === asked) tell(next);
      },
      () => {},
    );
  };
  // Of the document, only the seasonal entry's switch changes the card.
  const seasonal = () => facade.document.current()?.rewindSeasonalEntry !== false;
  let wasSeasonal = seasonal();
  const switched = () => {
    if (seasonal() === wasSeasonal) return;
    wasSeasonal = seasonal();
    read();
  };
  readings.set(facade, {
    current: () => now,
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  });
  read();
  // The day decides the season: the client building its Home again is when a new day is met.
  const stops = [
    facade.rewind.subscribe(read),
    facade.document.subscribe(switched),
    facade.ports.home?.subscribeRebuilt?.(read) ?? (() => {}),
  ];
  return () => {
    asked += 1;
    readings.delete(facade);
    for (const stop of stops) stop();
  };
}

const highlightOf = (screen: Screen) => readings.get(screen.facade) ?? NONE;

// Opening it puts the card away, unless a game running kept it shut.
function open(screen: Screen, entry: EditionEntry) {
  if (openRewind(screen, entry.year)) void screen.facade.rewind.putAway(entry);
}

/** The card above the Home's first row. */
export function RewindCard() {
  const screen = useScreen();
  const t = useTexts();
  const entry = useReading(highlightOf(screen));
  if (!entry) return null;
  const about = t("rewind_summary");
  return (
    <div className="ds-rewind-card" style={CARD_BOX}>
      <ShBanner
        state="info"
        icon={<SparkleIcon size={24} />}
        title={t("rewind_ready_toast", { year: entry.year })}
        action={{ label: t("rewind_open"), onActivate: () => open(screen, entry) }}
        more={[
          {
            label: t("dismiss"),
            onActivate: () => void screen.facade.rewind.putAway(entry),
          },
        ]}
      >
        {entry.kind === "preview" ? `${about} · ${t("rewind_preview")}` : about}
      </ShBanner>
    </div>
  );
}

/** The shelf nav's first row while the card shows; `close` closes the nav before the recap opens. */
export function rewindNavLead(screen: Screen, close: () => void): NavLead | undefined {
  const entry = highlightOf(screen).current();
  if (!entry) return undefined;
  return {
    label: screen.texts.current()("rewind_title", { year: entry.year }),
    icon: <SparkleIcon size={16} />,
    open() {
      close();
      open(screen, entry);
    },
  };
}

/** The icon's own mark while the card shows. */
export function rewindMark(screen: Screen, t: Translate): ShIconMark | undefined {
  const entry = highlightOf(screen).current();
  return (
    entry && { count: 1, tone: "accent", label: t("rewind_ready_toast", { year: entry.year }) }
  );
}

/** Draws again as the card comes and goes. */
export const useHighlight = (screen: Screen) => useReading(highlightOf(screen));
