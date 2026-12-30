import { describe, expect, it } from "vitest";
import type { LibraryApp } from "../../src/ports";
import {
  COPY_LIMIT,
  copyPlan,
  copyState,
  type Found,
  freeName,
  nameTaken,
  type RowPick,
  takenOut,
  updateFor,
  updatePlan,
} from "../../src/steam-collections/copy";

const range = (count: number, from = 1) => Array.from({ length: count }, (_, i) => from + i);

const library = (ids: readonly number[], shortcuts: readonly number[] = []) =>
  new Map<number, LibraryApp>(
    [...ids, ...shortcuts].map((appId) => [
      appId,
      { appId, name: `Game ${appId}`, kind: shortcuts.includes(appId) ? "shortcut" : "game" },
    ]),
  );

const found = (ids: readonly number[], more: Partial<Found> = {}): Found => ({
  ids,
  mayMiss: false,
  ...more,
});

const row = (limit: number, more: Partial<RowPick> = {}): RowPick => ({
  limit,
  manual: false,
  manualOrder: [],
  ...more,
});

describe("a copy of a shelf", () => {
  it("sends every game the shelf finds, whatever its row shows", () => {
    const plan = copyPlan(found(range(60), { total: 60 }), row(12), "all", library(range(60)));
    expect(plan.send).toEqual(range(60));
    expect(plan).toMatchObject({ outside: 0, pastLimit: 0, more: false, notShown: 0, nonSteam: 0 });
  });

  it("sends the row's games alone when asked, and counts the others", () => {
    const plan = copyPlan(found(range(60), { total: 60 }), row(12), "shown", library(range(60)));
    expect(plan.send).toEqual(range(12));
    expect(plan).toMatchObject({ notShown: 48, pastLimit: 0, more: false });
  });

  it("stops at 500 and says how many matched past them", () => {
    const apps = library(range(800));
    const told = copyPlan(found(range(500), { total: 800 }), row(20), "all", apps);
    expect(told.send).toHaveLength(COPY_LIMIT);
    expect(told).toMatchObject({ pastLimit: 300, more: false });
    const untold = copyPlan(found(range(500)), row(20), "all", apps);
    expect(untold).toMatchObject({ pastLimit: 0, more: true });
    expect(copyPlan(found(range(499)), row(20), "all", apps).more).toBe(false);
  });

  it("adds the games placed by hand that the source lacks, under a manual sort only", () => {
    const apps = library([1, 2, 3, 9]);
    const placed = { manualOrder: [9, 2, -1] };
    const manual = copyPlan(found([1, 2, 3]), row(2, { ...placed, manual: true }), "all", apps);
    expect(manual.send).toEqual([1, 2, 3, 9]);
    expect(copyPlan(found([1, 2, 3]), row(2, placed), "all", apps).send).toEqual([1, 2, 3]);
    const shown = copyPlan(found([1, 2, 3]), row(2, { ...placed, manual: true }), "shown", apps);
    expect(shown.send).toEqual([2, 1, 9]);
    expect(shown.notShown).toBe(1);
  });

  it("leaves out what the library does not list and counts the non-Steam games it sends", () => {
    const apps = library([10, 11], [2_900_000_001, 2_900_000_002]);
    const ids = [10, 2_900_000_001, 555, 11, 2_900_000_002, 777, 0, 3.5];
    const plan = copyPlan(found(ids), row(20), "all", apps);
    expect(plan.send).toEqual([10, 2_900_000_001, 11, 2_900_000_002]);
    expect(plan).toMatchObject({ outside: 4, nonSteam: 2 });
  });

  it("sends each game once", () => {
    expect(copyPlan(found([4, 4, 5]), row(20), "all", library([4, 5])).send).toEqual([4, 5]);
  });
});

describe("an update of a collection", () => {
  it("puts in what the shelf found since and takes out what it no longer finds", () => {
    const plan = updatePlan([1, 2, 3, 4], [1, 2, 7], [1, 2, 7], true);
    expect(plan).toMatchObject({ add: [3, 4], back: [], stale: [7], foreign: [] });
    expect(copyState(plan)).toBe("behind");
    expect(takenOut(plan, false)).toEqual([7]);
  });

  it("is up to date when the collection holds the shelf's games", () => {
    const plan = updatePlan([1, 2], [2, 1], [1, 2], true);
    expect(copyState(plan)).toBe("current");
    expect([plan.add, plan.stale, plan.foreign]).toEqual([[], [], []]);
  });

  it("keeps the games added in Steam unless asked to take them out", () => {
    const plan = updatePlan([1, 2], [1, 2, 50, 51], [1, 2], true);
    expect(plan.foreign).toEqual([50, 51]);
    expect(copyState(plan)).toBe("changed");
    expect(takenOut(plan, false)).toEqual([]);
    expect(takenOut(plan, true)).toEqual([50, 51]);
  });

  it("does not count as added in Steam a game the shelf finds too", () => {
    const plan = updatePlan([1, 2, 50], [1, 2, 50], [1, 2], true);
    expect(copyState(plan)).toBe("current");
  });

  it("tells the games put in before that were taken out in Steam", () => {
    const plan = updatePlan([1, 2, 3], [1], [1, 2], true);
    expect(plan).toMatchObject({ add: [2, 3], back: [2] });
    expect(copyState(plan)).toBe("changed");
  });

  it("takes nothing out while the shelf's games may be missing", () => {
    const plan = updatePlan([1], [1, 2, 60], [1, 2], false);
    expect(plan).toMatchObject({ add: [], stale: [], foreign: [60], certain: false });
    expect(takenOut(plan, true)).toEqual([]);
  });

  it("takes out only with a loaded library and a shelf whose games are all there", () => {
    const held = { appIds: [1, 2], written: [1, 2], loaded: true };
    const copy = (ids: readonly number[]) => copyPlan(found(ids), row(12), "all", library([1, 2]));
    expect(updateFor(copy([1]), false, held)).toMatchObject({ stale: [2], certain: true });
    expect(updateFor(copy([1]), true, held).stale).toEqual([]);
    expect(updateFor(copy([1]), false, { ...held, loaded: false }).stale).toEqual([]);
    expect(updateFor(copy([]), false, held)).toMatchObject({ stale: [], certain: false });
  });
});

describe("a collection's name", () => {
  const names = ["Cozy", "RPG", "RPG 2"];

  it("is taken when another collection has it in any letter case", () => {
    expect(nameTaken("cozy", names)).toBe(true);
    expect(nameTaken(" COZY ", names)).toBe(true);
    expect(nameTaken("Cozy games", names)).toBe(false);
  });

  it("starts as the title, or as the first free one with a number", () => {
    expect(freeName("Racing", names)).toBe("Racing");
    expect(freeName("cozy", names)).toBe("cozy 2");
    expect(freeName("RPG", names)).toBe("RPG 3");
  });
});
