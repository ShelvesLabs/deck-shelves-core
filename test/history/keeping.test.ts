import type { Dataset } from "@shelveslabs/data";
import { describe, expect, it, vi } from "vitest";
import { EXTERNAL, PLAYTIME_FIRST, REWIND, SHELVES, USAGE } from "../../src/history/datasets";
import { historyKeeping } from "../../src/history/keeping";
import { idsOf } from "../../src/history/reads";
import { ACCOUNT, memoryHistory, valuesOf } from "./support";

const month = (day: string) => ({ events: [], days: [{ day, count: 1, slots: 20 }] });

async function kept() {
  const h = await memoryHistory();
  h.collector.record(USAGE, { metric: "feature", entity: "search", kind: "count", value: 1 });
  await h.collector.flush();
  await h.data.transaction((t) => {
    t.write(SHELVES, month("2025-06-01"), { account: ACCOUNT, id: "2025-06" });
    t.write(SHELVES, month("2026-12-01"), { account: ACCOUNT, id: "2026-12" });
    t.write(REWIND, { year: 2025, revision: 1 }, { account: ACCOUNT, id: "2025" });
  });
  return { ...h, keeping: historyKeeping({ data: h.data, clock: h.clock }) };
}

const ids = (h: Awaited<ReturnType<typeof kept>>, dataset: Dataset) =>
  idsOf(h.data, dataset, ACCOUNT);

// A start's playtime read of every game, then the Storage port's compaction.
async function started(h: Awaited<ReturnType<typeof kept>>, games: readonly string[]) {
  for (const entity of games)
    h.collector.record(PLAYTIME_FIRST, { metric: "playtime", entity, kind: "last", value: 60 });
  await h.collector.flush();
  return h.keeping.compact(ACCOUNT);
}

describe("the history's keeping", () => {
  it("lists the years it holds, newest first", async () => {
    const h = await kept();
    expect(await h.keeping.years(ACCOUNT)).toEqual([2026, 2025]);
  });

  it("removes one year and leaves the others and the archive", async () => {
    const h = await kept();
    expect(await h.keeping.removeYear(ACCOUNT, 2025)).toBe(true);
    expect(await ids(h, SHELVES)).toEqual(["2026-12"]);
    expect(await ids(h, REWIND)).toEqual(["2025"]);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1 });
  });

  it("removes all of the history but the archive, and the archive apart", async () => {
    const h = await kept();
    expect(await h.keeping.removeAll(ACCOUNT)).toBe(true);
    expect(await ids(h, SHELVES)).toEqual([]);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({});
    expect(await ids(h, REWIND)).toEqual(["2025"]);
    expect(await h.keeping.removeArchive(ACCOUNT)).toBe(true);
    expect(await ids(h, REWIND)).toEqual([]);
  });

  it("keeps a provider's summary in place of its earlier one, and forgets the provider", async () => {
    const h = await kept();
    const summary = (revision: string) => ({
      metric: "notes",
      period: "2026-12",
      coverage: "known",
      value: 1,
      revision,
      schemaVersion: 1,
      readAt: 1,
    });
    await h.keeping.keepSummaries(ACCOUNT, "example", [summary("a")]);
    await h.keeping.keepSummaries(ACCOUNT, "example", [summary("b")]);
    const read = await h.data.readDocument(EXTERNAL, { account: ACCOUNT, id: "example" });
    expect(read.ok && read.value?.value.summaries.map((s) => s.revision)).toEqual(["b"]);
    expect(await h.keeping.forgetProvider([ACCOUNT], "example")).toBe(true);
    const gone = await h.data.readDocument(EXTERNAL, { account: ACCOUNT, id: "example" });
    expect(gone.ok && gone.value).toBeUndefined();
  });

  it("leaves the recap's archive out of the Storage port's cap", async () => {
    const h = await kept();
    const big = { year: 2024, revision: 1, padding: "x".repeat(600 * 1024) };
    await h.data.transaction((t) => t.write(REWIND, big, { account: ACCOUNT, id: "2024" }));
    expect(await h.keeping.compact(ACCOUNT)).toBe(true);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1 });
    expect(await ids(h, REWIND)).toEqual(["2024", "2025"]);
  });

  it("takes only the oldest month out to fit the Storage port's cap", async () => {
    const h = await kept();
    for (const day of ["2026-10-20", "2026-11-05"]) {
      const at = Date.parse(`${day}T12:00:00Z`);
      const played = { metric: "playtime", kind: "last", value: 60, at } as const;
      h.collector.record(USAGE, { metric: "feature", entity: day, kind: "count", value: 1, at });
      for (let n = 0; n < 2000; n++)
        h.collector.record(PLAYTIME_FIRST, { ...played, entity: `game-${n}` });
    }
    await h.collector.flush();
    const months = async () => {
      const read = (id: string) => h.data.readDocument(PLAYTIME_FIRST, { account: ACCOUNT, id });
      const found = await Promise.all(["2026-10", "2026-11"].map(read));
      return found.map((month) => (month.ok ? month.value?.value.records.length : undefined));
    };
    expect(await months()).toEqual([2000, 2000]);
    expect(await h.keeping.compact(ACCOUNT)).toBe(true);
    expect(await months()).toEqual([0, 2000]);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1 });
  });

  it("keeps the current month over the Storage port's cap, start after start", async () => {
    const h = await kept();
    const warn = vi.fn();
    const log = { debug() {}, info() {}, warn, error() {} };
    h.keeping = historyKeeping({ data: h.data, clock: h.clock, log });
    const games = Array.from({ length: 4000 }, (_, n) => `game-${n}`);
    expect(await started(h, games)).toBe(true);
    expect(await started(h, games)).toBe(true);
    expect(warn).toHaveBeenCalledWith("history: the current month alone is over the storage cap", {
      bytes: expect.any(Number),
    });
    const month = await h.data.readDocument(PLAYTIME_FIRST, { account: ACCOUNT, id: "2026-12" });
    expect(month.ok && month.value?.value.tombstones).toEqual([]);
    expect(Object.keys(await valuesOf(h.data, PLAYTIME_FIRST, "playtime"))).toHaveLength(4000);
  });
});
