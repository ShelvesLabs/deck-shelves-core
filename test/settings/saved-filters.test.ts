import { describe, expect, it } from "vitest";
import { parseSettings } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { sanitizeInBackend } from "../support/backend";

const parse = (raw: unknown): Doc => parseSettings(raw).document as Doc;
const condition = { filter: "installed" };
const filter = (id: string, fields: Doc = {}): Doc => ({ id, name: id, condition, ...fields });

const SOURCES: Record<string, Doc> = {
  collection: { type: "collection", collectionId: "favorite" },
  tab: { type: "tab", tab: "installed" },
  wishlist: { type: "wishlist" },
  store: { type: "store" },
  filter: { type: "filter", filter: { condition } },
  composite: { type: "composite", sources: [{ type: "tab", tab: "all" }] },
  smart: { type: "smart", mode: "quick_play" },
};

const raw = {
  schemaVersion: 3,
  savedFilters: [
    filter("long", { description: "d".repeat(250) }),
    filter("blank", { description: "   " }),
    ...Object.entries(SOURCES).map(([kind, source]) => filter(kind, { source })),
    filter("child", { source: { ...SOURCES.store, childFilter: condition } }),
  ],
};

describe("a saved filter's description and preview source", () => {
  it("cuts the description at 200, drops a blank one, and keeps only the four preview kinds", () => {
    const list = parse(raw).savedFilters as Doc[];
    const byId = new Map(list.map((f) => [f.id, f]));
    expect(byId.get("long")?.description).toBe("d".repeat(200));
    expect(byId.get("blank")).not.toHaveProperty("description");
    for (const kind of ["collection", "tab", "wishlist", "store"])
      expect(byId.get(kind)?.source).toEqual(SOURCES[kind]);
    for (const kind of ["filter", "composite", "smart"])
      expect(byId.get(kind)).not.toHaveProperty("source");
    expect(byId.get("child")?.source).toEqual(SOURCES.store);
  });

  it("reads the same on both sides", () => {
    const once = parse(raw);
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(once);
    expect(parse(sanitizeInBackend([once])[0])).toEqual(once);
  });
});
