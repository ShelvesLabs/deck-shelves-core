import { describe, expect, it } from "vitest";
import { LAUNCHES } from "../../src/history/datasets";
import { settled } from "../support/settle";
import { started } from "../support/kit";

describe("the history through the whole start", () => {
  it("keeps play in the Storage port without the data folder, and says so", async () => {
    const s = await started();
    expect(await settled(s.env, s.features.history.place(), 1_000)).toBe("storage");
    s.features.history.cardLaunched(10, "installed");
    s.features.history.cardLaunched(20, "surprise_quick_play");
    await s.env.advance(4_000);
    await settled(s.env, s.features.history.shelfDays(), 1_000);
    const keys = [...s.bindings.storage.entries.keys()].filter((k) => k.startsWith("history-v1/"));
    expect(keys.some((k) => k.startsWith(`history-v1/${LAUNCHES.id}:`))).toBe(true);
    await s.start.teardown();
  });

  it("tells the notice once, and not again after it was seen", async () => {
    const s = await started();
    const { notice } = s.features.history;
    expect(notice.pending()).toBe(true);
    notice.seen();
    expect(notice.pending()).toBe(false);
    await s.env.advance(0);
    expect(s.bindings.storage.entries.get("history-notice-v1")).toBe(true);
    await s.start.teardown();
  });

  it("keeps a provider's summaries only once the user allows it", async () => {
    const s = await started();
    const { providers } = s.features.history;
    const summary = {
      metric: "notes",
      period: "2026-10",
      coverage: "known",
      value: 1,
      revision: "a",
      schemaVersion: 1,
      readAt: 1,
    };
    expect(await settled(s.env, providers.keep("example", summary), 1_000)).toBe(false);
    await settled(s.env, providers.allow("example", true), 1_000);
    expect(await settled(s.env, providers.allowed(), 1_000)).toEqual(["example"]);
    expect(await settled(s.env, providers.keep("example", summary), 1_000)).toBe(true);
    await settled(s.env, providers.allow("example", false), 1_000);
    expect(await settled(s.env, providers.allowed(), 1_000)).toEqual([]);
    await s.start.teardown();
  });

  it("asks once about the earlier records, and a no keeps them apart", async () => {
    const s = await started();
    const { unassigned } = s.features.history;
    const pending = await settled(s.env, unassigned.pending(), 1_000);
    if (pending) await settled(s.env, unassigned.decline(), 1_000);
    expect(await settled(s.env, unassigned.pending(), 1_000)).toBe(false);
    await s.start.teardown();
  });
});
