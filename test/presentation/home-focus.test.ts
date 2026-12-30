// @vitest-environment jsdom
import type { HostUiPort } from "@shelveslabs/ui";
import { describe, expect, it, vi } from "vitest";
import { cardFocus } from "../../src/presentation/home/focus";
import { manualEnvironment } from "../support/fakes";

type Cards = Record<string, readonly number[]>;

// A Home whose rows have the cards given, with only some of them on the page.
function waiting(cards: Cards, drawn: Cards) {
  const env = manualEnvironment();
  const root = document.createElement("div");
  const focusApp = vi.fn<(row: string, appId: number) => unknown>();
  const reveal = vi.fn((_: number) => true);
  const lists = new Map(Object.entries(cards));
  const f = cardFocus({
    navigation: { focusApp } as never,
    timers: env.timers,
    reveals: new Map(Object.keys(cards).map((row) => [row, reveal])),
    cards: lists,
    root: () => root,
    rows: () => Object.keys(cards),
  });
  const put = (row: string, ids: readonly number[]) => {
    const card = (id: number) => `<div class="ds-card" data-appid="${id}"></div>`;
    root.querySelector(`[data-shelfid="${row}"]`)?.remove();
    root.insertAdjacentHTML(
      "beforeend",
      `<div class="ds-shelf" data-shelfid="${row}">${ids.map(card).join("")}</div>`,
    );
  };
  for (const [row, ids] of Object.entries(drawn)) put(row, ids);
  document.body.replaceChildren(root);
  return { f, env, focusApp, reveal, lists, put };
}

function focuser(cards: Cards, rows: string[]) {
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

describe("a move whose card is not on the page yet", () => {
  it("asks for the card once it shows", async () => {
    const { f, env, focusApp, put } = waiting({ a: [1], b: [4, 5] }, { a: [1] });
    expect(f.step("a", true)).toBe(true);
    await env.advance(500);
    expect(focusApp).not.toHaveBeenCalled();
    put("b", [4, 5]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 4]]);
  });

  it("leaves the focus where it is when the card never shows", async () => {
    const { f, env, focusApp } = waiting({ a: [1], b: [4, 5] }, { a: [1] });
    expect(f.step("a", true)).toBe(true);
    await env.advance(5_000);
    expect(focusApp).not.toHaveBeenCalled();
  });

  it("asks all the same, three seconds later, when the focus has nowhere to stay", async () => {
    const { f, env, focusApp } = waiting({ a: [1], b: [4, 5] }, { a: [1] });
    f.focus("b", 5);
    await env.advance(2_800);
    expect(focusApp).not.toHaveBeenCalled();
    await env.advance(200);
    expect(focusApp.mock.calls).toEqual([["b", 5]]);
  });

  it("ends the one before it", async () => {
    const { f, env, focusApp, put } = waiting({ a: [1], b: [4], c: [7] }, { a: [1], c: [7] });
    f.step("a", true);
    f.step("b", true);
    put("b", [4]);
    await env.advance(5_000);
    expect(focusApp.mock.calls).toEqual([["c", 7]]);
  });
});

describe("a move towards a row whose games change while it waits", () => {
  const cards = { a: [1], b: [4, 5, 6] };

  it("goes to the first game the row has by then", async () => {
    const { f, env, focusApp, reveal, lists, put } = waiting(cards, { a: [1] });
    f.step("a", true);
    lists.set("b", [6, 4, 5]);
    await env.advance(0);
    expect(reveal.mock.calls).toEqual([[4], [6]]);
    put("b", [6, 4, 5]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 6]]);
  });

  it("follows the game it was left from, brought to its new place", async () => {
    const { f, env, focusApp, reveal, lists, put } = waiting(cards, { a: [1] });
    f.entered("b", 5);
    f.step("a", true);
    lists.set("b", [4, 6, 7, 5]);
    await env.advance(0);
    expect(reveal.mock.calls).toEqual([[5], [5]]);
    put("b", [7, 5]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 5]]);
  });

  it("goes to the game in its place once it left the row", async () => {
    const { f, env, focusApp, lists, put } = waiting(cards, { a: [1] });
    f.entered("b", 5);
    f.step("a", true);
    lists.set("b", [4, 6]);
    put("b", [4, 6]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 6]]);
  });

  it("keeps the card while the row has no games to pick from", async () => {
    const { f, env, focusApp, lists, put } = waiting(cards, { a: [1] });
    f.step("a", true);
    lists.set("b", []);
    await env.advance(1_000);
    lists.set("b", [4, 5]);
    put("b", [4, 5]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 4]]);
  });

  it("leaves a request for one card on that card", async () => {
    const { f, env, focusApp, lists, put } = waiting(cards, { a: [1] });
    f.focus("b", 5);
    lists.set("b", [6, 4, 5]);
    put("b", [6, 4, 5]);
    await env.advance(100);
    expect(focusApp.mock.calls).toEqual([["b", 5]]);
  });
});

