import { describe, expect, it } from "vitest";
import { cardShows, dueEditions, inSeason, releaseDay } from "../../src/rewind/calendar";

const due = (today: string, more: Partial<Parameters<typeof dueEditions>[0]> = {}) =>
  dueEditions({ today, years: [2027], held: [], made: [], ...more });

describe("the recap's calendar", () => {
  it("brings each year's edition out on a day from 22 to 24 December that the year gives", () => {
    expect([2026, 2027, 2028, 2029, 2030].map(releaseDay)).toEqual([
      "2026-12-23",
      "2027-12-24",
      "2028-12-22",
      "2029-12-23",
      "2030-12-24",
    ]);
    for (let year = 2026; year < 2126; year++) {
      const day = Number(releaseDay(year).slice(8));
      expect(day).toBeGreaterThanOrEqual(22);
      expect(day).toBeLessThanOrEqual(24);
      expect(releaseDay(year).slice(0, 8)).toBe(`${year}-12-`);
    }
  });

  it("makes nothing before the release day, the edition on it, and nothing in January", () => {
    expect(due("2027-12-01")).toEqual([]);
    expect(due("2027-12-23")).toEqual([]);
    expect(due("2027-12-24")).toEqual([{ year: 2027, kind: "final" }]);
    expect(due("2028-01-01", { held: [{ year: 2027, kind: "final" }] })).toEqual([]);
  });

  it("makes the year's edition in place of a preview held, and never a second one", () => {
    expect(due("2027-12-20", { held: [{ year: 2027, kind: "preview" }] })).toEqual([]);
    expect(due("2027-12-24", { held: [{ year: 2027, kind: "preview" }] })).toEqual([
      { year: 2027, kind: "final" },
    ]);
    expect(due("2028-02-01", { held: [{ year: 2027, kind: "final" }] })).toEqual([]);
    expect(due("2027-11-15", { held: [{ year: 2027, kind: "final" }] })).toEqual([]);
  });

  it("makes the edition of every earlier year that holds records, oldest first", () => {
    expect(due("2027-03-01", { years: [2027, 2026, 2025] })).toEqual([
      { year: 2025, kind: "final" },
      { year: 2026, kind: "final" },
    ]);
  });

  it("leaves an edition this device made and the user removed", () => {
    expect(due("2028-01-05", { made: ["2027:final"] })).toEqual([]);
    expect(due("2027-12-24", { made: ["2027:preview"] })).toEqual([{ year: 2027, kind: "final" }]);
  });

  it("runs the season from the release day to 31 January", () => {
    expect(["2027-12-23", "2027-12-24", "2028-01-31", "2028-02-01"].map(inSeason)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(["2028-12-21", "2028-12-22"].map(inSeason)).toEqual([false, true]);
  });

  it("shows the Home's card in the season, and any day for an earlier year's edition made outside it", () => {
    expect(cardShows("2027-12-24", "2027-12-24", 2027)).toBe(true);
    expect(cardShows("2028-01-31", "2027-12-24", 2027)).toBe(true);
    expect(cardShows("2028-02-02", "2027-12-24", 2027)).toBe(false);
    expect(cardShows("2028-11-30", "2028-01-01", 2027)).toBe(false);
    expect(cardShows("2028-03-10", "2028-03-10", 2027)).toBe(true);
    expect(cardShows("2027-12-10", "2027-12-02", 2027)).toBe(false);
    expect(cardShows("2027-12-24", "2027-12-02", 2027)).toBe(true);
  });
});
