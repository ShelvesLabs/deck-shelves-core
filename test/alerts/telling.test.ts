import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type HistoryEntry, withHistory } from "../../src/alerts/records";
import { tell, toastPace } from "../../src/alerts/telling";

const MINUTE = 60_000;
const name = (appId: number) => `Game ${appId}`;
const change = (alert: string, entries: number[], exits: number[] = []) => ({
  alert,
  name: alert.toUpperCase(),
  entries,
  exits,
});

describe("telling a check's changes", () => {
  it("makes one toast with every name and one history entry per kind of change", () => {
    const out = tell(EMPTY_RECORDS, change("a", [1, 2, 3, 4, 5], [9]), {
      now: 0,
      name,
      pace: toastPace(),
    });
    expect(out.toast).toMatchObject({ alert: "a", name: "A", more: 0 });
    expect(out.toast?.entries).toHaveLength(5);
    expect(out.toast?.exits).toEqual(["Game 9"]);
    expect(out.records.history.map((h) => [h.kind, h.count])).toEqual([
      ["entry", 5],
      ["exit", 1],
    ]);
  });

  it("does not tell a game again within an hour, and records it under both alerts", () => {
    const pace = toastPace();
    const first = tell(EMPTY_RECORDS, change("a", [1]), { now: 0, name, pace });
    const second = tell(first.records, change("b", [1]), { now: 20 * MINUTE, name, pace });
    expect(second.toast).toBeUndefined();
    expect(second.records.history.map((h) => h.alert)).toEqual(["b", "a"]);
    const third = tell(second.records, change("c", [1]), { now: 90 * MINUTE, name, pace });
    expect(third.toast?.entries).toEqual(["Game 1"]);
  });

  it("shows three toasts in ten minutes and counts the rest for the next one", () => {
    const pace = toastPace();
    let records = EMPTY_RECORDS;
    const toasts = [];
    for (let i = 0; i < 6; i++) {
      const out = tell(records, change(`a${i}`, [i]), { now: i * MINUTE, name, pace });
      records = out.records;
      if (out.toast) toasts.push(out.toast);
    }
    expect(toasts).toHaveLength(3);
    expect(records.history).toHaveLength(6);
    const later = tell(records, change("z", [99]), { now: 20 * MINUTE, name, pace });
    expect(later.toast?.more).toBe(3);
  });

  it("keeps the 100 newest history entries", () => {
    let records = EMPTY_RECORDS;
    for (let at = 0; at < 120; at++) {
      const entry: HistoryEntry = { at, alert: "a", name: "A", kind: "entry", count: 1, games: [] };
      records = withHistory(records, entry);
    }
    expect(records.history).toHaveLength(100);
    expect(records.history[0]?.at).toBe(119);
  });
});
