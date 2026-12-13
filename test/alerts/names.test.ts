import { describe, expect, it } from "vitest";
import type { Kept } from "../../src/alerts/changes";
import { baselineNames, namerOf } from "../../src/alerts/names";
import { recordsOf } from "../../src/alerts/records";

const kept = (names: [number, string][]): Kept => ({
  baseline: names.map(([id]) => id),
  undecided: [],
  exits: [],
  signature: "s",
  names,
});

describe("the names an alert keeps", () => {
  it("name a game by the library first, then by what the alert kept, then by its id", () => {
    const known = (id: number) => (id === 1 ? "Alpha" : undefined);
    const name = namerOf(known, kept([[2, "Bravo"]]));
    expect([1, 2, 3].map(name)).toEqual(["Alpha", "Bravo", "App 3"]);
  });

  it("keep a name the library no longer has, and drop the games that left the baseline", () => {
    const known = (id: number) => (id === 3 ? "Charlie" : undefined);
    const names = baselineNames(
      [2, 3],
      known,
      kept([
        [1, "Alpha"],
        [2, "Bravo"],
      ]),
    );
    expect(names).toEqual([
      [2, "Bravo"],
      [3, "Charlie"],
    ]);
  });

  it("keep at most 500 names, each cut at 128", () => {
    const ids = Array.from({ length: 700 }, (_, i) => i + 1);
    const names = baselineNames(ids, () => "x".repeat(200), undefined);
    expect(names).toHaveLength(500);
    expect(names[0]?.[1]).toHaveLength(128);
  });

  it("read back only well-formed names", () => {
    const stored = {
      a: { alerts: { x: { signature: "s", names: [[1, "Alpha"], [2], ["3", "C"]] } } },
    };
    expect(recordsOf(stored, "a").alerts.x?.names).toEqual([[1, "Alpha"]]);
  });
});
