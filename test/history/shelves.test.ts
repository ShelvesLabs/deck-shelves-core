import { describe, expect, it } from "vitest";
import { eventsOf, kindsOf, shelfRecords } from "../../src/history/shelves";
import { ACCOUNT, memoryHistory } from "./support";

const shelf = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  title: id.toUpperCase(),
  ...more,
});

describe("the shelves' history", () => {
  it("names what a change of a shelf holds", () => {
    expect(kindsOf(shelf("a"), shelf("a", { title: "Couch" }))).toEqual(["renamed"]);
    expect(kindsOf(shelf("a"), shelf("a", { updatedAt: 5 }))).toEqual([]);
  });

  it("keeps each shelf's own events for the user, and one for a profile", () => {
    const before = { shelves: [shelf("a"), shelf("b")] };
    const after = { shelves: [shelf("a", { title: "Couch" }), shelf("c")] };
    expect(eventsOf(before, after, "user")).toEqual([
      { kind: "renamed", shelf: "a", title: "Couch" },
      { kind: "created", shelf: "c", title: "C" },
      { kind: "removed", shelf: "b", title: "B" },
    ]);
    expect(eventsOf(before, after, "profile")).toEqual([{ kind: "profile" }]);
    expect(eventsOf(before, before, "sync")).toEqual([]);
  });

  it("takes one snapshot a day and reads the days back for the statistics", async () => {
    const h = await memoryHistory();
    const doc = {
      shelves: [
        shelf("a", { limit: 10 }),
        shelf("b", { hidden: true }),
        shelf("c", { limit: "x" }),
      ],
    };
    const records = shelfRecords({
      data: h.data,
      collector: h.collector,
      clock: h.clock,
      document: () => doc,
      games: () => undefined,
    });
    records.snapshot();
    records.snapshot();
    await h.collector.flush();
    expect(await records.days(ACCOUNT)).toEqual([{ date: "2026-12-10", shelves: 3, games: 30 }]);
  });
});
