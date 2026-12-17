// The shelf of a year's games the recap makes, of a type of its own that names the year, so the
// recap finds it again whatever its id or title, edited or not.
type Doc = Record<string, unknown>;

/** The fields that make a shelf the recap's shelf of a year. */
export const yearShelfType = (year: number) => ({ kind: "rewind", year });

/** The year of a recap's shelf; none for any other shelf. */
export function shelfYear(shelf: unknown): number | undefined {
  const s = shelf as Doc | undefined;
  return s?.kind === "rewind" && Number.isInteger(s.year) ? (s.year as number) : undefined;
}

const shelvesOf = (doc: Doc | undefined) =>
  Array.isArray(doc?.shelves) ? (doc.shelves as Doc[]) : [];

interface Condition {
  readonly field?: unknown;
  readonly value?: unknown;
}

// The shelf as the recap makes it when the year names no game: one condition on the app that
// takes no app. An edited shelf is the user's, whatever it holds.
function madeEmpty(shelf: Doc): boolean {
  const source = shelf.source as { type?: unknown; filter?: Doc } | undefined;
  const condition = source?.filter?.condition as { conditions?: readonly Condition[] } | undefined;
  const conditions = condition?.conditions ?? [];
  const only = conditions.length === 1 ? conditions[0] : undefined;
  return source?.type === "filter" && only?.field === "game.appId" && noValues(only.value);
}

const noValues = (value: unknown) => Array.isArray(value) && value.length === 0;

/** The recap's shelf of the year, if any; one made with no game does not count. */
export const yearShelf = (doc: Doc | undefined, year: number): Doc | undefined =>
  shelvesOf(doc).find((s) => shelfYear(s) === year && !madeEmpty(s));

/** The recap's shelf of the year made with no game, which the next one made takes the place of. */
export const emptyYearShelf = (doc: Doc | undefined, year: number): Doc | undefined =>
  shelvesOf(doc).find((s) => shelfYear(s) === year && madeEmpty(s));

/** The years the document keeps a recap's shelf for, in its order. */
export const shelfYears = (doc: Doc | undefined): number[] =>
  shelvesOf(doc).flatMap((s) => shelfYear(s) ?? []);
