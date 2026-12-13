import { describe, expect, it } from "vitest";
import { baseline, judge, type Kept } from "../../src/alerts/changes";

const HOUR = 3_600_000;
const seen = (set: number[], undecided: number[] = []) => ({ set, undecided: new Set(undecided) });

const kept = (more: Partial<Kept> = {}): Kept => ({
  baseline: [1, 2],
  undecided: [],
  exits: [],
  signature: "s",
  ...more,
});

describe("a check against the kept set", () => {
  it("starts from the set and tells nothing on a baseline check", () => {
    const out = baseline(seen([1, 2, 3]), "s", 10);
    expect(out.entries).toEqual([]);
    expect(out.kept).toMatchObject({ baseline: [1, 2, 3], signature: "s", last: { at: 10 } });
  });

  it("tells the games that entered and left", () => {
    const out = judge(kept(), seen([2, 3]), 10);
    expect(out.entries).toEqual([3]);
    expect(out.exits).toEqual([1]);
    expect(out.kept.baseline).toEqual([2, 3]);
  });

  it("keeps a game whose data is not known undecided, then lets it join untold", () => {
    const first = judge(kept(), seen([1, 2, 5], [5]), 10);
    expect(first.entries).toEqual([]);
    expect(first.kept.undecided).toEqual([5]);
    const second = judge(first.kept, seen([1, 2, 5]), 20);
    expect(second.entries).toEqual([]);
    expect(second.kept.baseline).toContain(5);
  });

  it("keeps a baseline game whose data went stale, without an exit", () => {
    const out = judge(kept(), seen([1], [2]), 10);
    expect(out.exits).toEqual([]);
    expect(out.kept.baseline).toEqual([1, 2]);
  });

  it("does not tell a game back within a day, and tells one back after it", () => {
    const now = 40 * HOUR;
    const exits = [
      [3, now - 3 * HOUR],
      [4, now - 30 * HOUR],
    ] as const;
    const out = judge(kept({ exits }), seen([1, 2, 3, 4]), now);
    expect(out.entries).toEqual([4]);
  });

  it("asks for a baseline check after more than 2,000 undecided games", () => {
    const many = Array.from({ length: 2_100 }, (_, i) => 100 + i);
    const out = judge(kept(), seen([1, 2, ...many], many), 10);
    expect(out.kept.rebase).toBe(true);
    expect(out.kept.undecided).toHaveLength(2_000);
  });
});
