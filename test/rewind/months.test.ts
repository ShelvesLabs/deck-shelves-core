import { zoneClock } from "@shelveslabs/data";
import { describe, expect, it } from "vitest";
import { HISTORY_PROVIDER } from "../../src/history/metrics";
import type { HistoryValue } from "@deck-shelves/api";
import type { MonthInput } from "../../src/rewind/edition";
import {
  coverageOf,
  joined,
  monthRanges,
  ownMetrics,
  spanOf,
  withArchived,
} from "../../src/rewind/months";

const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;
const LISBON = zoneClock("Europe/Lisbon");

const month = (id: string, results: MonthInput["results"]): MonthInput => ({
  month: id,
  span: { from: 0, to: 1 },
  results,
});
const known = (value: HistoryValue) => ({
  status: "known" as const,
  value,
  covered: [{ from: 0, to: 1 }],
});
const unknown = { status: "unknown" as const, covered: [] };

describe("the months of an edition", () => {
  it("cut the period by month, over a leap day and the turn of the year", () => {
    expect(monthRanges({ from: "2028-02-10", to: "2028-03-05" })).toEqual([
      { from: "2028-02-10", to: "2028-03-01" },
      { from: "2028-03-01", to: "2028-03-05" },
    ]);
    expect(monthRanges({ from: "2027-12-15", to: "2028-01-01" })).toEqual([
      { from: "2027-12-15", to: "2028-01-01" },
    ]);
  });

  it("count whole local days across a change of the clock", () => {
    const march = spanOf(LISBON, { from: "2027-03-01", to: "2027-04-01" });
    expect(march.to - march.from).toBe(31 * 86_400_000 - 3_600_000);
    const got = coverageOf(LISBON, [march], { from: "2027-01-01", to: "2028-01-01" });
    expect(got).toMatchObject({ first: "2027-03-01", last: "2027-03-31", days: 31, partial: true });
  });

  it("join the months by kind: counts added, ranks and buckets by entity", () => {
    const inputs = [
      month("2027-01", {
        [own("returns")]: known(2),
        [own("launchesByGame")]: known([{ entity: "10", value: 3, position: 1 }]),
        [own("launchesBySource")]: known([{ label: "card", value: 3 }]),
      }),
      month("2027-02", {
        [own("returns")]: unknown,
        [own("launchesByGame")]: known([
          { entity: "20", value: 4, position: 1 },
          { entity: "10", value: 2, position: 2 },
        ]),
        [own("launchesBySource")]: known([{ label: "recents", value: 6 }]),
      }),
    ];
    expect(joined(inputs, own("returns"))).toMatchObject({ status: "partial", value: 2 });
    const got = ownMetrics(inputs);
    expect(got.get(own("launchesByGame"))?.value).toEqual([
      { entity: "10", value: 5, position: 1 },
      { entity: "20", value: 4, position: 2 },
    ]);
    expect(got.get(own("launches"))).toMatchObject({ status: "known", value: 9 });
    expect(got.get(own("gamesLaunched"))?.value).toBe(2);
    expect(got.get(own("launchesByMonth"))?.value).toHaveLength(2);
    expect(
      joined([month("2027-03", { [own("returns")]: unknown })], own("returns")),
    ).toBeUndefined();
  });

  it("take the archive's value where the history has none, and mark it", () => {
    const fresh = [month("2027-02", { [own("returns")]: unknown })];
    const kept = [
      month("2027-01", { [own("returns")]: known(1) }),
      month("2027-02", { [own("returns")]: known(3) }),
    ];
    const got = withArchived(fresh, kept);
    expect(got.map((m) => m.month)).toEqual(["2027-01", "2027-02"]);
    expect(got[1]?.results[own("returns")]).toMatchObject({ value: 3, kept: true });
    expect(joined(got, own("returns"))).toMatchObject({ value: 4, kept: true });
  });
});
