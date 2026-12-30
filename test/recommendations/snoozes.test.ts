import { describe, expect, it } from "vitest";
import { SNOOZE_KEY, SNOOZE_SPANS, snoozes } from "../../src/recommendations/snoozes";
import { manualEnvironment, memoryStorage } from "../support/fakes";

const DAY = SNOOZE_SPANS.day;

function world(kept: Record<string, unknown> = {}) {
  const environment = manualEnvironment(1_000);
  const storage = memoryStorage(kept);
  let account = "a";
  const put = snoozes({
    storage,
    clock: environment.clock,
    account: { current: () => account } as never,
  });
  return { environment, storage, put, as: (next: string) => (account = next) };
}

describe("Not now", () => {
  it("keeps a game out for its span, then lets it back", async () => {
    const w = world();
    await w.put.ready;
    w.put.put("club", 7, "week");
    expect(w.put.held("club", 7)).toBe(true);
    expect(w.put.held("other", 7)).toBe(false);
    await w.environment.advance(7 * DAY - 1);
    expect(w.put.held("club", 7)).toBe(true);
    await w.environment.advance(1);
    expect(w.put.held("club", 7)).toBe(false);
  });

  it("keeps a game out for good with Never", async () => {
    const w = world();
    w.put.put("club", 7, "never");
    await w.environment.advance(400 * DAY);
    expect(w.put.held("club", 7)).toBe(true);
  });

  it("brings it back on undo, and tells each change", async () => {
    const w = world();
    let heard = 0;
    w.put.subscribe(() => heard++);
    const undo = w.put.put("club", 7, "day");
    undo();
    expect(w.put.held("club", 7)).toBe(false);
    expect(heard).toBe(2);
  });

  it("keeps each account's games apart, on the device", async () => {
    const w = world();
    w.put.put("club", 7, "month");
    w.as("b");
    expect(w.put.held("club", 7)).toBe(false);
    await Promise.resolve();
    expect(w.storage.entries.get(SNOOZE_KEY)).toEqual({ a: { "club:7": 1_000 + 30 * DAY } });
  });

  it("reads what was kept, without the spans that ended", async () => {
    const w = world({ [SNOOZE_KEY]: { a: { "club:7": 0, "club:8": 500, "club:9": 5_000 } } });
    await w.put.ready;
    expect([7, 8, 9].map((id) => w.put.held("club", id))).toEqual([true, false, true]);
  });
});
