import { describe, expect, it } from "vitest";
import type { Condition } from "../../src/conditions";
import { FILTER_TYPES, startingOptions } from "../../src/editor/conditions";
import { SHELF_TEMPLATES, SMART_TEMPLATES } from "../../src/editor/templates";
import { sameFilter, translate } from "../../src/steam-collections/dynamic";

const PLAIN = { smart: false, dedupeAll: false };

const one = (filter: string, options?: Record<string, unknown>): Condition => ({ filter, options });
const shelfOf = (condition: Condition | undefined, more: Record<string, unknown> = {}) => ({
  id: "s1",
  source: { type: "filter", filter: { sort: "alphabetical", condition } },
  ...more,
});
const of = (...conditions: Condition[]) => translate(shelfOf({ match: "all", conditions }), PLAIN);
const filterOf = (...conditions: Condition[]) => {
  const made = of(...conditions);
  return made.ok ? made.filter : made.why;
};
const levels = (filter: string, ...picked: string[]) => one(filter, { levels: picked });

describe("a shelf as a dynamic collection", () => {
  it("takes a rating filter only at the sets of levels Steam has a filter for", () => {
    for (const device of ["deck", "machine", "frame"]) {
      const type = `${device}Compatibility`;
      expect(filterOf(levels(type, "verified"))).toEqual({
        features: { all: [`${device}-verified`] },
      });
      expect(filterOf(levels(type, "playable", "verified", "verified"))).toEqual({
        features: { all: [`${device}-playable`] },
      });
      for (const picked of [
        [],
        ["playable"],
        ["unknown"],
        ["unsupported"],
        ["verified", "unknown"],
        ["verified", "playable", "unknown"],
        ["verified", "playable", "unsupported"],
        ["verified", "playable", "unknown", "unsupported"],
      ])
        expect(of(levels(type, ...picked))).toEqual({ ok: false, why: "filter", type });
    }
    expect(of(one("deckCompatibility"))).toMatchObject({ ok: false, why: "filter" });
    expect(of(one("deckCompatibility", { levels: "verified" }))).toMatchObject({ ok: false });
  });

  it("reads the one passing SteamOS verdict as playable", () => {
    expect(filterOf(levels("steamosCompatibility", "playable"))).toEqual({
      features: { all: ["steamos-compatible"] },
    });
    for (const picked of [
      ["verified"],
      ["verified", "playable"],
      ["unknown"],
      ["playable", "unknown"],
    ])
      expect(filterOf(levels("steamosCompatibility", ...picked))).toBe("filter");
  });

  it("takes controller support from partial up or full alone, never one that keeps all", () => {
    expect(filterOf(one("controllerSupport", { min: 1 }))).toEqual({
      features: { all: ["controller"] },
    });
    expect(filterOf(one("controllerSupport"))).toEqual({ features: { all: ["controller"] } });
    expect(filterOf(one("controllerSupport", { min: "2" }))).toEqual({
      categories: { all: [28] },
    });
    for (const min of [0, 3, null, "full"])
      expect(filterOf(one("controllerSupport", { min }))).toBe("filter");
  });

  it("takes the store's categories and tags by id, all of them or any of them", () => {
    expect(filterOf(one("storeCategory", { ids: [1, 9], mode: "any" }))).toEqual({
      categories: { any: [1, 9] },
    });
    expect(filterOf(one("storeCategory", { ids: ["22", 22, "30"], mode: "all" }))).toEqual({
      categories: { all: [22, 30] },
    });
    expect(filterOf(one("storeCategory", { ids: [28] }))).toEqual({ categories: { all: [28] } });
    expect(filterOf(one("storeTag", { tags: ["19", "492"] }))).toEqual({
      tags: { any: [19, 492] },
    });
    for (const options of [
      {},
      { ids: [] },
      { ids: ["028"] },
      { ids: [1.5] },
      { ids: [-2] },
      { ids: ["1e3"] },
      { ids: "28" },
    ])
      expect(filterOf(one("storeCategory", options))).toBe("filter");
    expect(of(one("storeTag", { tags: ["19", "Roguelike"], mode: "all" }))).toEqual({
      ok: false,
      why: "filter",
      type: "storeTag",
    });
  });

  it("joins conditions under all into one filter, each part all or any and never both", () => {
    expect(
      filterOf(
        levels("deckCompatibility", "verified"),
        one("controllerSupport", { min: 1 }),
        one("controllerSupport", { min: 2 }),
        one("storeCategory", { ids: [1, 9], mode: "all" }),
        one("storeTag", { tags: ["19", "21"], mode: "any" }),
      ),
    ).toEqual({
      features: { all: ["deck-verified", "controller"] },
      categories: { all: [28, 1, 9] },
      tags: { any: [19, 21] },
    });
    expect(
      filterOf(
        one("storeCategory", { ids: [1, 9], mode: "any" }),
        one("controllerSupport", { min: 2 }),
      ),
    ).toBe("joined");
    expect(
      filterOf(
        one("storeTag", { tags: ["19", "21"], mode: "any" }),
        one("storeTag", { tags: ["4", "5"], mode: "any" }),
      ),
    ).toBe("joined");
  });

  it("joins conditions under any only inside one part of the filter", () => {
    const any = (...conditions: Condition[]) => {
      const made = translate(shelfOf({ match: "any", conditions }), PLAIN);
      return made.ok ? made.filter : made.why;
    };
    expect(
      any(levels("deckCompatibility", "verified"), levels("steamosCompatibility", "playable")),
    ).toEqual({ features: { any: ["deck-verified", "steamos-compatible"] } });
    expect(
      any(one("storeCategory", { ids: [1, 9], mode: "any" }), one("storeCategory", { ids: [2] })),
    ).toEqual({ categories: { any: [1, 9, 2] } });
    expect(any(levels("deckCompatibility", "verified"), one("storeCategory", { ids: [2] }))).toBe(
      "joined",
    );
    expect(
      any(one("storeCategory", { ids: [1, 9], mode: "all" }), one("storeCategory", { ids: [2] })),
    ).toBe("joined");
    expect(any(levels("deckCompatibility", "verified"))).toEqual({
      features: { all: ["deck-verified"] },
    });
  });

  it("has none for a negation, a group inside, a plugin's field or no filter at all", () => {
    const verified = levels("deckCompatibility", "verified");
    expect(of({ ...verified, negate: true })).toEqual({
      ok: false,
      why: "filter",
      type: "deckCompatibility",
    });
    expect(filterOf(verified, { match: "any", conditions: [verified] })).toBe("joined");
    expect(filterOf({ match: "count", atLeast: 1, conditions: [verified] })).toBe("joined");
    expect(of({ field: "ext.rating", operator: "equals", value: 3 })).toEqual({
      ok: false,
      why: "filter",
    });
    expect(translate(shelfOf(undefined), PLAIN)).toEqual({ ok: false, why: "unfiltered" });
    expect(translate(shelfOf({ ...verified, negate: true }), PLAIN)).toMatchObject({ ok: false });
    expect(
      translate(shelfOf({ match: "all", negate: true, conditions: [verified] }), PLAIN),
    ).toEqual({ ok: false, why: "joined" });
  });

  it("has a pair for four filter types as the editor starts them, and names one without", () => {
    const paired = FILTER_TYPES.filter(
      (type) => of({ filter: type, options: startingOptions(type) }).ok,
    );
    expect(paired).toEqual([
      "deckCompatibility",
      "controllerSupport",
      "machineCompatibility",
      "frameCompatibility",
    ]);
    expect(of(one("installed"), one("cloudAvailable"), one("nameIncludes", { text: "a" }))).toEqual(
      { ok: false, why: "filter", type: "installed" },
    );
    expect(of(levels("deviceCompatibility", "verified"))).toMatchObject({ ok: false });
    expect(of(one("shortcutType", { kinds: ["game"] }))).toMatchObject({ ok: false });
    expect(of(one("hidden", { mode: "exclude" }))).toMatchObject({ ok: false });
  });

  it("has none for a smart shelf, another source, or a shelf that takes games out itself", () => {
    const verified = {
      match: "all",
      conditions: [levels("deckCompatibility", "verified")],
    } as const;
    expect(translate(shelfOf(verified), { ...PLAIN, smart: true })).toEqual({
      ok: false,
      why: "smart",
    });
    for (const source of [{ type: "collection", collectionId: "c" }, { type: "tab" }, undefined])
      expect(translate({ id: "s", source }, PLAIN)).toEqual({ ok: false, why: "source" });
    expect(translate(shelfOf(verified, { hiddenAppIds: [7] }), PLAIN)).toEqual({
      ok: false,
      why: "hidden",
    });
    expect(translate(shelfOf(verified), { ...PLAIN, added: true })).toEqual({
      ok: false,
      why: "added",
    });
    expect(translate(shelfOf(verified, { hiddenAppIds: [] }), PLAIN).ok).toBe(true);
    expect(translate(shelfOf(verified, { dedupeByExactName: true }), PLAIN)).toEqual({
      ok: false,
      why: "same-name",
    });
    expect(translate(shelfOf(verified), { ...PLAIN, dedupeAll: true })).toEqual({
      ok: false,
      why: "same-name",
    });
  });

  it("finds no pair in the templates a shelf starts from", () => {
    const paired = SHELF_TEMPLATES.filter(
      (template) => translate({ id: "s", source: template.source }, PLAIN).ok,
    );
    expect(paired.map((template) => template.id)).toEqual([]);
    expect(SMART_TEMPLATES.length).toBeGreaterThan(0);
  });

  it("tells two filters that ask the same of Steam, in any order", () => {
    const a = {
      features: { all: ["deck-verified", "controller"] },
      tags: { any: [2, 1] },
    } as const;
    const b = {
      tags: { any: [1, 2] },
      features: { all: ["controller", "deck-verified"] },
    } as const;
    expect(sameFilter(a, b)).toBe(true);
    expect(sameFilter(a, { ...b, tags: { all: [1, 2] } })).toBe(false);
    expect(sameFilter(a, { features: a.features })).toBe(false);
  });

  it("has no pair for a condition of no known shape", () => {
    for (const tree of ["installed", 7, { match: "all", conditions: [null] }])
      expect(translate(shelfOf(tree as never), PLAIN)).toEqual({ ok: false, why: "filter" });
  });
});
