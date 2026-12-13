// A handler's snapshot previewed before anything is created, and only the chosen entities imported.
import { describe, expect, it } from "vitest";
import { chosenOf, previewOf, settingsFiles } from "../../src/backups/files";
import type { SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";

const DOC = {
  shelves: [{ id: "old", title: "Favorites" }],
  smartShelves: [{ id: "q", title: "Quick" }],
  savedFilters: [{ id: "k", name: "Kept" }],
} as unknown as SettingsDocument;

const SNAPSHOT = {
  deckShelvesSnapshot: 1,
  state: {
    shelves: [
      { id: "t1", title: "Favorites " },
      { id: "t2", title: "RPG", hidden: true },
      { id: "t3", title: "", enabled: false },
      "not a shelf",
    ],
    smartShelves: [{ id: "s1", title: "Late night" }],
    savedFilters: [{ id: "f", name: "Kept" }],
  },
  report: {
    file: ["Two tabs were left out.", { key: "not text" }],
    shelves: { t2: ["The sort has no counterpart."], t3: [7] },
    items: { f: ["Needs Acme"] },
    collections: { s1: ["c9"] },
    collectionNames: { c9: "Couch" },
    enable: ["s1"],
  },
};

const item = (key: string, kind: string, title: string, more: Doc = {}) => ({
  key,
  kind,
  title,
  state: "shown",
  sameTitle: false,
  notes: [],
  needs: [],
  ...more,
});

describe("a handler's snapshot, previewed", () => {
  it("lists each entity by kind in order, with its state, the taken title, its lines and needs", () => {
    const preview = previewOf(DOC, SNAPSHOT);
    expect(preview?.notes).toEqual(["Two tabs were left out."]);
    expect(preview?.items).toEqual([
      item("shelves:t1", "shelves", "Favorites", { sameTitle: true }),
      item("shelves:t2", "shelves", "RPG", {
        state: "hidden",
        notes: ["The sort has no counterpart."],
      }),
      item("shelves:t3", "shelves", "", { state: "off" }),
      item("smartShelves:s1", "smartShelves", "Late night", {
        needs: [{ id: "c9", name: "Couch" }],
      }),
      item("savedFilters:f", "savedFilters", "Kept", { sameTitle: true, notes: ["Needs Acme"] }),
    ]);
    expect(previewOf(DOC, "text")).toBeUndefined();
    expect(previewOf(DOC, { shelves: [{ title: "Bare" }] })?.items).toEqual([
      item("shelves:#0", "shelves", "Bare"),
    ]);
  });

  it("keeps only the chosen entities, each with the collection picked in place of the one it lacks", () => {
    const preview = previewOf(DOC, SNAPSHOT);
    if (!preview) throw new Error("no preview");
    expect(chosenOf(preview, new Set(["shelves:t2", "smartShelves:s1"]))).toEqual({
      state: {
        shelves: [{ id: "t2", title: "RPG", hidden: true }],
        smartShelves: [{ id: "s1", title: "Late night" }],
        savedFilters: [],
        savedSmartFilters: [],
        alerts: [],
      },
    });
    const withShelf = {
      ...SNAPSHOT,
      state: {
        smartShelves: [
          {
            id: "s1",
            title: "Late",
            enabled: false,
            condition: { options: { collectionId: "c9" } },
          },
        ],
      },
    };
    const picked = previewOf(DOC, withShelf);
    if (!picked) throw new Error("no preview");
    const chosen = new Set(["smartShelves:s1"]);
    expect(chosenOf(picked, chosen, { "smartShelves:s1": { c9: "mine" } }).state).toMatchObject({
      smartShelves: [{ enabled: true, condition: { options: { collectionId: "mine" } } }],
    });
    expect(chosenOf(picked, chosen).state).toMatchObject({
      smartShelves: [{ enabled: false, condition: { options: { collectionId: "c9" } } }],
    });
  });

  it("imports the chosen ones after the existing ones, the import snapshot first", async () => {
    const order: string[] = [];
    let live: SettingsDocument = DOC;
    const handler = {
      import: async (text: string) => (text === "tabs" ? JSON.stringify(SNAPSHOT) : "{"),
    };
    const files = settingsFiles({
      current: () => live,
      save: async (next) => {
        order.push("save");
        live = next;
        return true;
      },
      snapshot: async () => {
        order.push("snapshot");
        return true;
      },
      writeJson: async () => true,
      readJson: async (path) => (path === "/tabs.json" ? "tabs" : undefined),
      now: () => 0,
    });
    const preview = await files.previewFile(handler, "/tabs.json");
    expect(preview?.items).toHaveLength(5);
    expect(await files.previewThrough(handler, "broken")).toBeUndefined();
    expect(await files.previewFile(handler, "/missing.json")).toBeUndefined();
    expect(await files.previewThrough({}, "tabs")).toBeUndefined();
    if (!preview) throw new Error("no preview");
    expect(await files.importPreview(preview, ["shelves:t1"])).toBe(true);
    expect(order).toEqual(["snapshot", "save"]);
    const shelves = (live as Doc).shelves as Doc[];
    expect(shelves.map((s) => s.id)).toEqual(["old", "t1"]);
    expect((live as Doc).smartShelves).toEqual(DOC.smartShelves);
    expect((live as Doc).savedFilters).toEqual(DOC.savedFilters);
  });
});
