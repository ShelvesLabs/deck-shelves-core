import { describe, expect, it, vi } from "vitest";
import { cardFocus } from "../../src/presentation/home/focus";

function focuser(cards: Record<string, readonly number[]>, rows: string[]) {
  const focusApp = vi.fn();
  const navigation = { focusApp } as never;
  const lists = new Map(Object.entries(cards));
  const f = cardFocus({
    navigation,
    reveals: new Map(),
    cards: lists,
    root: () => undefined,
    rows: () => rows,
  });
  return { f, focusApp, lists };
}

describe("up and down towards a collapsed row", () => {
  it("leave the move to the client when the next row has no cards", () => {
    const { f, focusApp } = focuser({ a: [1, 2], b: [] }, ["a", "b"]);
    expect(f.step("a", true)).toBe(false);
    expect(focusApp).not.toHaveBeenCalled();
  });

  it("leave the move to the client when the next row reports no cards at all", () => {
    const { f, focusApp } = focuser({ a: [1, 2] }, ["a", "b"]);
    expect(f.step("a", true)).toBe(false);
    expect(focusApp).not.toHaveBeenCalled();
  });

  it("leave it going up as well, and still move to a row with cards", () => {
    const { f, focusApp } = focuser({ a: [], b: [3, 4], c: [5] }, ["a", "b", "c"]);
    expect(f.step("b", false)).toBe(false);
    expect(f.step("b", true)).toBe(true);
    expect(focusApp).toHaveBeenCalledWith("c", 5);
  });
});

describe("up and down towards a row with cards", () => {
  const rows = ["a", "b"];

  it("go to its first game while none of its cards had the focus", () => {
    const { f, focusApp } = focuser({ a: [1, 2, 3], b: [4, 5, 6] }, rows);
    f.entered("a", 3);
    expect(f.step("a", true)).toBe(true);
    expect(focusApp).toHaveBeenLastCalledWith("b", 4);
  });

  it("go back to the card that last had the focus there", () => {
    const { f, focusApp } = focuser({ a: [1, 2, 3], b: [4, 5, 6] }, rows);
    f.entered("a", 3);
    f.entered("b", 5);
    f.step("b", false);
    expect(focusApp).toHaveBeenLastCalledWith("a", 3);
    f.step("a", true);
    expect(focusApp).toHaveBeenLastCalledWith("b", 5);
  });

  it("follow that game when its row changes order, and take its place once it is gone", () => {
    const cards: Record<string, readonly number[]> = { a: [1], b: [4, 5, 6] };
    const { f, focusApp, lists } = focuser(cards, rows);
    f.entered("b", 5);
    lists.set("b", [6, 4, 5]);
    f.step("a", true);
    expect(focusApp).toHaveBeenLastCalledWith("b", 5);
    lists.set("b", [6, 4, 7]);
    f.step("a", true);
    expect(focusApp).toHaveBeenLastCalledWith("b", 4);
    lists.set("b", [6]);
    f.step("a", true);
    expect(focusApp).toHaveBeenLastCalledWith("b", 6);
  });

  it("leave the move to the client when the row was left from a card that is not a game's", () => {
    const { f, focusApp } = focuser({ a: [1], b: [4, 5] }, rows);
    f.entered("b");
    expect(f.step("a", true)).toBe(false);
    expect(focusApp).not.toHaveBeenCalled();
  });
});
