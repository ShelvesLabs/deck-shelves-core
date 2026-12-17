import type { Data } from "@shelveslabs/data";
import { describe, expect, it } from "vitest";
import { GAMES, LAUNCHES, USAGE } from "../../src/history/datasets";
import { sampleYear, sampleYearOfUses } from "../../src/history/sample";
import { localClock } from "../../src/local-time";
import { queryParts } from "../../src/history/reads";
import { ACCOUNT, memoryHistory } from "./support";

const APPS = [
  { appId: 620, name: "Portal 2", kind: "game" },
  { appId: 400, name: "Portal", kind: "game" },
  { appId: 401, name: "Portal Soundtrack", kind: "dlc" },
];

async function cards(data: Data, from: string, to: string) {
  const read = await queryParts(data, [LAUNCHES], {
    account: ACCOUNT,
    range: { from, to },
    metrics: ["source:card"],
  });
  if (!read.ok) throw new Error(read.code);
  return read.value.filter((r) => r.entity !== undefined).reduce((n, r) => n + Number(r.value), 0);
}

const appsHeld = async (data: Data) => {
  const games = await data.readDocument(GAMES, { account: ACCOUNT });
  return Object.keys((games.ok && games.value?.value.apps) || {}).sort();
};

describe("the invented year", () => {
  it("writes a launch a day from 1 January through yesterday, once, beside what is held", async () => {
    const h = await memoryHistory();
    await h.data.transaction((t) =>
      t.write(
        GAMES,
        { apps: { "10": { name: "Held", steam: true, day: "2026-12-10" } } },
        { account: ACCOUNT },
      ),
    );
    const target = {
      data: h.data,
      account: ACCOUNT,
      clock: h.clock,
      apps: APPS,
      shelves: ["couch"],
    };
    await sampleYear()(target);
    expect(await cards(h.data, "2026-01-01", "2026-12-11")).toBe(343);
    expect(await appsHeld(h.data)).toEqual(["10", "400", "620"]);
    await sampleYear()(target);
    expect(await cards(h.data, "2026-01-01", "2026-12-11")).toBe(343);
  });

  it("invents the year before in January, whose edition the season shows", async () => {
    const h = await memoryHistory();
    const clock = localClock({
      now: () => Date.parse("2027-01-05T15:00:00Z"),
      offsetMinutes: () => 0,
    });
    await sampleYear()({ data: h.data, account: ACCOUNT, clock, apps: APPS, shelves: [] });
    expect(await cards(h.data, "2026-01-01", "2027-01-01")).toBe(365);
    expect(await cards(h.data, "2027-01-01", "2027-01-05")).toBe(4);
  });

  it("writes nothing without a game", async () => {
    const h = await memoryHistory();
    await sampleYear()({ data: h.data, account: ACCOUNT, clock: h.clock, apps: [], shelves: [] });
    expect(await cards(h.data, "2026-01-01", "2027-01-01")).toBe(0);
  });

  it("invents a year of uses alone, naming no game, once", async () => {
    const h = await memoryHistory();
    const target = {
      data: h.data,
      account: ACCOUNT,
      clock: h.clock,
      apps: APPS,
      shelves: ["couch"],
    };
    const uses = async () => {
      const read = await queryParts(h.data, [USAGE], {
        account: ACCOUNT,
        range: { from: "2026-01-01", to: "2026-12-11" },
        metrics: ["shelf"],
      });
      return read.ok ? read.value.reduce((n, r) => n + Number(r.value), 0) : -1;
    };
    await sampleYearOfUses()(target);
    expect(await uses()).toBe(686);
    expect(await cards(h.data, "2026-01-01", "2027-01-01")).toBe(0);
    expect(await appsHeld(h.data)).toEqual([]);
    await sampleYearOfUses()(target);
    expect(await uses()).toBe(686);
  });
});
