import { describe, expect, it } from "vitest";
import { defaultSettings, migrate, type SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { filterQuery, filterShelf, savedFilters } from "../../src/shelves/saved-filters";

function memoryStore(fields: Doc = {}) {
  let doc = { ...migrate(defaultSettings()), ...fields } as SettingsDocument;
  const saves: Doc[] = [];
  return {
    saves,
    list: (key: string) => (doc as Doc)[key] as Doc[],
    current: () => doc,
    async save(next: SettingsDocument) {
      doc = next;
      saves.push(next);
      return true;
    },
  };
}

const condition = { match: "all", conditions: [{ filter: "installed" }] };

describe("a saved filter's query", () => {
  it("asks the library through a filter source without a preview source", () => {
    expect(filterQuery({ condition })).toEqual({
      type: "filter",
      filter: { sort: "alphabetical", condition },
    });
    expect(filterQuery({})).toEqual({ type: "filter", filter: { sort: "alphabetical" } });
  });

  it("asks a collection or the Store with the condition as its child filter, sorted by name", () => {
    const collection = { type: "collection", collectionId: "favorite" };
    expect(filterQuery({ condition, source: collection })).toEqual({
      ...collection,
      childFilter: condition,
    });
    expect(filterShelf({ id: "f", condition, source: { type: "store" } }, 20)).toEqual({
      id: "f-filter",
      source: { type: "store", childFilter: condition },
      limit: 20,
      sort: "alphabetical",
    });
    expect(filterShelf({ id: "f", condition }, 500)).toEqual({
      id: "f-filter",
      source: { type: "filter", filter: { sort: "alphabetical", condition } },
      limit: 500,
    });
  });
});

describe("changing a saved filter", () => {
  it("writes the name and the fields in one save, and drops a field left unset", async () => {
    const store = memoryStore({
      savedFilters: [
        {
          id: "f",
          updatedAt: 3,
          name: "Old",
          condition,
          description: "Couch",
          source: { type: "store" },
        },
      ],
    });
    const filters = savedFilters(store);
    const next = { match: "any", conditions: [{ filter: "favorite" }] };
    expect(
      await filters.update("savedFilters", "f", " New ", {
        condition: next,
        description: undefined,
      }),
    ).toBe(true);
    expect(store.saves).toHaveLength(1);
    expect(store.list("savedFilters")).toEqual([
      { id: "f", updatedAt: 3, name: "New", condition: next, source: { type: "store" } },
    ]);
    expect(await filters.update("savedFilters", "f", "  ", {})).toBe(false);
    expect(await filters.update("savedFilters", "gone", "Name", {})).toBe(false);
    expect(store.saves).toHaveLength(1);
  });

  it("leaves the shelves made from it as they are", async () => {
    const shelves = [
      { id: "a", title: "A", source: { type: "filter", filter: { condition } } },
      { id: "b", title: "B", source: { type: "filter", filter: { condition } } },
    ];
    const store = memoryStore({ shelves, savedFilters: [{ id: "f", name: "F", condition }] });
    const filters = savedFilters(store);
    await filters.update("savedFilters", "f", "F", { condition: { filter: "favorite" } });
    await filters.rename("savedFilters", "f", "G");
    await filters.remove("savedFilters", "f");
    expect(store.list("shelves")).toEqual(shelves);
  });

  it("duplicates right after the original, cut at 64, in one save and without its clock", async () => {
    const name = "n".repeat(62);
    const store = memoryStore({
      savedFilters: [
        { id: "f", updatedAt: 9, name, condition },
        { id: "g", name: "G" },
      ],
    });
    const copy = await savedFilters(store, () => 0.25).duplicate("savedFilters", "f", "copy");
    expect(copy).toEqual({ id: expect.stringMatching(/^sf_/), name: `${name} (`, condition });
    expect(store.saves).toHaveLength(1);
    expect(store.list("savedFilters").map((f) => f.id)).toEqual(["f", copy?.id, "g"]);
    expect(await savedFilters(store).duplicate("savedFilters", "gone", "copy")).toBeUndefined();
  });
});
