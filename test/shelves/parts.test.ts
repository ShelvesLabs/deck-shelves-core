// A large shelf is read by the resolver a part at a time and comes out as the whole reading
// gives it.
import type { GradualOptions, Request, Result, Snapshot } from "@santojon/resolver";
import { describe, expect, it, vi } from "vitest";
import type { LibraryApp } from "../../src/ports";
import { games, shelf, shownWorld } from "../support/shown";

interface Reading {
  request: Request;
  snapshot: Snapshot;
  parts: number;
  aborted: boolean;
}

const read = vi.hoisted(() => [] as Reading[]);
// Called once after a reading's first part, while the reading still has more to do.
const afterFirst = vi.hoisted(() => ({ call: undefined as (() => void) | undefined }));

vi.mock("@santojon/resolver", async (original) => {
  const engine = await original<typeof import("@santojon/resolver")>();
  function partOf(parts: Generator<void, Result, void>, record: Reading) {
    try {
      return parts.next();
    } catch (error) {
      record.aborted = true;
      throw error;
    }
  }
  // Counts the parts each reading takes on its way to the core.
  function* counted(
    request: Request,
    snapshot: Snapshot,
    options?: GradualOptions,
  ): Generator<void, Result, void> {
    const record = { request, snapshot, parts: 0, aborted: false };
    read.push(record);
    const parts = engine.resolveGradually(request, snapshot, options);
    for (let next = partOf(parts, record); ; next = partOf(parts, record)) {
      if (next.done) return next.value;
      record.parts += 1;
      afterFirst.call?.();
      afterFirst.call = undefined;
      yield;
    }
  }
  return { ...engine, resolveGradually: counted };
});

const { resolve } =
  await vi.importActual<typeof import("@santojon/resolver")>("@santojon/resolver");

const played = (count: number): LibraryApp[] =>
  games(count).map((app) => ({ ...app, playtimeMinutes: (app.appId * 37) % 1_000 }));

const mostPlayed = (over: number) =>
  shelf("most", {
    type: "filter",
    filter: {
      sort: "playtime",
      condition: { field: "game.playtime", operator: "greaterThan", value: over },
    },
  });

describe("a large shelf", () => {
  it("gives the same shelf as a whole read, with the screen free between its parts", async () => {
    const t = shownWorld({ shelves: [mostPlayed(100)] }, { apps: played(3_000) });
    read.length = 0;
    t.show("most");
    await t.env.advance(0);
    const last = read.at(-1);
    expect(last?.parts).toBeGreaterThan(2);
    const held = t.core.live.current("most");
    expect(held?.ids).toEqual(resolve(last?.request as Request, last?.snapshot as Snapshot).ids);
    expect(held?.ids.length).toBe(10);
  });

  it("gives a small library's shelf in one part", async () => {
    const t = shownWorld(
      { shelves: [shelf("few", { type: "filter", filter: { sort: "playtime" } })] },
      { apps: played(40) },
    );
    read.length = 0;
    t.show("few");
    await t.env.advance(0);
    expect(read.at(-1)?.parts).toBe(0);
    expect(t.core.live.current("few")?.ids).toHaveLength(10);
  });

  it("drops a reading a newer one aborted between its parts and shows the newer one", async () => {
    const t = shownWorld({ shelves: [mostPlayed(100)] }, { apps: played(3_000) });
    read.length = 0;
    afterFirst.call = () => t.change({ shelves: [mostPlayed(900)] });
    t.show("most");
    await t.settle();
    const last = read.at(-1);
    expect(read[0]?.aborted).toBe(true);
    expect(last?.aborted).toBe(false);
    const held = t.core.live.current("most");
    expect(held?.ids).toEqual(resolve(last?.request as Request, last?.snapshot as Snapshot).ids);
  });

  it("ends a reading the teardown aborted between its parts with nothing shown", async () => {
    const t = shownWorld({ shelves: [mostPlayed(100)] }, { apps: played(3_000) });
    read.length = 0;
    afterFirst.call = () => void t.core.teardown();
    t.show("most");
    await t.settle();
    expect(read.map((r) => r.aborted)).toEqual([true]);
    expect(t.core.live.current("most")).toBeUndefined();
  });
});
