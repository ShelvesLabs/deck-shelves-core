// @vitest-environment jsdom
// The controller along a Home row and out of it, with the row sliding: every kind of card, the draw
// that each focus brings, and up and down in the middle of a slide.
import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLIDE } from "../../src/shelves/slide";
import type { Doc } from "../../src/settings/values";
import {
  byName,
  CODES,
  drawHome,
  focusOn,
  focusProps,
  games,
  hostComponents,
} from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;
type Direction = "DIR_UP" | "DIR_DOWN" | "DIR_LEFT" | "DIR_RIGHT";

let open: Home[] = [];
let now = 0;
let frames = new Map<number, () => void>();
let asked = 0;
let landed: Element | undefined;
beforeEach(() => {
  now = 1000;
  frames = new Map();
  landed = undefined;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    frames.set(++asked, run);
    return asked;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const moveTo = (el: Element) => {
  landed = el;
  focusOn(el);
  return true;
};

async function draw(...shelves: Doc[]) {
  const components = { focus: { ...hostComponents.focus, moveTo } };
  const h = await drawHome(
    { enabled: true, shelves },
    { apps: games(12), ports: { ui: { components, react: React } } },
  );
  open.push(h);
  return h;
}

const stops = (h: Home, id: string) =>
  Array.from(h.shelfOf(id).querySelectorAll('.ds-card[role="listitem"]'));
const kindOf = (el: Element | undefined) => el?.getAttribute("data-ds-card");

async function focusIn(h: Home, el: Element | undefined) {
  await act(async () => {
    if (el) focusOn(el);
  });
  await h.flush();
}

async function press(h: Home, el: Element | undefined, button: Direction) {
  const move = el && (focusProps(el).onGamepadDirection as ((e: unknown) => boolean) | undefined);
  const event = { detail: { button: CODES[button] }, preventDefault() {}, stopPropagation() {} };
  let handled = false;
  await act(async () => {
    handled = move?.(event) ?? false;
  });
  await h.flush();
  return handled;
}

function draws(ms: number) {
  now += ms;
  const due = [...frames.values()];
  frames.clear();
  for (const run of due) run();
}

async function pass(h: Home, ms: number) {
  await act(async () => draws(ms));
  await h.flush();
}

const linked = { type: "app", value: "101" };
const synthetic = (position: number, text: string, link?: Doc): Doc => ({
  position,
  text,
  size: "normal",
  ...(link ? { link } : {}),
});

describe("a Home row under the controller", () => {
  it("goes over every kind of card, one press each", async () => {
    const h = await draw(
      byName("a", {
        limit: 3,
        highlightFirst: true,
        syntheticCards: [synthetic(1, "Hello", linked), synthetic(3, "No stop")],
      }),
    );
    const cards = stops(h, "a");
    expect(cards.map(kindOf)).toEqual(["game", "decoration", "game", "game", "more"]);
    await focusIn(h, cards[0]);
    for (const [i, card] of cards.slice(0, -1).entries()) {
      expect(await press(h, card, "DIR_RIGHT")).toBe(true);
      expect(landed).not.toBe(cards[i + 1]);
      await pass(h, SLIDE.landMs);
      expect(landed).toBe(cards[i + 1]);
    }
    expect(await press(h, cards.at(-1), "DIR_RIGHT")).toBe(false);
    expect(await press(h, cards.at(-1), "DIR_LEFT")).toBe(true);
    await pass(h, SLIDE.landMs);
    expect(landed).toBe(cards.at(-2));
  });

  it("goes down from the card the row was sliding to, and comes back to it", async () => {
    const h = await draw(byName("a"), byName("b"));
    const cards = stops(h, "a");
    await focusIn(h, cards[2]);
    await press(h, cards[2], "DIR_RIGHT");
    expect(await press(h, cards[2], "DIR_DOWN")).toBe(true);
    expect(landed).toBe(cards[3]);
    expect(h.calls.at(-1)).toBe("focus b 101");
    await focusIn(h, stops(h, "b")[0]);
    await press(h, stops(h, "b")[0], "DIR_UP");
    expect(h.calls.at(-1)).toBe("focus a 104");
  });

  it("leaves up and down from the row's last card to the place, as before a slide", async () => {
    const h = await draw(byName("a", { limit: 2 }), byName("b"));
    const more = stops(h, "a").at(-1);
    expect(kindOf(more)).toBe("more");
    await focusIn(h, more);
    expect(await press(h, more, "DIR_DOWN")).toBe(false);
    await press(h, more, "DIR_LEFT");
    expect(await press(h, more, "DIR_DOWN")).toBe(true);
    expect(h.calls.at(-1)).toBe("focus b 101");
  });

  it("keeps no slide of a row that went away", async () => {
    const h = await draw(byName("a"));
    const cards = stops(h, "a");
    await focusIn(h, cards[2]);
    await press(h, cards[2], "DIR_RIGHT");
    await h.close();
    open = [];
    landed = undefined;
    await act(async () => draws(SLIDE.landMs));
    expect(landed).toBeUndefined();
  });
});
