// A new edition of the recap on the Home: a wide card at the top of the Home, the shelf nav's first
// row and a mark on the plugin's icon, all while the edition is still unopened. One reading per
// activation feeds the three, so they come and go together.
import { ShButton, ShButtonSet, ShFocusable, type ShIconMark } from "@shelveslabs/ui";
import type { CSSProperties } from "react";
import type { EditionEntry } from "../../rewind/rewind";
import { shelfYears } from "../../rewind/shelf";
import type { Presentation, Reading } from "../facade";
import { RewindIcon } from "../icons";
import type { NavLead } from "../overlays/shelf-nav";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import { ROW_INSET } from "../shelf/styles";
import type { Translate } from "../texts";
import { openRewind } from "./entries";
import { NoticeCovers, RewindShelfArt, useCoverApps } from "./notice";

type Highlight = EditionEntry | undefined;

// By the activation's facade, which every surface's screen shares.
const readings = new WeakMap<Presentation, Reading<Highlight>>();
const NONE: Reading<Highlight> = { current: () => undefined, subscribe: () => () => {} };

const keyOf = (entry: Highlight) => (entry ? `${entry.year}:${entry.kind}` : "");

// As wide as a shelf, edge to edge; inside, in line with the shelves' titles and cards.
const CARD_BOX: CSSProperties = { marginTop: 16 };
const CARD_INSIDE: CSSProperties = { paddingInline: ROW_INSET };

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
  // Of the document, the seasonal entry's switch and the years kept as shelves change the card.
  const switches = () => {
    const doc = facade.document.current();
    return `${doc?.rewindSeasonalEntry !== false}:${shelfYears(doc)}`;
  };
  let was = switches();
  const switched = () => {
    if (switches() === was) return;
    was = switches();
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

/** The wide card at the top of the Home. */
export function RewindNotice() {
  const screen = useScreen();
  const entry = useReading(highlightOf(screen));
  return entry ? <NoticeOf screen={screen} entry={entry} /> : null;
}

function NoticeOf({ screen, entry }: { screen: Screen; entry: EditionEntry }) {
  const t = useTexts();
  const apps = useCoverApps(entry.year);
  const about = t("rewind_summary");
  return (
    <div className="ds-rewind-card" style={CARD_BOX}>
      <div className="ds-rewind-notice" role="status" style={CARD_INSIDE}>
        <NoticeCovers apps={apps} />
        <div className="ds-rewind-notice__main">
          <RewindShelfArt />
          <div className="ds-rewind-notice__text">
            <span className="ds-rewind-notice__title">
              {t("rewind_ready_toast", { year: entry.year })}
            </span>
            <span className="ds-rewind-notice__about">
              {entry.kind === "preview" ? `${about} · ${t("rewind_preview")}` : about}
            </span>
          </div>
        </div>
        {/* One row of the Home's for the controller, as a shelf's cards are. */}
        <ShFocusable className="ds-rewind-notice__actions" flow="horizontal">
          <ShButtonSet fill>
            <ShButton variant="primary" onActivate={() => open(screen, entry)}>
              {t("rewind_open")}
            </ShButton>
            <ShButton onActivate={() => void screen.facade.rewind.putAway(entry)}>
              {t("dismiss")}
            </ShButton>
          </ShButtonSet>
        </ShFocusable>
      </div>
    </div>
  );
}

/** The shelf nav's first row while the card shows; `close` closes the nav before the recap opens. */
export function rewindNavLead(screen: Screen, close: () => void): NavLead | undefined {
  const entry = highlightOf(screen).current();
  if (!entry) return undefined;
  return {
    label: screen.texts.current()("rewind_title", { year: entry.year }),
    icon: <RewindIcon size={16} />,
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
