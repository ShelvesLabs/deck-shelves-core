import { describe, expect, it, vi } from "vitest";
import { cardFocus } from "../../src/presentation/home/focus";

function focuser(cards: Record<string, readonly number[]>, rows: string[]) {
  const focusApp = vi.fn();
  const navigation = { focusApp } as never;
  const f = cardFocus({
    navigation,
    reveals: new Map(),
    cards: new Map(Object.entries(cards)),
    root: () => undefined,
    rows: () => rows,
  });
  return { f, focusApp };
}

describe("up and down towards a collapsed row", () => {
  it("leave the move to the client when the next row has no cards", () => {
    const { f, focusApp } = focuser({ a: [1, 2], b: [] }, ["a", "b"]);
    expect(f.step("a", 1, true)).toBe(false);
    expect(focusApp).not.toHaveBeenCalled();
  });

  it("leave the move to the client when the next row reports no cards at all", () => {
    const { f, focusApp } = focuser({ a: [1, 2] }, ["a", "b"]);
    expect(f.step("a", 2, true)).toBe(false);
    expect(focusApp).not.toHaveBeenCalled();
  });

  it("leave it going up as well, and still move to a row with cards", () => {
    const { f, focusApp } = focuser({ a: [], b: [3, 4], c: [5] }, ["a", "b", "c"]);
    expect(f.step("b", 3, false)).toBe(false);
    expect(f.step("b", 4, true)).toBe(true);
    expect(focusApp).toHaveBeenCalledWith("c", 5);
  });
});
