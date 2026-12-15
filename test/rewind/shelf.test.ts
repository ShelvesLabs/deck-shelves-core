import { describe, expect, it } from "vitest";
import { shelfYear, shelfYears, yearShelf } from "../../src/rewind/shelf";

describe("the recap's year shelves", () => {
  it("knows a year's shelf by its id alone", () => {
    expect(shelfYear("rewind-2026")).toBe(2026);
    expect(["rewind-26", "rewind-2026-b", "my-rewind-2026", 2026].map(shelfYear)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("finds the years kept in the document, edited or not", () => {
    const doc = {
      shelves: [{ id: "a" }, { id: "rewind-2027", title: "Mine" }, { id: "rewind-2025" }],
    };
    expect(shelfYears(doc)).toEqual([2027, 2025]);
    expect(yearShelf(doc, 2027)?.title).toBe("Mine");
    expect(yearShelf(doc, 2026)).toBeUndefined();
    expect(shelfYears(undefined)).toEqual([]);
  });
});
