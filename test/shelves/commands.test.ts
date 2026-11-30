import { describe, expect, it } from "vitest";
import type { SettingsDocument } from "../../src/settings/model";
import { moveAmongShown, type ShelfEvent, shelfCommands } from "../../src/shelves/commands";

type Doc = Record<string, any>;

function harness(doc: Doc) {
  let shown = doc as SettingsDocument;
  let saves = 0;
  const snapshots: string[] = [];
  const commands = shelfCommands({
    store: {
      current: () => shown,
      async save(next) {
        saves += 1;
        shown = next;
        return true;
      },
    },
    environment: { random: () => 0.5 },
    snapshot: async () => snapshots.push("manual"),
  });
  const events: ShelfEvent[] = [];
  commands.subscribe((e) => events.push(e));
  return { commands, events, snapshots, saves: () => saves, doc: () => shown as Doc };
}

const shelf = (id: string, fields: Doc = {}) => ({
  id,
  title: id,
  source: { type: "tab", tab: "all" },
  ...fields,
});

describe("shelf commands", () => {
  it("adds first or after a shelf, duplicates next to it and removes, each with its event", async () => {
    const h = harness({ shelves: [shelf("a"), shelf("b")], smartShelves: [] });
    await h.commands.add({ title: "New" });
    await h.commands.add({ id: "c", title: "C" }, "a");
    const copy = await h.commands.duplicate("b", "(copy)");
    await h.commands.remove("a");
    expect(h.doc().shelves.map((s: Doc) => s.title)).toEqual(["New", "C", "b", "b (copy)"]);
    expect(copy?.id).toMatch(/^s_/);
    expect(h.events.map((e) => e.change)).toEqual(["added", "added", "added", "removed"]);
  });

  it("saves nothing for a change that changes nothing", async () => {
    const h = harness({ shelves: [shelf("a", { limit: 20 })] });
    expect(await h.commands.change("a", { limit: 20 })).toBe(false);
    expect(await h.commands.change("missing", { limit: 5 })).toBe(false);
    expect(h.saves()).toBe(0);
    expect(h.events).toEqual([]);
  });

  it("turns a shelf manual when a game is added, keeping the earlier sort as the base", async () => {
    const h = harness({
      shelves: [shelf("a", { sort: "recent", sortReverse: true })],
      smartShelves: [shelf("m", { sort: "manual", manualOrder: [5] })],
    });
    await h.commands.addGame("a", 7);
    expect(h.doc().shelves[0]).toMatchObject({
      sort: "manual",
      sortReverse: false,
      manualBaseSort: "recent",
      manualOrder: [7],
    });
    await h.commands.addGame("m", 8);
    expect(h.doc().smartShelves[0]).toMatchObject({ manualOrder: [5, 8] });
    expect(h.doc().smartShelves[0].manualBaseSort).toBeUndefined();
    await h.commands.removeGame("a", 7);
    expect(h.doc().shelves[0]).toMatchObject({ sort: "manual", manualOrder: [] });
  });

  it("moves past the next shown shelf, in the unified list when it is on", async () => {
    expect(moveAmongShown(["a", "b", "c"], "a", 1, (id) => id !== "b")).toEqual(["b", "c", "a"]);
    expect(moveAmongShown(["a", "b"], "a", -1, () => true)).toBeUndefined();
    const h = harness({
      unifiedListEnabled: true,
      allShelvesOrder: ["m"],
      shelves: [shelf("a")],
      smartShelves: [shelf("m")],
    });
    await h.commands.move("a", -1);
    expect(h.doc().allShelvesOrder).toEqual(["a", "m"]);
  });

  it("folds a shelf into another as a union after a snapshot", async () => {
    const h = harness({
      shelves: [shelf("a"), shelf("b", { source: { type: "collection", collectionId: "c1" } })],
    });
    await h.commands.compose("b", "a");
    expect(h.snapshots).toEqual(["manual"]);
    expect(h.doc().shelves).toHaveLength(1);
    expect(h.doc().shelves[0].source).toEqual({
      type: "composite",
      combine: "union",
      sources: [
        { type: "tab", tab: "all" },
        { type: "collection", collectionId: "c1" },
      ],
    });
  });
});
