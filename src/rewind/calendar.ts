// When each year's edition comes out: on one day from 15 to 23 December that the year itself gives,
// the same everywhere, over the days up to the one before. A start on or after that day generates
// the edition of each year that has none, once.
export type EditionKind = "preview" | "final";

export interface Due {
  readonly year: number;
  readonly kind: EditionKind;
}

export interface Held {
  readonly year: number;
  readonly kind: EditionKind;
}

export interface CalendarInput {
  /** The local day, `YYYY-MM-DD`. */
  readonly today: string;
  /** The years the account's history holds. */
  readonly years: readonly number[];
  readonly held: readonly Held[];
  /** What this device generated before, as `<year>:<kind>`, so a removed edition stays removed. */
  readonly made: readonly string[];
}

export const madeKey = (due: Due) => `${due.year}:${due.kind}`;

/** The day a year's edition comes out, `YYYY-MM-DD`: one day from 15 to 23 December, going
 *  through all nine before one comes again. */
export const releaseDay = (year: number) => `${year}-12-${15 + ((5 * year + 7) % 9)}`;

/** The editions due now, oldest first. A preview held of a year does not count: the year's
 *  edition takes its place. */
export function dueEditions(o: CalendarInput): Due[] {
  const final = new Set(o.held.filter((h) => h.kind === "final").map((h) => h.year));
  const notMade = (due: Due) => !o.made.includes(madeKey(due));
  return [...new Set([...o.years, ...o.held.map((h) => h.year)])]
    .filter((y) => o.today >= releaseDay(y) && !final.has(y))
    .sort((a, b) => a - b)
    .map((y): Due => ({ year: y, kind: "final" }))
    .filter(notMade);
}

/** The season's last day, `MM-DD`. */
const SEASON_END = "01-06";

/** From the release day to 6 January, when the recap shows in the panel and tells of a new
 *  edition. */
export const inSeason = (today: string) =>
  today.slice(5) <= SEASON_END || today >= releaseDay(Number(today.slice(0, 4)));

/** Whether the Home's card shows for an unseen edition of `year` generated on the day `generated`:
 *  in the season, and on any day for an earlier year's edition generated outside it. */
export const cardShows = (today: string, generated: string, year: number) =>
  inSeason(today) || (year < Number(generated.slice(0, 4)) && !inSeason(generated));
