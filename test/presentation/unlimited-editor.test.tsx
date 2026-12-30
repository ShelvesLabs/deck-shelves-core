// @vitest-environment jsdom
// "Infinite shelf" in the editor of a shelf and of a smart shelf: where it shows, what it turns
// off, what a save writes, and the preview of an unlimited draft.
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { type Edited, editShelf, text } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";

const APPS = games(800);
const ids = (count: number) => APPS.slice(0, count).map((app) => app.appId);
const library = () =>
  fakeLibrary(APPS, { collections: [{ id: "all", name: "All", appIds: ids(800) }] });

const wall = { id: "w", title: "W", enabled: false, limit: 12, sort: "alphabetical" };
const shelf = { ...wall, source: { type: "collection", collectionId: "all" } };
const smart = { ...wall, sort: undefined, mode: "acme.recipe" };
const OFFERED = { unlimitedShelves: true };

function open(entry: Doc, more: Partial<Edited> = {}) {
  const asked: number[] = [];
  const before: Edited["before"] = (p) => {
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        const resolve = (limit: number) => {
          asked.push(limit);
          return ids(300);
        };
        api.registerSmartShelfSource({ id: "acme.recipe", resolve });
      },
    });
  };
  const o = { library: library(), smart: "mode" in entry, before, ...more };
  return editShelf(entry, o).then((p) => {
    const labels = () =>
      Array.from(p.dialog().querySelectorAll(".sh-row__label")).map((el) => el.textContent);
    const rowOf = (label: string) =>
      Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label"))
        .find((el) => el.textContent === label)
        ?.closest<HTMLElement>(".sh-row");
    const flip = async () => {
      const row = rowOf(text("unlimited"));
      const switched = row?.closest('[role="switch"]') ?? row?.querySelector('[role="switch"]');
      if (!switched) throw new Error("no switch for the flag");
      await p.click(switched as HTMLElement);
    };
    const save = async () => {
      await p.click(p.button(text("save"), p.dialog()));
      const doc = p.screen().facade.document.current() as Doc;
      const list = ("mode" in entry ? doc.smartShelves : doc.shelves) as Doc[];
      return JSON.parse(JSON.stringify(list[0])) as Doc;
    };
    return { ...p, asked, labels, rowOf, flip, save };
  });
}

describe.each([
  ["a shelf", shelf],
  ["a smart shelf", smart],
])("the editor of %s", (_, entry) => {
  it("offers the switch after the limit only where the edition does", async () => {
    const without = await open({ ...entry, unlimited: true });
    expect(without.labels()).not.toContain(text("unlimited"));
    expect(await without.save()).toMatchObject({ limit: 12, unlimited: true });
    await without.close();
    const p = await open(entry, { screens: OFFERED });
    const labels = p.labels();
    expect(labels.indexOf(text("unlimited"))).toBe(labels.indexOf(text("limit")) + 1);
    await p.close();
  });

  it("turns the limit row off with its value, and saves the flag only while on", async () => {
    const p = await open(entry, { screens: OFFERED });
    const limit = () => p.rowOf(text("limit"));
    const off = () =>
      limit()?.matches('[aria-disabled="true"], [aria-disabled="true"] *') ||
      limit()?.querySelector('[aria-disabled="true"]') !== null;
    expect(off()).toBe(false);
    await p.flip();
    expect(off()).toBe(true);
    expect(limit()?.textContent).toContain("12");
    expect(await p.save()).toMatchObject({ limit: 12, unlimited: true });
    await p.close();
    const q = await open({ ...entry, unlimited: true }, { screens: OFFERED });
    await q.flip();
    const saved = await q.save();
    expect(saved.limit).toBe(12);
    expect(saved).not.toHaveProperty("unlimited");
    await q.close();
  });
});

describe("the preview of an unlimited draft", () => {
  it("shows every game read through the row's window, and the limit's once off", async () => {
    const p = await open(shelf, { screens: OFFERED });
    expect(p.places().filter((key) => /^\d+$/.test(key))).toHaveLength(12);
    await p.flip();
    await p.resolve();
    expect(p.count()).toBe(text("preview_count", { count: 800 }));
    expect(p.places().filter((key) => /^\d+$/.test(key))).toHaveLength(500);
    expect(p.cards().length).toBeLessThan(40);
    await p.close();
  });

  it("puts the placed games first under a manual sort", async () => {
    const manual = { ...shelf, sort: "manual", manualOrder: [300, 101], unlimited: true };
    const p = await open(manual, { screens: OFFERED });
    expect(p.places().slice(0, 3)).toEqual(["300", "101", "102"]);
    expect(p.places().filter((key) => /^\d+$/.test(key))).toHaveLength(500);
    await p.close();
  });

  it("asks a recipe for its own number once on, with a condition too", async () => {
    const p = await open({ ...smart, limit: 10 }, { screens: OFFERED });
    expect(p.places()).toHaveLength(10);
    expect(p.count()).toBe(text("preview_count", { count: 300 }));
    await p.flip();
    await p.resolve();
    expect(p.places()).toHaveLength(300);
    expect(p.count()).toBe(text("preview_count", { count: 300 }));
    expect(p.asked.at(-1)).toBe(500);
    await p.close();
    const condition = { match: "all", conditions: [{ filter: "installed" }] };
    const narrowed = await open({ ...smart, condition, unlimited: true });
    expect(narrowed.asked).toEqual([500]);
    expect(narrowed.places()).toHaveLength(300);
    await narrowed.close();
  });

  it("leaves the flag out of a saved smart filter, whose limit has no switch", async () => {
    const p = await open(smart, { screens: OFFERED });
    const { openEditor } = await import("../../src/presentation/editor/editor");
    const opening = { kind: "smart", mode: "edit", savedFilter: "f" } as const;
    await act(async () => openEditor(p.screen(), { ...smart, id: "f", title: "F" }, opening));
    expect(p.labels()).toContain(text("limit"));
    expect(p.labels()).not.toContain(text("unlimited"));
    await p.close();
  });
});
