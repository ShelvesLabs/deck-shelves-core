import { describe, expect, it } from "vitest";
import { type FilterPick, filterSearch } from "../../src/home/filter-search";

const doc = {
  savedFilters: [
    { id: "a", name: "Couch co-op" },
    { id: "b", name: "Couch racing" },
  ],
  savedSmartFilters: [{ id: "s", name: "Couch evenings", mode: "quick_play" }],
};

describe("the saved filters in the Home's search", () => {
  it("finds each filter by name, with its list as the subtitle", async () => {
    const search = filterSearch(() => doc);
    search.subtitles((list) => (list === "savedFilters" ? "Filter" : "Smart filter"));
    const hits = await search.provider.search("couch", 10);
    expect(hits.map((h) => h.title).sort()).toEqual([
      "Couch co-op",
      "Couch evenings",
      "Couch racing",
    ]);
    expect(hits.find((h) => h.title === "Couch evenings")?.subtitle).toBe("Smart filter");
    expect(await search.provider.search("c", 10)).toEqual([]);
    const racing = await search.provider.search("racing", 10);
    expect(racing.map((h) => h.title)).toEqual(["Couch racing"]);
  });

  it("tells the screens which filter was picked", async () => {
    const search = filterSearch(() => doc);
    const picks: FilterPick[] = [];
    const stop = search.subscribe((pick) => picks.push(pick));
    const [hit] = await search.provider.search("evenings", 10);
    hit?.onActivate?.();
    expect(picks).toEqual([{ list: "savedSmartFilters", filter: doc.savedSmartFilters[0] }]);
    stop();
    hit?.onActivate?.();
    expect(picks).toHaveLength(1);
  });
});