describe("a place that answers whether the card took the focus", () => {
  const draw = () => waiting({ a: [1], b: [4, 5] }, { a: [1], b: [4, 5] });

  it.each([undefined, true, null])("is asked once when it answers %s", async (answer) => {
    const { f, env, focusApp } = draw();
    focusApp.mockReturnValue(answer);
    f.step("a", true);
    f.focus("b", 5);
    await env.advance(5_000);
    expect(focusApp.mock.calls).toEqual([
      ["b", 4],
      ["b", 5],
    ]);
    expect(env.pending).toBe(0);
  });

  it("is asked again after a no, until the card takes it", async () => {
    const { f, env, focusApp } = draw();
    focusApp.mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValue(true);
    f.step("a", true);
    await env.advance(5_000);
    expect(focusApp.mock.calls).toEqual([
      ["b", 4],
      ["b", 4],
      ["b", 4],
    ]);
  });

  it("is left alone three seconds later, after a move or a request", async () => {
    const { f, env, focusApp } = draw();
    focusApp.mockReturnValue(false);
    f.step("a", true);
    await env.advance(2_900);
    const asked = focusApp.mock.calls.length;
    await env.advance(5_000);
    expect(focusApp.mock.calls.length).toBe(asked);
    f.focus("b", 5);
    await env.advance(2_900);
    expect(focusApp.mock.calls.length).toBe(asked * 2);
    expect(env.pending).toBe(0);
  });

  it("is not asked again for a card another request replaced", async () => {
    const { f, env, focusApp } = draw();
    focusApp.mockReturnValueOnce(false);
    f.step("a", true);
    f.focus("b", 5);
    await env.advance(5_000);
    expect(focusApp.mock.calls).toEqual([
      ["b", 4],
      ["b", 5],
    ]);
  });
});

describe("up and down where the place has no Navigation port", () => {
  function home(ui: HostUiPort) {
    const env = manualEnvironment();
    const root = document.createElement("div");
    const row = (id: string, ids: number[]) =>
      `<div class="ds-shelf" data-shelfid="${id}">${ids
        .map((n) => `<div class="ds-card" role="listitem" tabindex="0" data-appid="${n}"></div>`)
        .join("")}</div>`;
    root.innerHTML = row("a", [1, 2]) + row("b", [3, 4]);
    document.body.replaceChildren(root);
    const f = cardFocus({
      ui,
      timers: env.timers,
      reveals: new Map(),
      cards: new Map(Object.entries({ a: [1, 2], b: [3, 4] })),
      root: () => root,
      rows: () => ["a", "b"],
    });
    const card = (n: number) => root.querySelector(`[data-appid="${n}"]`);
    return { f, env, card };
  }

  it("focus the next row's card itself", async () => {
    const { f, env, card } = home({});
    expect(f.step("a", true)).toBe(true);
    await env.advance(500);
    expect(document.activeElement).toBe(card(3));
    f.entered("b", 4);
    expect(f.step("b", false)).toBe(true);
    await env.advance(500);
    expect(document.activeElement).toBe(card(1));
  });

  it("ask the place's own focus request for the card when it has one", async () => {
    const moveTo = vi.fn((_: Element) => true);
    const { f, env, card } = home({ focus: { moveTo } } as HostUiPort);
    f.step("a", true);
    await env.advance(500);
    expect(moveTo).toHaveBeenCalledWith(card(3));
  });
});
