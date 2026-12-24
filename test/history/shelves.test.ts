import { describe, expect, it } from "vitest";
import { SHELVES } from "../../src/history/datasets";
import { eventsOf, kindsOf, shelfRecords } from "../../src/history/shelves";
import { memoryStorage } from "../support/fakes";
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

  it("keeps two changes in the order they were made when only the second fits at first", async () => {
    const storage = memoryStorage();
    let room = Number.POSITIVE_INFINITY;
    const write = async (key: string, value: unknown) => {
      if (JSON.stringify(value).length > room)
        throw Object.assign(new Error("full"), { code: "no-space" });
      await storage.write(key, value);
    };
    const h = await memoryHistory({ storage: { ...storage, write } });
    const records = shelfRecords({
      data: h.data,
      collector: h.collector,
      clock: h.clock,
      document: () => undefined,
      games: () => undefined,
    });
    const long = shelf("a", { title: "A shelf with a long name ".repeat(40) });
    records.committed({ shelves: [] }, { shelves: [long] }, "user");
    records.committed({ shelves: [long] }, { shelves: [long, shelf("b")] }, "user");
    room = 600;
    await h.collector.flush();
    room = Number.POSITIVE_INFINITY;
    await h.collector.flush();
    const month = await h.data.readDocument(SHELVES, { account: ACCOUNT, id: "2026-12" });
    const events = month.ok ? (month.value?.value.events ?? []) : [];
    expect(events.map((e) => e.shelf)).toEqual(["a", "b"]);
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
