import { describe, expect, it } from "vitest";
import { canonicalShelf } from "../../src/shelves/canonical";
import { restsOnHeldAnswers } from "../../src/shelves/held-answers";
import type { Stored } from "../../src/settings/values";

const shelf = (fields: Stored) => canonicalShelf({ id: "s", ...fields }, "shelf");
const deep = (levels: number): Stored =>
  levels === 0 ? { sort: "random" } : { type: "composite", sources: [deep(levels - 1)] };

describe("answers held for a time", () => {
  it("are a recipe's or a random order's that holds for some hours", () => {
    expect(
      restsOnHeldAnswers(shelf({ source: { type: "filter", filter: { sort: "playtime" } } })),
    ).toBe(false);
    expect(restsOnHeldAnswers(canonicalShelf({ id: "m", mode: "spare_time" }, "smart"))).toBe(true);
    expect(
      restsOnHeldAnswers(shelf({ sort: ["random"], source: { type: "tab", tab: "all" } })),
    ).toBe(true);
    expect(restsOnHeldAnswers(shelf({ sort: "random", randomHoldHours: 0 }))).toBe(false);
    expect(restsOnHeldAnswers(shelf({ source: deep(2) }))).toBe(true);
    expect(restsOnHeldAnswers(shelf({ source: deep(12) }))).toBe(false);
  });
});
