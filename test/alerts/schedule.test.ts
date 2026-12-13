import { describe, expect, it } from "vitest";
import { dueBook, WARM_UP } from "../../src/alerts/schedule";

const MINUTE = 60_000;

describe("when alerts check", () => {
  it("waits the first two minutes, then checks the one checked longest ago", () => {
    const last: Record<string, number> = { a: -10 * MINUTE, b: -20 * MINUTE };
    const book = dueBook({ startedAt: 0, lastAt: (id) => last[id] ?? -Infinity });
    book.mark("a", 0);
    book.mark("b", 0);
    expect(book.next(0)).toEqual({ wait: WARM_UP });
    expect(book.next(WARM_UP)).toEqual({ id: "b" });
  });

  it("checks one alert at most once in 15 minutes unless asked", () => {
    const book = dueBook({ startedAt: -WARM_UP, lastAt: () => 0 });
    book.mark("a", 0);
    expect(book.next(MINUTE)).toEqual({ wait: 14 * MINUTE });
    book.force("a");
    expect(book.next(MINUTE)).toEqual({ id: "a" });
  });

  it("checks 60 alerts an hour and calls the ones due past an hour behind", () => {
    const book = dueBook({ startedAt: -WARM_UP, lastAt: () => -Infinity });
    for (let i = 0; i < 80; i++) book.mark(`a${i}`, 0);
    const checkAt = (at: number) => {
      const next = book.next(at);
      if (!next || !("id" in next)) return 0;
      book.ran(at);
      book.drop(next.id);
      return 1;
    };
    let checks = 0;
    for (let at = 0; at < 60 * MINUTE; at += 30_000) checks += checkAt(at);
    expect(checks).toBe(60);
    expect(book.dueNow(60 * MINUTE)).toHaveLength(20);
    expect(book.behind(book.dueNow(60 * MINUTE)[0] as string, 60 * MINUTE)).toBe(true);
  });

  it("has nothing to do with nothing due", () => {
    expect(dueBook({ startedAt: 0, lastAt: () => 0 }).next(0)).toBeUndefined();
  });
});
