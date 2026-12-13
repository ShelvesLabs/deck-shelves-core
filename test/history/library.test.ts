import { describe, expect, it } from "vitest";
import {
  GAMES,
  LIBRARY,
  PLAYTIME,
  PLAYTIME_FIRST,
  PLAYTIME_LATER,
} from "../../src/history/datasets";
import { libraryRecords } from "../../src/history/library";
import type { LibraryApp, LibraryPort } from "../../src/ports";
import { ACCOUNT, memoryHistory, valuesOf } from "./support";

async function reading(apps: LibraryApp[]) {
  const h = await memoryHistory();
  const library = { loaded: true, apps: () => apps } as unknown as LibraryPort;
  const records = libraryRecords({ data: h.data, collector: h.collector, clock: h.clock, library });
  await records.reload();
  return { ...h, records, apps };
}

describe("the library's history", () => {
  it("keeps a game's playtime only when its total changed", async () => {
    const l = await reading([{ appId: 10, name: "Ten", playtimeMinutes: 30 }]);
    l.records.read();
    l.records.stopped();
    await l.collector.flush();
    expect(await valuesOf(l.data, PLAYTIME, "playtime")).toEqual({ 10: 30 });
    l.apps[0] = { appId: 10, name: "Ten", playtimeMinutes: 45 };
    l.records.stopped();
    await l.collector.flush();
    expect(await valuesOf(l.data, PLAYTIME, "playtime")).toEqual({ 10: 45 });
  });

  it("counts the library once a day, and names the games its records name", async () => {
    const l = await reading([
      {
        appId: 10,
        name: "Ten",
        installed: true,
        playtimeMinutes: 5,
        deckCompatibility: "verified",
      },
      { appId: 20, name: "Twenty", kind: "shortcut" },
    ]);
    l.records.read();
    await l.collector.flush();
    const read = await l.data.readDocument(LIBRARY, { account: ACCOUNT, id: "2026-12" });
    const metrics = read.ok ? read.value?.value.records.map((r) => [r.metric, r.value]) : [];
    expect(Object.fromEntries(metrics ?? [])).toMatchObject({
      total: 2,
      steam: 1,
      nonSteam: 1,
      installed: 1,
      played: 1,
      neverPlayed: 1,
      verified: 1,
      unknown: 1,
    });
    const games = await l.data.readDocument(GAMES, { account: ACCOUNT });
    expect(games.ok && Object.keys(games.value?.value.apps ?? {})).toEqual(["10"]);
  });

  it("keeps the playtime of a 2,000-game library at the first read, and nothing again", async () => {
    const apps = Array.from({ length: 2_000 }, (_, i) => ({
      appId: 10 + i,
      name: `Game ${i}`,
      playtimeMinutes: i,
    }));
    const l = await reading(apps);
    l.records.read();
    await l.collector.flush();
    expect(Object.keys(await valuesOf(l.data, PLAYTIME, "playtime"))).toHaveLength(2_000);
    expect(l.log).toEqual([]);
    const stored = () =>
      Promise.all(PLAYTIME.map((part) => l.data.listDocuments(part, { account: ACCOUNT })));
    const before = JSON.stringify(await stored());
    await l.records.reload();
    l.records.read();
    await l.collector.flush();
    expect(JSON.stringify(await stored())).toBe(before);
  });

  it("writes a stopped game's new total apart from the library's first totals", async () => {
    const apps = Array.from({ length: 2_000 }, (_, i) => ({
      appId: 10 + i,
      name: `G${i}`,
      playtimeMinutes: 5,
    }));
    const l = await reading(apps);
    l.records.read();
    await l.collector.flush();
    const first = () => l.data.readDocument(PLAYTIME_FIRST, { account: ACCOUNT, id: "2026-12" });
    const before = JSON.stringify(await first());
    l.apps[3] = { appId: 13, name: "G3", playtimeMinutes: 40 };
    l.records.stopped();
    await l.collector.flush();
    expect(JSON.stringify(await first())).toBe(before);
    const later = await l.data.readDocument(PLAYTIME_LATER, { account: ACCOUNT, id: "2026-12" });
    expect(later.ok && later.value?.value.records.map((r) => [r.entity, r.value])).toEqual([
      ["13", 40],
    ]);
    expect(await valuesOf(l.data, PLAYTIME, "playtime")).toMatchObject({ 13: 40, 14: 5 });
  });
});
