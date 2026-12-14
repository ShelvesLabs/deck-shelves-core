// Dates and times as the screens' language writes them: the browser's own locale stays English
// on the Deck whatever language the client shows.
import { languageOf } from "../languages";
import { localClock, localDay, zoneName } from "../local-time";
import type { EnvironmentPort } from "../ports";
import type { Presentation } from "./facade";

type PlaceClock = EnvironmentPort["clock"];

export function dateTimeOf(facade: Presentation): (ms: number) => string {
  const language = languageOf(facade.ports.environment?.locale?.current());
  return (ms) => new Date(ms).toLocaleString(language);
}

export const nowOf = (facade: Presentation): number =>
  facade.ports.environment?.clock.now() ?? Date.now();

type Spans = readonly (readonly [Intl.RelativeTimeFormatUnit, number])[];

const SPANS: Spans = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** Years and months too, for what may lie far back, as a game's last play. */
export const LONG_SPANS: Spans = [["year", 365 * 86_400_000], ["month", 30 * 86_400_000], ...SPANS];

/** How long ago a time was, in the screens' language. */
export function agoOf(facade: Presentation, spans: Spans = SPANS): (ms: number) => string {
  const language = languageOf(facade.ports.environment?.locale?.current());
  const words = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  return (ms) => {
    const passed = Math.max(0, nowOf(facade) - ms);
    const [unit, size] = spans.find(([, span]) => passed >= span) ?? ["minute", 60_000];
    return words.format(-Math.floor(passed / size), unit);
  };
}

const HOUR = 3_600_000;

/** When a notice came, as the client's own notification list writes it: the hour for today, the
 *  day and month for this year, and the year too for an earlier one, all in the user's language. */
export function noticeStamp(language: string, clock: PlaceClock, at: number): string {
  const local = localClock(clock);
  const timeZone = zoneName(clock, at);
  const day = localDay(local, at);
  const today = localDay(local, clock.now());
  if (day === today) {
    return new Intl.DateTimeFormat(language, {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(at);
  }
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    year,
    timeZone,
  }).format(at);
}

/** How long ago a notice came, and after its first hour when it came too. */
export function noticeTimeOf(facade: Presentation): (ms: number) => string {
  const ago = agoOf(facade);
  const language = languageOf(facade.ports.environment?.locale?.current());
  const clock = facade.ports.environment?.clock ?? { now: () => Date.now() };
  return (ms) =>
    clock.now() - ms < HOUR ? ago(ms) : `${ago(ms)} · ${noticeStamp(language, clock, ms)}`;
}
