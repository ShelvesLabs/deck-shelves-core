// The recipes the place's data drives: the cloud games from the streamed shortcuts, the friends
// recipe only with the online features on and with the friends' games the library lacks last, and
// each recipe reading only the fields it declares.
import type { Cell, ItemId, Snapshot } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { RECIPES, type RecipeContext, recipeReads } from "../../src/providers/recipes";
import { REFERENCE_CLOCK, referenceSnapshot } from "../support/snapshot";

type Row = Record<string, string | number | boolean>;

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

const contextOf = (snapshot: Snapshot, online = true): RecipeContext => ({
  snapshot,
  apps: snapshot.items,
  clock: REFERENCE_CLOCK,
  seed: 1,
  shelfId: "s",
  limit: 20,
  online,
  shown: new Map(),
});

const pick = (id: string, snapshot: Snapshot, online = true) =>
  RECIPES[id]?.pick(contextOf(snapshot, online), {});

describe("the cloud games", () => {
  it("are the streamed shortcuts, the last played first", () => {
    const shortcut = { "game.nonSteam": true, "game.kind": "shortcut" };
    const snapshot = snapshotOf({
      10: { ...shortcut, "game.streamed": true, "game.lastPlayed": 1_000 },
      11: { ...shortcut, "game.streamed": true, "game.lastPlayed": 5_000 },
      12: { ...shortcut, "game.streamed": false, "game.lastPlayed": 9_000 },
      13: { "game.nonSteam": false, "game.streamed": true },
    });
    expect(pick("cloud_games", snapshot)).toEqual([11, 10]);
    expect(
      pick("cloud_games", snapshotOf({ 12: { ...shortcut, "game.streamed": false } })),
    ).toEqual([]);
  });
});

describe("the friends recipe", () => {
  it("gives the friends' games only while the online features are on", () => {
    const snapshot = snapshotOf({
      1: {
        "game.friendsPlayingNow": 2,
        "game.friendsPlayedRecently": false,
        "game.nonSteam": false,
      },
      2: {
        "game.friendsPlayingNow": 0,
        "game.friendsPlayedRecently": false,
        "game.nonSteam": false,
      },
    });
    expect(pick("friends_playing", snapshot, false)).toEqual([]);
    expect(pick("friends_playing", snapshot)).toEqual([1]);
  });

  it("ends with the games the library lacks, those played now before those played recently", () => {
    const snapshot = snapshotOf({
      1: {
        "game.friendsPlayingNow": 1,
        "game.friendsPlayedRecently": true,
        "game.nonSteam": false,
      },
    });
    const activity = {
      playingNow: { "1": 1, "70": 2, "30": 1, "50": 0 },
      playedRecently: [1, 60, 30, 40, 60],
    };
    const ask = (params: Record<string, number>) =>
      RECIPES.friends_playing?.pick({ ...contextOf(snapshot), friends: () => activity }, params);
    expect(ask({})).toEqual([1, 30, 70, 60, 40]);
    expect(ask({ includeRecentlyPlayed: 0 })).toEqual([1, 30, 70]);
    const off = { ...contextOf(snapshot, false), friends: () => activity };
    expect(RECIPES.friends_playing?.pick(off, {})).toEqual([]);
    expect(pick("friends_playing", snapshot)).toEqual([1]);
  });
});

describe("the fields a recipe reads", () => {
  it("are among those it declares, over the whole reference library", () => {
    const world = referenceSnapshot();
    const read = new Map<string, Set<string>>();
    for (const id of Object.keys(RECIPES)) {
      const asked = new Set<string>();
      const cells = new Map(world.cells);
      const counted = {
        get: (field: string) => {
          asked.add(field);
          return cells.get(field);
        },
      } as Snapshot["cells"];
      RECIPES[id]?.pick(contextOf({ ...world, cells: counted }), {});
      const declared = new Set(recipeReads(id));
      expect(
        [...asked].filter((field) => !declared.has(field)),
        id,
      ).toEqual([]);
      read.set(id, asked);
    }
    expect(read.get("almost_finished")).toContain("game.achievementPercent");
    expect(read.get("cloud_games")).toContain("game.streamed");
  });

  it("are none for a recipe the core does not hold", () => {
    expect(recipeReads("plugin.recipe")).toEqual([]);
    expect(recipeReads("friends_playing")).toEqual(
      expect.arrayContaining(["game.friendsPlayingNow", "game.friendsPlayedRecently"]),
    );
  });
});
