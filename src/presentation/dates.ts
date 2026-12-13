// Dates and times as the screens' language writes them: the browser's own locale stays English
// on the Deck whatever language the client shows.
import { languageOf } from "../languages";
import type { Presentation } from "./facade";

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
