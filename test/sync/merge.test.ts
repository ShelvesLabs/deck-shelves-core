import { describe, expect, it } from "vitest";
import { mergeSettings } from "../../src/sync/merge";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

const inputs = fixture<{
  cases: {
    id: string;
    local: Doc;
    remote: Doc;
    opts?: { scalars?: "auto" | "keepLocal" };
    now?: number;
  }[];
}>("inputs/sync-merge.json");
const results = fixture<{ id: string; merged: Doc }[]>("results/settings/sync-merge.json");
const NOW = Date.parse("2026-10-15T15:00:00Z");
// The lists this line keeps in the document and the release did not.
const OWN_LISTS = ["pinnedGames", "gameQueue", "gameTags", "alerts"];

describe("the sync merge of the 3.4.2 reference", () => {
  it.each(inputs.cases)("merges $id as the release does", (c) => {
    const merged = mergeSettings(c.local, c.remote, { scalars: c.opts?.scalars, now: NOW }) as Doc;
    const expected = results.find((r) => r.id === c.id)?.merged ?? {};
    const withoutLists = Object.fromEntries(
      Object.entries(merged).filter(([k]) => !OWN_LISTS.includes(k)),
    );
    expect(JSON.parse(JSON.stringify(withoutLists))).toEqual(JSON.parse(JSON.stringify(expected)));
  });
});

const shelf = (id: string, updatedAt: number, title = id) => ({ id, title, updatedAt });

describe("the merge", () => {
  it("gives the same synced fields in either order and changes nothing the second time", () => {
    const a: Doc = {
      preferencesUpdatedAt: 5,
      globalLogoSize: 120,
      shelves: [shelf("x", 3), shelf("y", 2)],
      syncTombstones: { z: NOW - 1000 },
      activeProfileName: "A",
    };
    const b: Doc = {
      preferencesUpdatedAt: 7,
      globalLogoSize: 90,
      shelves: [shelf("y", 4, "Y"), shelf("z", NOW - 2000)],
      activeProfileName: "B",
    };
    const ab = mergeSettings(a, b, { now: NOW }) as Doc;
    const ba = mergeSettings(b, a, { now: NOW }) as Doc;
    const synced = (d: Doc) => ({ ...d, activeProfileName: undefined });
    expect(synced(ab)).toEqual(synced(ba));
    expect((ab.shelves as Doc[]).map((s: Doc) => s.title)).toEqual(["Y", "x"]);
    expect(ab.globalLogoSize).toBe(90);
    expect(ab.activeProfileName).toBe("A");
    expect(mergeSettings(ab, b, { now: NOW })).toEqual(ab);
  });

  it("drops a tombstone older than sixty days and keeps a newer one", () => {
    const day = 86_400_000;
    const a: Doc = {
      shelves: [shelf("old", NOW - 70 * day)],
      syncTombstones: { kept: NOW - 10 * day },
    };
    const b: Doc = {
      shelves: [shelf("kept", NOW - 20 * day)],
      syncTombstones: { old: NOW - 61 * day },
    };
    const merged = mergeSettings(a, b, { now: NOW }) as Doc;
    expect((merged.shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["old"]);
    expect(Object.keys(merged.syncTombstones as Doc)).toEqual(["kept"]);
  });

  it("keeps a shelf without a clock, or at clock 0, that no tombstone holds back", () => {
    const undated = { id: "undated", title: "Undated" };
    const a: Doc = { shelves: [undated, shelf("zero", 0), shelf("a", 3)] };
    const b: Doc = { shelves: [shelf("b", 4), { id: "both", title: "Both" }] };
    const both: Doc = { shelves: [...(a.shelves as Doc[]), { id: "both", title: "Both" }] };
    const ids = (d: Doc) => (d.shelves as Doc[]).map((s) => s.id).sort();
    const all = ["a", "b", "both", "undated", "zero"];
    expect(ids(mergeSettings(a, b, { now: NOW }) as Doc)).toEqual(all);
    expect(ids(mergeSettings(b, a, { now: NOW }) as Doc)).toEqual(all);
    expect(ids(mergeSettings(both, b, { now: NOW }) as Doc)).toEqual(all);
    expect(mergeSettings(a, {}, { now: NOW }).shelves).toEqual(a.shelves);
  });

  it("leaves out a shelf without a clock that a tombstone holds back, from either side", () => {
    const a: Doc = { shelves: [{ id: "gone", title: "Gone" }, shelf("zero", 0), shelf("a", 3)] };
    const b: Doc = { syncTombstones: { gone: NOW - 1000, zero: NOW - 1000 } };
    const ids = (d: Doc) => (d.shelves as Doc[]).map((s) => s.id);
    expect(ids(mergeSettings(a, b, { now: NOW }) as Doc)).toEqual(["a"]);
    expect(ids(mergeSettings(b, a, { now: NOW }) as Doc)).toEqual(["a"]);
  });

  it("merges the game lists entry by entry", () => {
    const a: Doc = {
      pinnedGames: [{ id: "pin:1", appId: 1, rank: 1, updatedAt: 5, deviceId: "a" }],
    };
    const b: Doc = {
      pinnedGames: [{ id: "pin:2", appId: 2, rank: 1, updatedAt: 6, deviceId: "b" }],
    };
    expect(
      ((mergeSettings(a, b, { now: NOW }) as Doc).pinnedGames as Doc[])
        .map((e: Doc) => e.appId)
        .sort(),
    ).toEqual([1, 2]);
  });
});
