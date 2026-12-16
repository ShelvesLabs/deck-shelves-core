import { describe, expect, it } from "vitest";
import {
  emptyYearShelf,
  shelfYear,
  shelfYears,
  yearShelf,
  yearShelfType,
} from "../../src/rewind/shelf";

const holding = (value: unknown) => ({
  type: "filter",
  filter: {
    condition: { match: "all", conditions: [{ field: "game.appId", operator: "isAnyOf", value }] },
  },
});

describe("the recap's year shelves", () => {
  it("knows a year's shelf by its type alone, never by its id or title", () => {
    expect(shelfYear({ id: "s_1", title: "Games", ...yearShelfType(2026) })).toBe(2026);
    const others = [
      { id: "rewind-2026", title: "Rewind 2026" },
      { id: "s_2", title: "Rewind 2026", year: 2026 },
      { id: "s_3", kind: "rewind" },
      { id: "s_4", kind: "rewind", year: "2026" },
      { id: "s_5", kind: "recap", year: 2026 },
      "rewind-2026",
      undefined,
    ];
    expect(others.map(shelfYear)).toEqual(others.map(() => undefined));
  });

  it("finds the years kept in the document, edited or not", () => {
    const doc = {
      shelves: [
        { id: "rewind-2026", title: "Rewind 2026" },
        { id: "s_a", title: "Mine", ...yearShelfType(2027) },
        { id: "s_b", ...yearShelfType(2025) },
      ],
    };
    expect(shelfYears(doc)).toEqual([2027, 2025]);
    expect(yearShelf(doc, 2027)?.title).toBe("Mine");
    expect(yearShelf(doc, 2026)).toBeUndefined();
    expect(shelfYears(undefined)).toEqual([]);
  });

  it("leaves out a year's shelf made with no game, and finds it to fill", () => {
    const empty = { id: "s_e", ...yearShelfType(2026), source: holding([]), manualOrder: [] };
    const edited = { id: "s_m", ...yearShelfType(2025), source: { type: "collection" } };
    const doc = { shelves: [empty, edited] };
    expect(yearShelf(doc, 2026)).toBeUndefined();
    expect(emptyYearShelf(doc, 2026)?.id).toBe("s_e");
    expect(yearShelf(doc, 2025)?.id).toBe("s_m");
    expect(emptyYearShelf(doc, 2025)).toBeUndefined();
    const filled = { ...empty, source: holding([10]), manualOrder: [10] };
    expect(yearShelf({ shelves: [filled] }, 2026)?.id).toBe("s_e");
    expect(emptyYearShelf({ shelves: [filled] }, 2026)).toBeUndefined();
  });
});
