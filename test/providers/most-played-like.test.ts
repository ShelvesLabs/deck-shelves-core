import type { Cell, ItemId, Snapshot } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { mostPlayedLike } from "../../src/providers/most-played-like";
import { RECIPES } from "../../src/providers/recipes";
import { REFERENCE_CLOCK } from "../support/snapshot";

type Row = Record<string, string | number | readonly string[]>;

function snapshotOf(rows: Record<number, Row>): Snapshot {
  const cells = new Map<string, Map<ItemId, Cell>>();
  for (const [id, row] of Object.entries(rows))
    for (const [field, value] of Object.entries(row)) {
      const column = cells.get(field) ?? new Map<ItemId, Cell>();
      column.set(Number(id), { state: "known", value });
      cells.set(field, column);
    }
  return { items: Object.keys(rows).map(Number), fields: {}, cells };
}

const DAY = 86_400_000;
const lately = REFERENCE_CLOCK.now - 10 * DAY;
const played = (minutes: number, modes: readonly number[], when = lately): Row => ({
  "game.playtime": minutes,
  "game.lastPlayed": when,
  "game.storeCategoryIds": modes.map(String),
});
const unplayed = (name: string, modes: readonly number[], extra: Row = {}): Row => ({
  "game.name": name,
  "game.playtime": 0,
  "game.storeCategoryIds": modes.map(String),
  ...extra,
});

const like = (rows: Record<number, Row>, params = {}) => {
  const snapshot = snapshotOf(rows);
  return mostPlayedLike(snapshot, snapshot.items, REFERENCE_CLOCK, params);
};

describe("the games like the most played", () => {
  const top = {
    1: played(900, [2, 9, 22]),
    2: played(600, [2, 9]),
    3: played(300, [1, 36]),
  };

  it("share at least two of the play modes the most played hold, store features apart", () => {
    const found = like({
      ...top,
      10: unplayed("Coop", [2, 9, 22]),
      11: unplayed("Solo", [2, 22, 18]),
      12: unplayed("Versus", [1, 36]),
    });
    expect(found.map((g) => g.id)).toEqual([10]);
    expect(found[0]?.like).toBe(1);
  });

  it("come by the modes shared, then by compatibility, then by name", () => {
    const rows = {
      ...top,
      3: played(300, [2, 9, 1]),
      4: played(200, [1, 36]),
      10: unplayed("Bravo", [2, 9]),
      11: unplayed("Alpha", [2, 9]),
      12: unplayed("Zulu", [2, 9], { "game.deviceCompatibility": "verified" }),
    };
    expect(like(rows).map((g) => g.id)).toEqual([12, 11, 10]);
  });

  it("leave out the barely played past the limit, the tools and the most played", () => {
    const found = like({
      ...top,
      10: { ...unplayed("Long", [2, 9]), "game.playtime": 120 },
      11: unplayed("Tool", [2, 9], { "game.kind": "tool" }),
      12: { ...unplayed("Short", [2, 9]), "game.playtime": 119 },
    });
    expect(found.map((g) => g.id)).toEqual([12]);
  });

  it("are none with fewer than three games played within the lookback", () => {
    const rows = {
      ...top,
      3: played(300, [2, 9], REFERENCE_CLOCK.now - 200 * DAY),
      10: unplayed("Coop", [2, 9]),
    };
    expect(like(rows)).toEqual([]);
    expect(like(rows, { lookbackDays: 365 }).map((g) => g.id)).toEqual([10]);
  });

  it("follow the given counts", () => {
    const rows = { ...top, 10: unplayed("One", [2]) };
    expect(like(rows)).toEqual([]);
    expect(like(rows, { minShared: 1 }).map((g) => g.id)).toEqual([10]);
  });

  it("are the official recipe's answer", () => {
    const snapshot = snapshotOf({ ...top, 10: unplayed("Coop", [2, 9]) });
    const context = {
      snapshot,
      apps: snapshot.items,
      clock: REFERENCE_CLOCK,
      seed: 1,
      shelfId: "s",
      limit: 20,
      online: false,
      shown: new Map(),
    };
    expect(RECIPES.most_played_like?.pick(context, {})).toEqual([10]);
  });
});
