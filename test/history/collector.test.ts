import { describe, expect, it } from "vitest";
import { WAITING_MAX } from "../../src/history/collector";
import { USAGE } from "../../src/history/datasets";
import { ACCOUNT, memoryHistory, valuesOf } from "./support";

const feature = (entity: string) => ({
  metric: "feature",
  entity,
  kind: "count" as const,
  value: 1,
});

describe("the history's collector", () => {
  it("writes four seconds after the last record, and keeps no timer while nothing waits", async () => {
    const h = await memoryHistory();
    h.collector.record(USAGE, feature("search"));
    await h.env.advance(2_000);
    h.collector.record(USAGE, feature("search"));
    await h.env.advance(3_999);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({});
    await h.env.advance(1);
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 2 });
    expect(h.env.pending).toBe(0);
  });

  it.each([
    ["Pacific/Kiritimati", "2026-12-11"],
    ["Pacific/Pago_Pago", "2026-12-10"],
  ])("dates a record by the place's day, in %s", async (zone, day) => {
    const h = await memoryHistory({ zone });
    h.collector.record(USAGE, feature("search"));
    await h.collector.flush();
    const month = await h.data.readDocument(USAGE, { account: ACCOUNT, id: "2026-12" });
    const segment = month.ok ? month.value?.value : undefined;
    expect(segment?.records.map((r) => r.period)).toEqual([day]);
    expect(segment?.coverage.map((c) => c.range.from)).toEqual([day]);
  });

  it("holds the counts while the account is read, then keeps them under it", async () => {
    const h = await memoryHistory({ account: undefined });
    h.collector.record(USAGE, feature("search"));
    expect(h.collector.waiting()).toBe(1);
    h.account.set(ACCOUNT);
    await h.collector.flush();
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1 });
  });

  it("drops the counts held when the account settles unknown, and writes nothing", async () => {
    const h = await memoryHistory({ account: undefined });
    h.collector.record(USAGE, feature("search"));
    h.account.set("");
    await h.collector.flush();
    expect(h.collector.waiting()).toBe(0);
    expect(await h.data.measure()).toMatchObject({ ok: true, value: { datasets: {} } });
  });

  it("counts nothing while the history is paused or another copy holds it", async () => {
    const h = await memoryHistory({ counting: () => false });
    h.collector.record(USAGE, feature("search"));
    expect(h.collector.defer(async () => true)).toBe(false);
    await h.collector.flush();
    expect(h.collector.waiting()).toBe(0);
  });

  it("writes at once when a thousand records are queued, and drops none", async () => {
    const h = await memoryHistory({ account: undefined });
    for (let i = 0; i < WAITING_MAX + 5; i++) h.collector.record(USAGE, feature(`f${i}`));
    h.account.set(ACCOUNT);
    await h.collector.flush();
    expect(Object.keys(await valuesOf(h.data, USAGE, "feature"))).toHaveLength(WAITING_MAX + 5);
    expect(h.log).toEqual([]);
  });

  it("keeps the newest records within the cap while writes fail, and says so", async () => {
    const h = await memoryHistory({ failing: true });
    for (let i = 0; i < WAITING_MAX + 5; i++) h.collector.record(USAGE, feature(`f${i}`));
    await h.collector.flush();
    expect(h.collector.waiting()).toBe(WAITING_MAX);
    expect(h.log).toEqual([["history: records dropped while writes fail", { dropped: 5 }]]);
  });

  it("covers today in every dataset once, so a quiet day reads as known", async () => {
    const h = await memoryHistory();
    h.collector.touch();
    await h.collector.flush();
    const listed = await h.data.listDocuments(USAGE, { account: ACCOUNT });
    expect(listed).toMatchObject({ ok: true, value: ["2026-12"] });
  });
});
