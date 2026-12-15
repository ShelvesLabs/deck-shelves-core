import type { Data } from "@shelveslabs/data";
import { describe, expect, it, vi } from "vitest";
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

  it("observes nothing before what the account holds is read, then only what changed", async () => {
    const apps = Array.from({ length: 1_900 }, (_, i) => ({
      appId: 10 + i,
      name: `G${i}`,
      playtimeMinutes: i % 7,
    }));
    const l = await reading(apps);
    l.records.read();
    await l.collector.flush();
    const held = () =>
      Promise.all(
        [...PLAYTIME, GAMES].map((part) => l.data.listDocuments(part, { account: ACCOUNT })),
      );
    const stored = async () => JSON.stringify(await held()) + JSON.stringify(await documents(l));
    const before = await stored();
    const next = libraryRecords({
      data: l.data,
      collector: l.collector,
      clock: l.clock,
      library: { loaded: true, apps: () => apps } as unknown as LibraryPort,
    });
    next.read();
    next.stopped();
    expect(l.collector.waiting()).toBe(0);
    await next.reload();
    next.read();
    await l.collector.flush();
    expect(await stored()).toBe(before);
  });

  it("observes nothing while the stored playtimes cannot be read", async () => {
    const l = await reading([{ appId: 10, name: "Ten", playtimeMinutes: 30 }]);
    const failing = {
      ...l.data,
      listDocuments: async () => ({ ok: false, code: "unavailable", params: {} }),
    } as unknown as Data;
    const library = { loaded: true, apps: () => l.apps } as unknown as LibraryPort;
    const records = libraryRecords({
      data: failing,
      collector: l.collector,
      clock: l.clock,
      library,
    });
    await records.reload();
    records.read();
    records.stopped();
    expect(l.collector.waiting()).toBe(0);
  });

  it("leaves the games' document alone when a named game is not in the library", async () => {
    const l = await reading([{ appId: 10, name: "Ten", playtimeMinutes: 30 }]);
    l.records.read();
    await l.collector.flush();
    const transaction = vi.spyOn(l.data, "transaction");
    l.records.named(99);
    await l.collector.flush();
    expect(transaction).not.toHaveBeenCalled();
  });
});

async function documents(l: { data: Data }) {
  const read = await l.data.readDocument(GAMES, { account: ACCOUNT });
  return read.ok ? read.value?.value : undefined;
}
