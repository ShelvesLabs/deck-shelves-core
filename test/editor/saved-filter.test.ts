import { describe, expect, it } from "vitest";
import type { Condition } from "../../src/conditions";
import {
  filterSummary,
  shelfFromFilter,
  smartFromFilter,
  sourceOfValue,
  sourceValue,
} from "../../src/editor/saved-filter";

const words = { and: "and", or: "or", all: "All games" };
const header = (c: Condition) => String((c as { filter?: string }).filter ?? "group");
const on = (...filters: string[]) => filters.map((filter) => ({ filter }));

describe("a saved filter's summary", () => {
  it("joins the top conditions as their group joins them", () => {
    const all = { match: "all", conditions: on("installed", "favorite") } as Condition;
    const any = { match: "any", conditions: on("installed", "favorite") } as Condition;
    expect(filterSummary(all, header, words)).toBe("installed and favorite");
    expect(filterSummary(any, header, words)).toBe("installed or favorite");
  });

  it("says All games without conditions, and reads a negated group as one", () => {
    expect(filterSummary(undefined, header, words)).toBe("All games");
    expect(filterSummary({ match: "all", conditions: [] } as Condition, header, words)).toBe(
      "All games",
    );
    const negated = { match: "all", negate: true, conditions: on("installed") } as Condition;
    expect(filterSummary(negated, header, words)).toBe("group");
  });

  it("cuts a long line at 60 with an ellipsis, and puts a recipe first", () => {
    const long = { match: "all", conditions: on(...Array(12).fill("installed")) } as Condition;
    const line = filterSummary(long, header, words);
    expect(Array.from(line)).toHaveLength(60);
    expect(line.endsWith("…")).toBe(true);
    expect(filterSummary(undefined, header, words, "Quick play")).toBe("Quick play");
    expect(filterSummary({ filter: "installed" } as Condition, header, words, "Quick play")).toBe(
      "Quick play · installed",
    );
  });
});

describe("a shelf made from a saved filter", () => {
  const condition = { match: "all", conditions: on("installed") };
  const random = () => 0.5;

  it("starts on a filter source without a sort, titled by the filter's name", () => {
    const draft = shelfFromFilter({ name: "Couch", condition }, random);
    expect(draft.title).toBe("Couch");
    expect(draft.source).toEqual({ type: "filter", filter: { condition } });
  });

  it("starts on the preview source with the condition as its child filter", () => {
    const source = { type: "tab", tab: "installed" };
    expect(shelfFromFilter({ name: "T", condition, source }, random).source).toEqual({
      ...source,
      childFilter: condition,
    });
  });

  it("starts a smart shelf on the filter's recipe, or a custom one", () => {
    expect(smartFromFilter({ name: "S", mode: "quick_play" }, random)).toMatchObject({
      title: "S",
      mode: "quick_play",
    });
    expect(smartFromFilter({ name: "S" }, random).mode).toBe("custom");
  });
});

describe("a preview source as one value of the dialog's list", () => {
  it("goes there and back for each kind, and the library is no source", () => {
    const sources = [
      { type: "collection", collectionId: "a:b" },
      { type: "tab", tab: "installed" },
      { type: "wishlist" },
      { type: "store" },
    ];
    for (const source of sources) expect(sourceOfValue(sourceValue(source))).toEqual(source);
    expect(sourceValue(undefined)).toBe("library");
    expect(sourceOfValue("library")).toBeUndefined();
    expect(sourceOfValue("tab:")).toBeUndefined();
  });
});
