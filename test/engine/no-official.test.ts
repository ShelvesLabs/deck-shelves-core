// The Engine holds no official filter type, sort key or rule kind: they reach it only as the
// `game` and `device` providers' aliases, and without them each is absent.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as engine from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { OFFICIAL_FILTER_TYPES, OFFICIAL_SORT_KEYS, ORDERS } from "../../src/providers/definitions";
import { OFFICIAL_RULE_KINDS } from "../../src/providers/rules";
import { REFERENCE_CLOCK, referenceSnapshot } from "../support/snapshot";

const DEFINED_SORTS = OFFICIAL_SORT_KEYS.filter((k) => !(ORDERS as readonly string[]).includes(k));
// The collection source family shares its word with the collection filter type, the offline
// state with the offline rule kind, and two choices of a source's policy (leaving `hidden` items
// out, keeping `added` items once) with the hidden and added filter types.
const SHARED_WORDS = new Set(["collection", "offline", "hidden", "added"]);

describe("the Engine and the official ids", () => {
  const snapshot = referenceSnapshot();
  const ask = (source: engine.Source, sort?: engine.Sort): engine.Request => ({
    source,
    limit: 20,
    viewId: "case",
    seed: 1,
    clock: REFERENCE_CLOCK,
    ...(sort ? { sort } : {}),
  });

  it("gives each official filter type, sort key and rule kind absent when no alias defines it", () => {
    for (const type of [...OFFICIAL_FILTER_TYPES, ...OFFICIAL_RULE_KINDS]) {
      const result = engine.resolve(ask({ kind: "filter", condition: { filter: type } }), snapshot);
      expect(result.absent, type).toEqual([`condition ${type}`]);
    }
    for (const key of DEFINED_SORTS) {
      const result = engine.resolve(ask({ kind: "filter" }, { keys: key }), snapshot);
      expect(result.absent, key).toEqual([`sort ${key}`]);
    }
  });

  it("neither exports nor writes an official id", () => {
    const ids = [...OFFICIAL_FILTER_TYPES, ...DEFINED_SORTS, ...OFFICIAL_RULE_KINDS];
    expect(Object.keys(engine).filter((name) => ids.includes(name))).toEqual([]);
    const built = readFileSync(fileURLToPath(import.meta.resolve("@santojon/resolver")), "utf8");
    const written = ids.filter(
      (id) =>
        !SHARED_WORDS.has(id) && [`"${id}"`, `'${id}'`, `\`${id}\``].some((q) => built.includes(q)),
    );
    expect(written).toEqual([]);
  });
});
