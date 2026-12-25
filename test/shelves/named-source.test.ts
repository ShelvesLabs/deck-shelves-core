import { describe, expect, it } from "vitest";
import type { Stored } from "../../src/settings/values";
import { namesSource, type SourceKind, shelfNames, shelfOf } from "../../src/shelves/named-source";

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

function naming(kind: SourceKind, id: string): string[] {
  const all = [
    ...(DOC.shelves ?? []).map((shelf) => ({ shelf, smart: false })),
    ...(DOC.smartShelves ?? []).map((shelf) => ({ shelf, smart: true })),
  ];
  return all.filter((found) => shelfNames(found, kind, id)).map((found) => String(found.shelf.id));
}

describe("the shelves that name a source", () => {
  it("are those on it as an external source, alone or inside a composite", () => {
    expect(naming("source", "acme.picks")).toEqual(["picks", "nested", "twice"]);
    expect(naming("source", "other.picks")).toEqual(["mixed", "other"]);
  });

  it("are those that run it as a recipe, and the smart shelves with it among their modes", () => {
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

describe("the shelf an id means", () => {
  it("is the shelf before a smart shelf of the same id", () => {
    expect(shelfOf(DOC, "twice")).toEqual({ shelf: DOC.shelves?.[6], smart: false });
    expect(shelfOf(DOC, "quick")).toEqual({ shelf: DOC.smartShelves?.[0], smart: true });
  });

  it("is none for an id the document lacks, or a document without shelves", () => {
    expect(shelfOf(DOC, "missing")).toBeUndefined();
    expect(shelfOf({}, "picks")).toBeUndefined();
  });
});
