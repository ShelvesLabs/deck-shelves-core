// @vitest-environment jsdom
// Left and right along a row laid out as the page lays it: cards of 134 px, 12 px apart, in a view
// of 600 px, over a clock and frames the test moves.
import type { HostUiPort } from "@shelveslabs/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLIDE } from "../../src/shelves/slide";
import { type FocusWays, sideMoves } from "../../src/presentation/shelf/side-moves";

const SLOT = 146;
const VIEW = 600;
let now = 0;
let frames = new Map<number, () => void>();
let asked = 0;

beforeEach(() => {
  now = 1000;
  frames = new Map();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    frames.set(++asked, run);
    return asked;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Moves the clock on, a frame each 16 ms. */
function pass(ms: number) {
  for (const end = now + ms; now < end; ) {
    now = Math.min(end, now + 16);
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run();
  }
}

const card = (attributes = "") =>
  `<div class="ds-card" role="listitem" tabindex="0" ${attributes}></div>`;
const game = (i: number) => card(`data-appid="${101 + i}"`);

function rowOf(cards: readonly string[]) {
  const row = document.createElement("div");
  row.innerHTML = cards.map((html) => `<div class="ds-card-box">${html}</div>`).join("");
  document.body.append(row);
  Object.defineProperties(row, {
    clientWidth: { value: VIEW },
    scrollWidth: { value: cards.length * SLOT },
  });
  const boxes = Array.from(row.children) as HTMLElement[];
  boxes.forEach((box, i) => {
    Object.defineProperties(box, { offsetLeft: { value: i * SLOT }, offsetWidth: { value: 134 } });
  });
  return { row, boxes };
}

const taking = (element: Element) => {
  (element as HTMLElement).focus();
  return true;
};

// The row hears the focus as the drawn one does.
function draw(cards: readonly string[], ways: Partial<FocusWays> = {}) {
  const { row, boxes } = rowOf(cards);
  const moveTo = vi.fn(taking);
  const ui = { focus: { FocusTarget: "div", moveTo } } as HostUiPort;
  const moves = sideMoves(
    () => (row.isConnected ? row : null),
    () => ({ ui, shelfId: "a", ...ways }),
  );
  row.addEventListener("focusin", (e) =>
    moves.at((e.target as Element).parentElement ?? undefined),
  );
  row.addEventListener("focusout", (e) => {
    if (!row.contains(e.relatedTarget as Node | null)) moves.at(undefined);
  });
  const focus = (i: number) => row.querySelectorAll<HTMLElement>(".ds-card")[i]?.focus();
  const focused = () => boxes.indexOf(document.activeElement?.parentElement as HTMLElement);
  return { row, boxes, moves, moveTo, focus, focused };
}

const many = Array.from({ length: 20 }, (_, i) => game(i));
const middle = (i: number) => i * SLOT - (VIEW - 134) / 2;

describe("left and right along a row", () => {
  it("slides the row there and then lands the focus", () => {
    const { row, moves, focus, focused } = draw(many);
    focus(8);
    expect(row.scrollLeft).toBe(middle(8));
    expect(moves.aside(true)).toBe(true);
    pass(64);
    expect(row.scrollLeft).toBeGreaterThan(middle(8));
    expect(row.scrollLeft).toBeLessThan(middle(9));
    pass(SLIDE.moveMs - 64);
    expect(row.scrollLeft).toBe(middle(9));
    expect(focused()).toBe(8);
    pass(32);
    expect(focused()).toBe(9);
    expect(row.scrollLeft).toBe(middle(9));
    expect(frames.size).toBe(0);
  });

  it("takes as long at the row's ends, where nothing scrolls", () => {
    const { row, moves, focus, focused } = draw(many);
    focus(1);
    moves.aside(false);
    pass(SLIDE.moveMs);
    expect(focused()).toBe(1);
    pass(32);
    expect(focused()).toBe(0);
    expect(row.scrollLeft).toBe(0);
    expect(moves.aside(false)).toBe(false);
    expect(frames.size).toBe(0);
  });

  it("takes a held button's next move once the focus landed", () => {
    const { moves, focus, moveTo } = draw(many);
    focus(4);
    for (let i = 0; i < 20; i += 1) {
      expect(moves.aside(true)).toBe(true);
      pass(48);
    }
    // Four presses of 48 ms to a move.
    expect(moveTo).toHaveBeenCalledTimes(5);
  });

  it.each([
    ["the same way", true],
    ["the other way", false],
  ])("does nothing on a press %s while the row slides", (_, right) => {
    const { row, moves, focus, focused, moveTo } = draw(many);
    focus(8);
    moves.aside(true);
    pass(100);
    const there = row.scrollLeft;
    expect(moves.aside(right)).toBe(true);
    expect(row.scrollLeft).toBe(there);
    expect(focused()).toBe(8);
    pass(200);
    expect(focused()).toBe(9);
    expect(row.scrollLeft).toBe(middle(9));
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("takes a press again as soon as the focus landed", () => {
    const { moves, focus, focused } = draw(many);
    focus(8);
    moves.aside(true);
    pass(SLIDE.landMs + 16);
    moves.aside(false);
    pass(SLIDE.landMs + 16);
    expect(focused()).toBe(8);
  });

  it("does the same on the way to the last card, and leaves the next press there to the place", () => {
    const { moves, focus, focused } = draw(many);
    focus(18);
    moves.aside(true);
    pass(100);
    expect(moves.aside(true)).toBe(true);
    expect(focused()).toBe(18);
    pass(200);
    expect(focused()).toBe(19);
    expect(moves.aside(true)).toBe(false);
  });

  it("goes over a decoration without a link and stops at a card that is not a game's", () => {
    const cards = [game(0), '<div class="ds-card" data-ds-card="decoration"></div>', card()];
    const { moves, focus, focused } = draw(cards);
    focus(0);
    moves.aside(true);
    pass(160);
    expect(focused()).toBe(2);
  });

  it("leaves the move to the place before a card not mounted", () => {
    const { moves, focus } = draw([game(0), "<div></div>", game(2)]);
    focus(0);
    expect(moves.aside(true)).toBe(false);
  });
});

describe("a slide that ends early", () => {
  it.each(["pointerdown", "touchstart", "wheel"])("stops where it is on %s", (type) => {
    const { row, moves, focus, focused } = draw(many);
    focus(8);
    moves.aside(true);
    pass(64);
    const there = row.scrollLeft;
    row.dispatchEvent(new Event(type));
    expect(frames.size).toBe(0);
    pass(200);
    expect(row.scrollLeft).toBe(there);
    expect(focused()).toBe(8);
  });

  it("gives the row to another scroll, and keeps its own", () => {
    const { row, moves, focus } = draw(many);
    focus(8);
    moves.aside(true);
    pass(32);
    row.dispatchEvent(new Event("scroll"));
    expect(frames.size).toBe(1);
    row.scrollLeft += 40;
    row.dispatchEvent(new Event("scroll"));
    expect(frames.size).toBe(0);
  });

  it("keeps no frame once stopped, or once the focus goes elsewhere", () => {
    const other = document.createElement("button");
    document.body.append(other);
    const { moves, focus } = draw(many);
    focus(8);
    moves.aside(true);
    moves.stop();
    expect(frames.size).toBe(0);
    pass(100);
    moves.aside(true);
    expect(frames.size).toBe(1);
    other.focus();
    expect(frames.size).toBe(0);
    expect(document.activeElement).toBe(other);
  });

  it("lands at once when settled", () => {
    const { row, moves, focus, focused } = draw(many);
    focus(8);
    expect(moves.settle()).toBe(false);
    moves.aside(true);
    pass(32);
    expect(moves.settle()).toBe(true);
    expect(focused()).toBe(9);
    expect(row.scrollLeft).toBe(middle(9));
    expect(frames.size).toBe(0);
  });

  it("takes the row back when the card did not take the focus", () => {
    const navigation = { focusApp: vi.fn(() => false) } as never;
    const ui = { focus: { FocusTarget: "div" } } as HostUiPort;
    const { row, moves, focus, focused } = draw(many, { ui, navigation });
    focus(8);
    moves.aside(true);
    pass(160);
    expect(focused()).toBe(8);
    expect(row.scrollLeft).toBe(middle(8));
  });
});

describe("how the focus goes to the card", () => {
  const targets = { focus: { FocusTarget: "div" } } as HostUiPort;

  it("asks the Navigation port for a game where the place gives no request of its own", () => {
    const focusApp = vi.fn();
    const { moves, focus } = draw(many, { ui: targets, navigation: { focusApp } as never });
    focus(8);
    moves.aside(true);
    pass(160);
    expect(focusApp.mock.calls).toEqual([["a", 110]]);
  });

  it("leaves the move to a place that cannot put the focus on the card", () => {
    const { moves, focus } = draw([game(0), card()], {
      ui: targets,
      navigation: { focusApp: () => {} } as never,
    });
    focus(0);
    expect(moves.aside(true)).toBe(false);
  });

  it("takes the document's focus where the place draws no focus targets", () => {
    const { moves, focus, focused } = draw(many, { ui: {} });
    focus(8);
    moves.aside(true);
    pass(160);
    expect(focused()).toBe(9);
  });

  it("leaves the move to the place with less motion asked for", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { moves, focus } = draw(many);
    focus(8);
    expect(moves.aside(true)).toBe(false);
  });
});
