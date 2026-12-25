// @vitest-environment jsdom
// A row's card window over a plain box, with the frames in the test's hands.
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type RowCards,
  type ShownCards,
  useCardWindow,
} from "../../src/presentation/shelf/card-window";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FIFTY: RowCards = { slotWidth: 146, count: 50, overscan: 6 };

let cards: ShownCards;
function Row({ of, drawn = true }: { of: RowCards; drawn?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  cards = useCardWindow(box, of, [drawn]);
  return drawn ? <div ref={box} /> : null;
}

let frames: (() => void)[] = [];
let dropped = 0;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  frames = [];
  dropped = 0;
  vi.stubGlobal("requestAnimationFrame", (heard: () => void) => frames.push(heard));
  vi.stubGlobal("cancelAnimationFrame", () => {
    dropped += 1;
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const draw = (of: RowCards, drawn = true) =>
  act(async () => root.render(<Row of={of} drawn={drawn} />));

// The box as wide as the screen, scrolled to a card's slot.
function scrollTo(index: number) {
  const box = container.firstElementChild as HTMLElement;
  Object.defineProperty(box, "clientWidth", { value: 1280, configurable: true });
  box.scrollLeft = index * 146;
  box.dispatchEvent(new Event("scroll"));
  return box;
}

const nextFrame = () =>
  act(async () => {
    for (const heard of frames.splice(0)) heard();
  });

describe("a row's card window", () => {
  it("starts at the row's start, a box without a width taken as a screen wide", async () => {
    await draw(FIFTY);
    expect(cards.shown).toEqual({ start: 0, end: 16 });
  });

  it("follows the box's scroll a frame later, once for the scrolls of that frame", async () => {
    await draw(FIFTY);
    scrollTo(10);
    scrollTo(40);
    expect(frames).toHaveLength(1);
    expect(cards.shown).toEqual({ start: 0, end: 16 });
    await nextFrame();
    expect(cards.shown).toEqual({ start: 34, end: 50 });
  });

  it("takes the window of a place at once when shown it", async () => {
    await draw(FIFTY);
    await act(async () => cards.show(20 * 146, 1280));
    expect(cards.shown).toEqual({ start: 14, end: 36 });
    expect(frames).toHaveLength(0);
  });

  it("counts the cards again where the box is when they change", async () => {
    await draw(FIFTY);
    scrollTo(40);
    await nextFrame();
    await draw({ ...FIFTY, count: 44 });
    expect(cards.shown).toEqual({ start: 34, end: 44 });
  });

  it("hears the box of each draw", async () => {
    await draw(FIFTY, false);
    expect(cards.shown).toEqual({ start: 0, end: 16 });
    await draw(FIFTY);
    scrollTo(40);
    await nextFrame();
    expect(cards.shown).toEqual({ start: 34, end: 50 });
  });

  it("stops hearing a box taken off the page, and drops the frame it asked", async () => {
    await draw(FIFTY);
    const box = scrollTo(40);
    await draw(FIFTY, false);
    expect(dropped).toBe(1);
    box.dispatchEvent(new Event("scroll"));
    expect(frames).toHaveLength(1);
  });
});
