import { describe, expect, it } from "vitest";
import type { Stored } from "../../src/settings/values";
import { canonicalShelves } from "../../src/shelves/canonical";
import { namesSource, type SourceKind } from "../../src/shelves/named-source";

const external = (sourceId: string) => ({ type: "external", sourceId });
const recipe = (mode: string) => ({ type: "smart", mode });
const composite = (...sources: Stored[]) => ({ type: "composite", combine: "union", sources });
const collection = { type: "collection", collectionId: "c1" };

const DOC: Stored = {
  shelves: [
    { id: "picks", source: external("acme.picks") },
    { id: "nested", source: composite(collection, composite(composite(external("acme.picks")))) },
    { id: "short", source: recipe("acme.short") },
    { id: "mixed", source: composite(recipe("acme.short"), external("other.picks")) },
    { id: "other", source: external("other.picks") },
    { id: "weekend", source: collection },
    { id: "twice", source: external("acme.picks") },
  ],
  smartShelves: [
    { id: "quick", mode: "acme.short" },
    { id: "several", mode: "daily_pick", compositeModes: ["rediscover", "acme.short"] },
    { id: "daily", mode: "daily_pick" },
    { id: "twice", mode: "acme.short" },
  ],
};

const naming = (kind: SourceKind, id: string): string[] =>
  canonicalShelves(DOC)
    .filter((shelf) => namesSource(shelf.source, kind, id))
    .map((shelf) => shelf.id);

describe("the shelves that name a source", () => {
  it("are those on it as an external source, alone or inside a composite", () => {
    expect(naming("source", "acme.picks")).toEqual(["picks", "nested", "twice"]);
    expect(naming("source", "other.picks")).toEqual(["mixed", "other"]);
  });

  it("are those on it as a recipe, and the smart shelves with it among their modes", () => {
    expect(naming("smartSource", "acme.short")).toEqual([
      "short",
      "mixed",
      "quick",
      "several",
      "twice",
    ]);
    expect(naming("smartSource", "rediscover")).toEqual(["several"]);
  });

  it("tell a source from a recipe of the same id", () => {
    expect(naming("smartSource", "acme.picks")).toEqual([]);
    expect(naming("source", "acme.short")).toEqual([]);
    expect(naming("source", "c1")).toEqual([]);
  });

  it("take a built-in list's stored kind as an external one", () => {
    expect(
      namesSource({ type: "builtin", sourceId: "pinned_games" }, "source", "pinned_games"),
    ).toBe(true);
  });

  it("stop where the resolver stops following a composite", () => {
    const deep = (levels: number): Stored =>
      levels === 0 ? external("acme.picks") : composite(deep(levels - 1));
    expect(namesSource(deep(4), "source", "acme.picks")).toBe(true);
    expect(namesSource(deep(5), "source", "acme.picks")).toBe(false);
  });

  it("name nothing through a source that is not one", () => {
    for (const stored of [undefined, null, "acme.picks", 7, {}, { type: "composite" }])
      expect(namesSource(stored, "source", "acme.picks")).toBe(false);
  });
});
