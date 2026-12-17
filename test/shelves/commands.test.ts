import { describe, expect, it } from "vitest";
import type { SettingsDocument } from "../../src/settings/model";
import {
  moveAmongShown,
  type ShelfEvent,
  shelfCommands,
  unifiedShelfIds,
} from "../../src/shelves/commands";
import type { Doc } from "../../src/settings/values";

function harness(doc: Doc | undefined, keepsDocument = true) {
  let shown = doc as SettingsDocument | undefined;
  let saves = 0;
  const snapshots: string[] = [];
  const commands = shelfCommands({
    store: {
      current: () => shown,
      async save(next) {
        saves += 1;
        if (keepsDocument) shown = next;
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
    expect((h.doc().shelves as Doc[]).map((s: Doc) => s.title)).toEqual([
      "New",
      "C",
      "b",
      "b (copy)",
    ]);
    expect(copy?.id).toMatch(/^s_/);
    expect(h.events.map((e) => e.change)).toEqual(["added", "added", "added", "removed"]);
  });

  it("resets the shelves or the smart shelves to their defaults, one removed event per shelf", async () => {
    const smart = (id: string) => ({ id, title: id, mode: "quick_play" });
    const h = harness({
      shelves: [shelf("a"), shelf("b")],
      allShelvesOrder: ["b", "m", "a"],
      unifiedListEnabled: true,
      smartShelves: [smart("m"), smart("n")],
      smartShelvesEnabled: true,
      smartSurpriseMe: true,
      smartSurpriseMeCount: 3,
    });
    expect(await h.commands.reset("shelves")).toBe(true);
    expect(h.doc()).toMatchObject({ shelves: [], allShelvesOrder: [], unifiedListEnabled: true });
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual(["m", "n"]);
    expect(await h.commands.reset("smart")).toBe(true);
    expect(h.doc()).toMatchObject({
      smartShelves: [],
      smartShelvesEnabled: false,
      smartSurpriseMe: false,
      smartSurpriseMeCount: 0,
    });
    expect(h.events).toEqual([
      { shelf: "a", change: "removed" },
      { shelf: "b", change: "removed" },
      { shelf: "m", change: "removed" },
      { shelf: "n", change: "removed" },
    ]);
    expect(await h.commands.reset("shelves")).toBe(false);
    expect(h.saves()).toBe(2);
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
    expect((h.doc().shelves as Doc[])[0]).toMatchObject({
      sort: "manual",
      sortReverse: false,
      manualBaseSort: "recent",
      manualOrder: [7],
    });
    await h.commands.addGame("m", 8);
    expect((h.doc().smartShelves as Doc[])[0]).toMatchObject({ manualOrder: [5, 8] });
    expect((h.doc().smartShelves as Doc[])[0].manualBaseSort).toBeUndefined();
    await h.commands.removeGame("a", 7);
    expect((h.doc().shelves as Doc[])[0]).toMatchObject({ sort: "manual", manualOrder: [] });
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
    expect((h.doc().shelves as Doc[])[0].source).toEqual({
      type: "composite",
      combine: "union",
      sources: [
        { type: "tab", tab: "all" },
        { type: "collection", collectionId: "c1" },
      ],
    });
  });

  it("answers nothing while the document is not loaded", async () => {
    const h = harness(undefined);
    const results = [
      await h.commands.add({ title: "x" }),
      await h.commands.addSmart({ title: "x" }),
      await h.commands.remove("a"),
      await h.commands.duplicate("a", "(copy)"),
      await h.commands.compose("a", "b"),
      await h.commands.move("a", 1),
      h.commands.canMove("a", 1),
      await h.commands.reorder(["a"]),
      await h.commands.reorderSmart(["a"]),
      await h.commands.moveSmart("a", 1),
      h.commands.canAppend("a", 1),
      await h.commands.change("a", { limit: 1 }),
    ];
    expect(results.filter(Boolean)).toEqual([]);
    expect(h.saves()).toBe(0);
  });

  it("answers nothing for a shelf the document does not list", async () => {
    const h = harness({ shelves: [shelf("a"), shelf("b")], smartShelves: [shelf("m")] });
    expect(await h.commands.remove("zz")).toBe(false);
    expect(await h.commands.duplicate("zz", "(copy)")).toBeUndefined();
    expect(await h.commands.compose("a", "zz")).toBe(false);
    expect(await h.commands.compose("zz", "a")).toBe(false);
    expect(await h.commands.move("zz", 1)).toBe(false);
    expect(h.commands.canMove("zz", 1)).toBe(false);
    expect(h.commands.canAppend("zz", 1)).toBe(false);
    expect(await h.commands.moveSmart("zz", 1)).toBe(false);
    expect(h.saves()).toBe(0);
  });

  it("adds first when the shelf to follow is not there", async () => {
    const h = harness({ shelves: [shelf("a")] });
    await h.commands.add({ id: "n" }, "zz");
    expect((h.doc().shelves as Doc[]).map((s) => s.id)).toEqual(["n", "a"]);
  });

  it("adds a shelf first on the Home, in the unified order once it is on or was saved", async () => {
    const split = harness({ shelves: [shelf("a")], smartShelves: [shelf("s")] });
    expect((await split.commands.addFirst(shelf("n")))?.id).toBe("n");
    expect((split.doc().shelves as Doc[]).map((s) => s.id)).toEqual(["n", "a"]);
    expect(split.doc().allShelvesOrder).toBeUndefined();
    expect(split.events).toEqual([{ shelf: "n", change: "added" }]);
    const unified = harness({
      unifiedListEnabled: true,
      shelves: [shelf("a")],
      smartShelves: [shelf("s")],
      allShelvesOrder: ["s", "a"],
    });
    await unified.commands.addFirst(shelf("n"));
    expect(unified.doc().allShelvesOrder).toEqual(["n", "s", "a"]);
    expect(unified.saves()).toBe(1);
    const saved = harness({ shelves: [shelf("a")], allShelvesOrder: ["a"] });
    await saved.commands.addFirst(shelf("n"));
    expect(saved.doc().allShelvesOrder).toEqual(["n", "a"]);
    expect(await harness(undefined).commands.addFirst(shelf("n"))).toBeUndefined();
  });

  it("adds a smart shelf first and removes it from its own list", async () => {
    const h = harness({ shelves: [shelf("a")], smartShelves: [shelf("m")] });
    const row = await h.commands.addSmart({ title: "New" });
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual([row?.id, "m"]);
    await h.commands.remove("m");
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual([row?.id]);
    expect(h.doc().shelves).toHaveLength(1);
  });

  it("copies a smart shelf into the smart list", async () => {
    const h = harness({ shelves: [], smartShelves: [shelf("m", { title: "Mix" })] });
    const copy = await h.commands.duplicate("m", "(copy)");
    expect(copy?.title).toBe("Mix (copy)");
    expect(h.doc().smartShelves).toHaveLength(2);
  });

  it("reorders only with ids that name every shelf of the list", async () => {
    const h = harness({
      shelves: [shelf("a"), shelf("b")],
      smartShelves: [shelf("m"), shelf("n")],
    });
    expect(await h.commands.reorder(["b"])).toBe(false);
    expect(await h.commands.reorder(["b", "a"])).toBe(true);
    expect((h.doc().shelves as Doc[]).map((s) => s.id)).toEqual(["b", "a"]);
    expect(await h.commands.reorderSmart(["n", "zz"])).toBe(false);
    expect(await h.commands.reorderSmart(["n", "m"])).toBe(true);
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual(["n", "m"]);
    expect(h.events.map((e) => e.shelf)).toEqual(["b", "n"]);
  });

  it("swaps a smart shelf with its neighbour and stops at the ends", async () => {
    const h = harness({ smartShelves: [shelf("m"), shelf("n")] });
    expect(await h.commands.moveSmart("m", -1)).toBe(false);
    expect(await h.commands.moveSmart("n", 1)).toBe(false);
    expect(await h.commands.moveSmart("m", 1)).toBe(true);
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual(["n", "m"]);
  });

  it("moves a smart shelf in its own list, and a shelf nobody can pass stays", async () => {
    const h = harness({ shelves: [shelf("a")], smartShelves: [shelf("m"), shelf("n")] });
    expect(h.commands.canMove("m", 1)).toBe(true);
    await h.commands.move("m", 1);
    expect((h.doc().smartShelves as Doc[]).map((s) => s.id)).toEqual(["n", "m"]);
    expect(await h.commands.move("a", 1)).toBe(false);
    expect(h.commands.canMove("a", -1)).toBe(false);
  });

  it("counts a hidden or disabled shelf as not shown when moving", async () => {
    const h = harness({
      shelves: [
        shelf("a"),
        shelf("b", { hidden: true }),
        shelf("c", { enabled: false }),
        shelf("d"),
      ],
    });
    await h.commands.move("a", 1);
    expect((h.doc().shelves as Doc[]).map((s) => s.id)).toEqual(["b", "c", "d", "a"]);
  });

  it("reads a saved order that is not a list as none, and drops ids that name no shelf", () => {
    const doc = { shelves: [shelf("a")], smartShelves: [shelf("m")] };
    expect(unifiedShelfIds({ ...doc, allShelvesOrder: "m" })).toEqual(["a", "m"]);
    expect(unifiedShelfIds({ ...doc, allShelvesOrder: ["gone", "m"] })).toEqual(["m", "a"]);
    expect(unifiedShelfIds({})).toEqual([]);
  });

  it("finds no move for an id that is not in the list", () => {
    expect(moveAmongShown(["a", "b"], "zz", 1, () => true)).toBeUndefined();
    expect(moveAmongShown(["a", "b"], "b", 1, () => true)).toBeUndefined();
  });

  it("allows a game below the manual cap and not yet in the order", () => {
    const h = harness({
      shelves: [
        shelf("a"),
        shelf("b", { limit: 2, manualOrder: [1, 2] }),
        shelf("c", { limit: "many", manualOrder: [1] }),
        shelf("d", { manualOrder: [9] }),
      ],
    });
    expect(h.commands.canAppend("a", 5)).toBe(true);
    expect(h.commands.canAppend("b", 5)).toBe(false);
    expect(h.commands.canAppend("c", 5)).toBe(true);
    expect(h.commands.canAppend("d", 9)).toBe(false);
  });

  it("starts a manual order from nothing, on an alphabetical base", async () => {
    const h = harness({ shelves: [shelf("a")] });
    await h.commands.addGame("a", 3);
    expect((h.doc().shelves as Doc[])[0]).toMatchObject({
      sort: "manual",
      manualBaseSort: "alphabetical",
      manualOrder: [3],
    });
    await h.commands.removeGame("a", 4);
    expect((h.doc().shelves as Doc[])[0].manualOrder).toEqual([3]);
  });

  it("removes a game from a shelf that has no manual order", async () => {
    const h = harness({ shelves: [shelf("a")] });
    expect(await h.commands.removeGame("a", 4)).toBe(true);
    expect((h.doc().shelves as Doc[])[0].manualOrder).toEqual([]);
  });

  it("flips a switch and the hidden flag, each with its event", async () => {
    const h = harness({ shelves: [shelf("a")] });
    await h.commands.toggle("a", "highlight");
    await h.commands.toggleHidden("a");
    expect((h.doc().shelves as Doc[])[0]).toMatchObject({ highlight: true, hidden: true });
    expect(h.events).toHaveLength(2);
  });

  it("tells no one of a save the store did not show, and lets a failing listener stop alone", async () => {
    const quiet = harness({ shelves: [shelf("a")] }, false);
    await quiet.commands.toggleHidden("a");
    expect(quiet.events).toEqual([]);
    const h = harness({ shelves: [shelf("a")] });
    const heard: string[] = [];
    h.commands.subscribe(() => {
      throw new Error("listener failed");
    });
    h.commands.subscribe((e) => heard.push(e.change));
    await h.commands.toggleHidden("a");
    expect(heard).toEqual(["changed"]);
  });

  it("folds into a shelf without waiting on a snapshot that fails", async () => {
    let doc = { shelves: [shelf("a"), shelf("b")] } as SettingsDocument;
    const commands = shelfCommands({
      store: {
        current: () => doc,
        async save(next) {
          doc = next;
          return true;
        },
      },
      environment: {},
      snapshot: () => Promise.reject(new Error("no room")),
    });
    expect(await commands.compose("b", "a")).toBe(true);
    expect(doc.shelves).toHaveLength(1);
  });
});
