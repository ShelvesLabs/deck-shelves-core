import { describe, expect, it } from "vitest";
import { type GameListParts, mergeGameLists } from "../../src/game-lists/merge";
import type { RankedEntry } from "../../src/settings/game-lists";

const A = "00000000000000aa";
const B = "00000000000000bb";
const pin = (appId: number, rank: number, updatedAt: number, deviceId: string): RankedEntry => ({
  id: `pin:${appId}`,
  appId,
  rank,
  updatedAt,
  deviceId,
});
const pinned = (parts: GameListParts) => (parts.pinnedGames ?? []).map((e) => e.appId);

function bothWays(a: GameListParts, b: GameListParts) {
  const ab = mergeGameLists(a, b);
  expect(mergeGameLists(b, a)).toEqual(ab);
  expect(mergeGameLists(ab, ab)).toEqual(ab);
  return ab;
}

describe("merging two devices' game lists", () => {
  it("keeps both games pinned at one stamp, in device id order", () => {
    const merged = bothWays(
      { pinnedGames: [pin(2, 1, 10, B)] },
      { pinnedGames: [pin(1, 1, 10, A)] },
    );
    expect(pinned(merged)).toEqual([1, 2]);
  });

  it("keeps one entry for a game both pinned: the later, else the greater id", () => {
    const later = bothWays(
      { pinnedGames: [pin(1, 5, 20, A)] },
      { pinnedGames: [pin(1, 1, 10, B)] },
    );
    expect(later.pinnedGames).toEqual([pin(1, 5, 20, A)]);
    const tie = bothWays({ pinnedGames: [pin(1, 5, 10, A)] }, { pinnedGames: [pin(1, 1, 10, B)] });
    expect(tie.pinnedGames).toEqual([pin(1, 1, 10, B)]);
  });

  it("removes a game when a tombstone is at least as recent as the winner", () => {
    const unpinned = { syncTombstones: { "pin:1": 20 } };
    expect(pinned(bothWays(unpinned, { pinnedGames: [pin(1, 1, 30, B)] }))).toEqual([1]);
    expect(pinned(bothWays(unpinned, { pinnedGames: [pin(1, 1, 10, B)] }))).toEqual([]);
    expect(pinned(bothWays(unpinned, { pinnedGames: [pin(1, 1, 20, B)] }))).toEqual([]);
  });

  it("takes the later tag set whole", () => {
    const tags = (list: string[], updatedAt: number, deviceId: string) => ({
      gameTags: [{ id: "tags:7", appId: 7, tags: list, updatedAt, deviceId }],
    });
    const merged = bothWays(tags(["Story", "Comfort"], 10, A), tags(["Co-op"], 20, B));
    expect(merged.gameTags.map((e) => e.tags)).toEqual([["Co-op"]]);
  });

  it("keeps the first 200 in rank order past the cap", () => {
    const many = (from: number, deviceId: string) =>
      Array.from({ length: 150 }, (_, i) => pin(from + i, i + 1, 5, deviceId));
    const merged = bothWays({ pinnedGames: many(1, A) }, { pinnedGames: many(1001, B) });
    expect(merged.pinnedGames).toHaveLength(200);
    expect(merged.pinnedGames.slice(0, 2).map((e) => e.appId)).toEqual([1, 1001]);
  });

  it("keeps the union of two imported lists at stamp 1", () => {
    const merged = bothWays(
      { pinnedGames: [pin(3, 1, 1, B), pin(4, 2, 1, B)] },
      { pinnedGames: [pin(1, 1, 1, A), pin(2, 2, 1, A)] },
    );
    expect(pinned(merged)).toEqual([1, 3, 2, 4]);
  });
});
