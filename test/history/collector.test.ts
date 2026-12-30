import { describe, expect, it, vi } from "vitest";
import { WAITING_MAX } from "../../src/history/collector";
import { SEGMENTED, USAGE } from "../../src/history/datasets";
import { memoryStorage } from "../support/fakes";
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

  it("hands every dataset's write over in the turn it closes, and keeps no timer", async () => {
    const h = await memoryHistory();
    const handed = vi.spyOn(h.data, "transaction");
    h.collector.record(USAGE, feature("search"));
    const closed = h.collector.close();
    expect(handed).toHaveBeenCalledTimes(SEGMENTED.length);
    expect(h.env.pending).toBe(0);
    await closed;
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1 });
  });

  it("closes after a write that runs, with what came during it, and takes nothing after", async () => {
    const h = await memoryHistory();
    h.collector.record(USAGE, feature("search"));
    void h.collector.flush();
    await Promise.resolve();
    h.collector.record(USAGE, feature("panel"));
    const closed = h.collector.close();
    h.collector.record(USAGE, feature("late"));
    await closed;
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1, panel: 1 });
    expect(h.collector.waiting()).toBe(0);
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
    expect(h.collector.defer(async () => ({ ok: true }))).toBe(false);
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
    expect(h.log).toContainEqual(["history: records dropped while writes fail", { dropped: 5 }]);
  });

  it("leaves what is stored as it was with no space left, says so once, and writes later", async () => {
    const storage = memoryStorage();
    let room = Number.POSITIVE_INFINITY;
    const write = async (key: string, value: unknown) => {
      const others = [...storage.entries].filter(([k]) => k !== key);
      if (JSON.stringify([...others, [key, value]]).length > room)
        throw Object.assign(new Error("full"), { code: "no-space" });
      await storage.write(key, value);
    };
    const h = await memoryHistory({ storage: { ...storage, write } });
    h.collector.record(USAGE, feature("search"));
    await h.collector.flush();
    const before = structuredClone(storage.entries);
    room = JSON.stringify([...before]).length + 200;
    h.collector.record(USAGE, feature("another"));
    await h.collector.flush();
    await h.collector.flush();
    expect(storage.entries).toEqual(before);
    expect(h.log).toEqual([
      ["history: a write failed; its records wait for the next", { code: "no-space" }],
    ]);
    room = Number.POSITIVE_INFINITY;
    await h.collector.flush();
    expect(await valuesOf(h.data, USAGE, "feature")).toEqual({ search: 1, another: 1 });
  });

  it("says once why only a document was not written, and again after one was", async () => {
    const h = await memoryHistory();
    let kept: { ok: boolean; code?: string } = { ok: false, code: "no-space" };
    let writes = 0;
    h.collector.defer(async () => {
      writes++;
      return kept;
    });
    await h.collector.flush();
    await h.collector.flush();
    const line = ["history: a document was not written; it waits for the next write"];
    expect(h.log).toEqual([[...line, { code: "no-space" }]]);
    kept = { ok: true };
    await h.collector.flush();
    await h.collector.flush();
    expect(writes).toBe(3);
    h.collector.defer(async () => {
      throw new Error("gone");
    });
    await h.collector.flush();
    expect(h.log.at(-1)).toEqual([...line, { code: "failed" }]);
  });

  it("writes a document's changes in the order they were made after the first failed", async () => {
    const h = await memoryHistory();
    const written: string[] = [];
    let fits = false;
    const change =
      (name: string, goes = () => true) =>
      async () => {
        if (goes()) written.push(name);
        return { ok: goes() };
      };
    h.collector.defer(
      change("first", () => fits),
      "2026-12",
    );
    h.collector.defer(change("second"), "2026-12");
    h.collector.defer(change("another month"), "2027-01");
    await h.collector.flush();
    expect(written).toEqual(["another month"]);
    expect(h.collector.waiting()).toBe(2);
    expect(h.log).toEqual([
      ["history: a document was not written; it waits for the next write", { code: "failed" }],
    ]);
    fits = true;
    h.collector.defer(change("third"), "2026-12");
    await h.collector.flush();
    expect(written).toEqual(["another month", "first", "second", "third"]);
    expect(h.collector.waiting()).toBe(0);
  });

  it("keeps the newest changes within the cap while they fail", async () => {
    const h = await memoryHistory();
    const written: number[] = [];
    let fits = false;
    for (let i = 0; i < WAITING_MAX + 5; i++)
      h.collector.defer(async () => {
        if (fits) written.push(i);
        return { ok: fits };
      }, "2026-12");
    await h.collector.flush();
    expect(h.collector.waiting()).toBe(WAITING_MAX);
    fits = true;
    await h.collector.flush();
    expect([written.length, written[0], written.at(-1)]).toEqual([WAITING_MAX, 5, WAITING_MAX + 4]);
  });

  it("covers today in every dataset once, so a quiet day reads as known", async () => {
    const h = await memoryHistory();
    h.collector.touch();
    await h.collector.flush();
    const listed = await h.data.listDocuments(USAGE, { account: ACCOUNT });
    expect(listed).toMatchObject({ ok: true, value: ["2026-12"] });
  });
});
