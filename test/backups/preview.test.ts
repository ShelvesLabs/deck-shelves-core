// A handler's snapshot previewed before anything is created, and only the chosen shelves imported.
import { describe, expect, it } from "vitest";
import { chosenOf, previewOf, settingsFiles } from "../../src/backups/files";
import type { SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";

const DOC = {
  shelves: [{ id: "old", title: "Favorites" }],
  smartShelves: [{ id: "q", title: "Quick" }],
  savedFilters: [],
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
  },
};

describe("a handler's snapshot, previewed", () => {
  it("lists each shelf and smart shelf in order, with its state, the taken title and its lines", () => {
    const preview = previewOf(DOC, SNAPSHOT);
    expect(preview?.notes).toEqual(["Two tabs were left out."]);
    expect(preview?.items).toEqual([
      { key: "shelves:t1", title: "Favorites", state: "shown", sameTitle: true, notes: [] },
      {
        key: "shelves:t2",
        title: "RPG",
        state: "hidden",
        sameTitle: false,
        notes: ["The sort has no counterpart."],
      },
      { key: "shelves:t3", title: "", state: "off", sameTitle: false, notes: [] },
      { key: "smartShelves:s1", title: "Late night", state: "shown", sameTitle: false, notes: [] },
    ]);
    expect(previewOf(DOC, "text")).toBeUndefined();
    expect(previewOf(DOC, { shelves: [{ title: "Bare" }] })?.items).toEqual([
      { key: "shelves:#0", title: "Bare", state: "shown", sameTitle: false, notes: [] },
    ]);
  });

  it("keeps only the chosen shelves and smart shelves, the other lists as they come", () => {
    const preview = previewOf(DOC, SNAPSHOT);
    if (!preview) throw new Error("no preview");
    expect(chosenOf(preview, new Set(["shelves:t2", "smartShelves:s1"]))).toEqual({
      state: {
        shelves: [{ id: "t2", title: "RPG", hidden: true }],
        smartShelves: [{ id: "s1", title: "Late night" }],
        savedFilters: [{ id: "f", name: "Kept" }],
      },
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
      },
      writeJson: async () => true,
      readJson: async (path) => (path === "/tabs.json" ? "tabs" : undefined),
      now: () => 0,
    });
    const preview = await files.previewFile(handler, "/tabs.json");
    expect(preview?.items).toHaveLength(4);
    expect(await files.previewThrough(handler, "broken")).toBeUndefined();
    expect(await files.previewFile(handler, "/missing.json")).toBeUndefined();
    expect(await files.previewThrough({}, "tabs")).toBeUndefined();
    if (!preview) throw new Error("no preview");
    expect(await files.importPreview(preview, ["shelves:t1"])).toBe(true);
    expect(order).toEqual(["snapshot", "save"]);
    const shelves = (live as Doc).shelves as Doc[];
    expect(shelves.map((s) => s.id)).toEqual(["old", "t1"]);
    expect((live as Doc).smartShelves).toEqual(DOC.smartShelves);
    expect((live as Doc).savedFilters).toEqual([{ id: "f", name: "Kept" }]);
  });
});
