import { describe, expect, it } from "vitest";
import { GAMES, SHELVES, USAGE } from "../../src/history/datasets";
import { joinUnassigned, migrateEarlier, UNASSIGNED } from "../../src/history/earlier";
import { shelfRecords } from "../../src/history/shelves";
import { localClock } from "../../src/local-time";
import { ACCOUNT, memoryHistory, valuesOf } from "./support";

const COPIES = {
  usage: {
    v: 1 as const,
    days: {
      "2026-12-01": { shelfViews: { couch: 2 }, cardLaunches: { game: 3 }, featureUse: {} },
      "2026-11-30": { shelfViews: {}, cardLaunches: {}, featureUse: { search: 1 } },
    },
  },
  shelves: [{ date: "2026-12-01", shelves: 4, games: 60 }],
  launched: [620],
};

const input = (at: number) => ({
  copies: COPIES,
  origin: { device: "deck", epoch: 0 },
  at,
  day: "2026-12-10",
  apps: [{ appId: 620, name: "Portal 2" }],
});

describe("the earlier line's records", () => {
  it("move in unassigned, with counts equal, and a second run adds nothing", async () => {
    const h = await memoryHistory();
    expect(await migrateEarlier(h.data, input(1))).toBe(true);
    expect(await migrateEarlier(h.data, input(2))).toBe(true);
    const listed = await h.data.listDocuments(USAGE, { account: UNASSIGNED });
    expect(listed).toMatchObject({ value: ["2026-11", "2026-12"] });
    expect(await h.data.listDocuments(USAGE, { account: ACCOUNT })).toMatchObject({ value: [] });
    const month = await h.data.readDocument(SHELVES, { account: UNASSIGNED, id: "2026-12" });
    expect(month.ok && month.value?.value.days).toEqual([
      { day: "2026-12-01", utc: true, count: 4, slots: 60 },
    ]);
  });

  it("join the account only when asked, and leave nothing unassigned", async () => {
    const h = await memoryHistory();
    await migrateEarlier(h.data, input(1));
    expect(await joinUnassigned(h.data, ACCOUNT)).toBe(true);
    expect(await valuesOf(h.data, USAGE, "shelf")).toEqual({ couch: 2 });
    expect(await valuesOf(h.data, USAGE, "card")).toEqual({ game: 3 });
    const games = await h.data.readDocument(GAMES, { account: ACCOUNT });
    expect(games.ok && games.value?.value.apps["620"]?.name).toBe("Portal 2");
    expect(await h.data.listDocuments(SHELVES, { account: UNASSIGNED })).toMatchObject({
      value: [],
    });
  });

  it("keep a day the earlier line wrote by its UTC date, read in any zone", async () => {
    const h = await memoryHistory();
    await migrateEarlier(h.data, input(1));
    await joinUnassigned(h.data, ACCOUNT);
    for (const offset of [-600, 0, 540]) {
      const records = shelfRecords({
        data: h.data,
        collector: h.collector,
        clock: localClock({ now: h.clock.now, offsetMinutes: () => offset }),
        document: () => undefined,
        games: () => undefined,
      });
      expect(await records.days(ACCOUNT)).toEqual([{ date: "2026-12-01", shelves: 4, games: 60 }]);
    }
  });
});
