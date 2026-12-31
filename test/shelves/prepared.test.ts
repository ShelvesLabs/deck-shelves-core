import type { AliasFieldCondition, FilterAlias, SortAlias } from "@deck-shelves/api";
import { type Condition, expandCondition } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { prepared } from "../../src/shelves/prepared";

const CLOCK = { now: Date.parse("2026-10-15T15:00:00Z"), offsetMinutes: 0 };

const aliases = (...list: FilterAlias[]) => ({
  filters: Object.fromEntries(list.map((a) => [a.filterType, a])),
  sorts: {} as Record<string, SortAlias>,
});

// What the resolver reads the stored condition as, once prepared.
function readAs(alias: FilterAlias, stored: Condition, joined = false): Condition {
  const ready = prepared(aliases(alias));
  const c = ready.condition(stored, joined) as Condition;
  return expandCondition(c, ready.definitions, CLOCK, joined);
}

const field = (value: unknown): AliasFieldCondition =>
  ({ field: "acme.score", operator: "greaterThan", value }) as AliasFieldCondition;

describe("prepared aliases", () => {
  it("leaves the aliases, conditions and sorts as they are when no alias holds a member", () => {
    const definitions = aliases({ filterType: "acme.plain", condition: field({ option: "n" }) });
    const ready = prepared(definitions);
    const stored: Condition = { filter: "acme.plain", options: { n: "1" } };
    const sort = { keys: "acme.key" };
    expect(ready.definitions).toBe(definitions);
    expect(ready.condition(stored)).toBe(stored);
    expect(ready.sort(sort, "filter")).toBe(sort);
  });

  it("reads members in choices, bounds, lists and times before now, but not in a member template", () => {
    const alias: FilterAlias = {
      filterType: "acme.mixed",
      condition: {
        option: "mode",
        cases: { weighted: field({ option: "n", trim: true }) },
        ifMissing: {
          match: "count",
          atLeast: { option: "least", strictNumbers: true, default: 1 },
          conditions: [field([{ option: "n", trim: true }])],
        },
        otherwise: {
          match: "weighted",
          threshold: { option: "least", trim: true },
          conditions: { option: "list", each: field({ member: "n" }) },
        },
      },
    };
    expect(
      readAs(alias, { filter: "acme.mixed", options: { mode: "weighted", n: " 2 " } }),
    ).toEqual({ field: "acme.score", operator: "greaterThan", value: "2" });
    expect(readAs(alias, { filter: "acme.mixed", options: { least: "3", n: " 2" } })).toMatchObject(
      {
        match: "count",
        atLeast: 1,
        conditions: [{ value: ["2"] }],
      },
    );
    const ago: FilterAlias = {
      filterType: "acme.ago",
      condition: field({ secondsAgo: { option: "days", times: 86_400, strictNumbers: true } }),
    };
    expect(readAs(ago, { filter: "acme.ago", options: { days: 1 } })).toMatchObject({
      value: CLOCK.now - 86_400_000,
    });
  });

  it("reads numeric text against a number default unless only a stored number counts", () => {
    const alias = (strictNumbers: boolean): FilterAlias => ({
      filterType: "acme.n",
      condition: field({ option: "n", default: 5, trim: true, strictNumbers }),
    });
    const stored: Condition = { filter: "acme.n", options: { n: " 7 " } };
    expect(readAs(alias(false), stored)).toMatchObject({ value: 7 });
    expect(readAs(alias(true), stored)).toMatchObject({ value: 5 });
    expect(readAs(alias(false), { filter: "acme.n", options: { n: "seven" } })).toMatchObject({
      value: 5,
    });
  });

  it("reads a declared option at its default while unset, and not outside its shape", () => {
    const alias: FilterAlias = {
      filterType: "acme.least",
      condition: {
        match: "all",
        conditions: [
          field({ option: "n" }),
          { option: "mode", cases: { wide: field(0) }, otherwise: field(1) },
        ],
      },
      options: [
        { name: "n", label: "N", type: "number", min: 0, max: 10, step: 1, default: 3 },
        { name: "mode", label: "Mode", type: "enum", values: ["wide", "narrow"], default: "wide" },
      ],
    };
    const read = (options: Record<string, unknown>) =>
      readAs(alias, { filter: "acme.least", options });
    expect(read({})).toMatchObject({ conditions: [{ value: 3 }, { value: 0 }] });
    expect(read({ n: 7, mode: "narrow" })).toMatchObject({
      conditions: [{ value: 7 }, { value: 1 }],
    });
    const outside: Condition = { filter: "acme.least", options: { n: 11 } };
    const ready = prepared(aliases(alias));
    const c = ready.condition(outside) as Condition;
    expect(expandCondition(c, ready.definitions, CLOCK)).toBe(c);
  });

  it("prepares the stored conditions a plugin's type holds, and answers only where the type may be read", () => {
    const inner: FilterAlias = {
      filterType: "acme.inner",
      condition: field({ option: "n" }),
      ifUnreadable: true,
    };
    const outer: FilterAlias = {
      filterType: "acme.outer",
      condition: { match: "all", conditions: { option: "held" } },
      joined: true,
    };
    const ready = prepared(aliases(inner, outer));
    const stored: Condition = {
      filter: "acme.outer",
      options: { held: [{ filter: "acme.inner" }] },
    };
    expect(ready.condition(stored)).toEqual({
      filter: "acme.outer",
      options: { held: [{ match: "all", conditions: [] }] },
    });
    // Not on a composite's joined set: the type is left there as stored.
    expect(ready.condition({ filter: "acme.inner" }, true)).toEqual({ filter: "acme.inner" });
    expect(ready.condition(undefined)).toBeUndefined();
  });
});
