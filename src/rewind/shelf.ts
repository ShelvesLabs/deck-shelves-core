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

/** The recap's shelf of the year, if any. */
export const yearShelf = (doc: Doc | undefined, year: number): Doc | undefined =>
  shelvesOf(doc).find((s) => shelfYear(s) === year);

/** The years the document keeps a recap's shelf for, in its order. */
export const shelfYears = (doc: Doc | undefined): number[] =>
  shelvesOf(doc).flatMap((s) => shelfYear(s) ?? []);
