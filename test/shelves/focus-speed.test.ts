import { describe, expect, it } from "vitest";
import { AT_REST, cardsAhead, type FocusSpeed, nextSpeed } from "../../src/shelves/focus-speed";

// The places the focus goes through, each with the time since the one before.
const walk = (...moves: [place: number, after: number][]) => {
  let now = 0;
  let from: number | undefined;
  let speed: FocusSpeed = AT_REST;
  return moves.map(([to, after]) => {
    now += after;
    speed = nextSpeed(speed, from, to, now);
    from = to;
    return cardsAhead(speed, 6);
  });
};

describe("the cards ahead of the focus", () => {
  it("grow by the base at each quick move, up to three times it", () => {
    expect(walk([4, 0], [5, 100], [6, 100], [7, 100], [8, 150], [9, 100])).toEqual([
      0, 0, 6, 12, 12, 12,
    ]);
  });

  it("stay as they are between slower moves, and go back to the base after a stay", () => {
    expect(walk([4, 0], [5, 100], [6, 100], [7, 151], [8, 900], [9, 1_000])).toEqual([
      0, 0, 6, 6, 6, 0,
    ]);
  });

  it("change side with the focus, counted from the base", () => {
    const [, , , right, left, slower] = walk([4, 0], [5, 9], [6, 9], [7, 9], [6, 9], [7, 400]);
    expect([right, left, slower]).toEqual([12, -6, 0]);
  });

  it("are none as the focus comes into the row, and keep for the same card told twice", () => {
    const wide: FocusSpeed = { side: 1, bases: 3, at: 0 };
    expect(nextSpeed(wide, undefined, 4, 10)).toBe(AT_REST);
    expect(nextSpeed(wide, 4, undefined, 10)).toBe(AT_REST);
    expect(nextSpeed(wide, 4, 4, 10)).toBe(wide);
  });
});
