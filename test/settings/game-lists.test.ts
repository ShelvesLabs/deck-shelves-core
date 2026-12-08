import { describe, expect, it } from "vitest";
import { compareRanked, type RankedEntry } from "../../src/settings/game-lists";
import { parseSettings } from "../../src/settings/model";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

const A = "00000000000000aa";
const B = "00000000000000bb";
const entry = (appId: unknown, fields: Doc = {}): Doc => ({
  id: `queue:${appId}`,
  appId,
  rank: 1,
  updatedAt: 1,
  deviceId: A,
  ...fields,
});

describe("game lists in the document", () => {
  it("holds only whole app ids above zero, each once", () => {
    const queue = parseSettings({ gameQueue: [0, -3, 2.5, "7", 8, 8, 9].map((id) => entry(id)) })
      .document.gameQueue as RankedEntry[];
    expect(queue.map((e) => e.appId)).toEqual([8, 9]);
  });

  it("orders equal ranks by device id, then by app id", () => {
    const entries = [
      entry(3, { deviceId: B }),
      entry(2),
      entry(1, { deviceId: B }),
      entry(4, { rank: 0 }),
    ];
    expect((entries as unknown as RankedEntry[]).sort(compareRanked).map((e) => e.appId)).toEqual([
      4, 2, 1, 3,
    ]);
  });

  it("cleans the tags a document holds", () => {
    const earlier = fixture<{ customTags: Record<string, string[]> }>(
      "results/earlier/device-records.json",
    );
    const gameTags = Object.entries(earlier.customTags).map(([appId, tags]) => ({
      id: `tags:${appId}`,
      appId: Number(appId),
      tags,
      updatedAt: 1,
      deviceId: A,
    }));
    const read = parseSettings({ gameTags }).document.gameTags ?? [];
    expect(read.map((e) => [e.appId, e.tags])).toEqual([
      [1001, ["Comfort"]],
      [1006, ["Story", "Comfort"]],
    ]);
  });

  it("leaves out an entry of the wrong shape and keeps the others", () => {
    const pinned = [
      { id: "pin:1", appId: 1, rank: 1, updatedAt: 1, deviceId: A },
      { id: "pin:2", appId: 2 },
      "pin:3",
    ];
    const read = parseSettings({ pinnedGames: pinned });
    expect((read.document.pinnedGames ?? []).map((e) => e.appId)).toEqual([1]);
    expect(read.issues).toEqual(["pinnedGames.1", "pinnedGames.2"]);
  });
});
