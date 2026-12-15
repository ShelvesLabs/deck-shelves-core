// The shelf of a year's games the recap makes, kept under one id per year so the recap finds it
// again, edited or not.
type Doc = Record<string, unknown>;

const YEAR_SHELF = /^rewind-(\d{4})$/;

/** The id the year's shelf is kept under. */
export const yearShelfId = (year: number) => `rewind-${year}`;

/** The year a shelf is kept for; none for a shelf the recap did not make. */
export function shelfYear(id: unknown): number | undefined {
  const found = typeof id === "string" ? YEAR_SHELF.exec(id) : null;
  return found ? Number(found[1]) : undefined;
}

const shelvesOf = (doc: Doc | undefined) =>
  Array.isArray(doc?.shelves) ? (doc.shelves as Doc[]) : [];

/** The shelf kept for the year, if any. */
export const yearShelf = (doc: Doc | undefined, year: number): Doc | undefined =>
  shelvesOf(doc).find((s) => s.id === yearShelfId(year));

/** The years the document keeps a shelf for, in its order. */
export const shelfYears = (doc: Doc | undefined): number[] =>
  shelvesOf(doc).flatMap((s) => shelfYear(s.id) ?? []);
