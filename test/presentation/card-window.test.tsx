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

import { type ManualEnvironment, manualEnvironment } from "../support/fakes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const keys = (count: number, from = 0) => Array.from({ length: count }, (_, i) => `k${from + i}`);
const FIFTY: RowCards = { keys: keys(50), gap: 12, slotWidth: 146, overscan: 6 };

let cards: ShownCards;
let environment: ManualEnvironment | undefined;
function Row({ of, drawn = true }: { of: RowCards; drawn?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  cards = useCardWindow(box, of, [drawn], environment);
  return drawn ? <div ref={box} /> : null;
}

let frames: (() => void)[] = [];
let dropped = 0;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  environment = undefined;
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

// The box as wide as the screen.
function sizedBox() {
  const box = container.firstElementChild as HTMLElement;
  Object.defineProperty(box, "clientWidth", { value: 1280, configurable: true });
  return box;
}

function scrollTo(index: number) {
  const box = sizedBox();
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

  it("brings a card to the middle of the box and takes the window there, at once", async () => {
    await draw(FIFTY);
    const box = sizedBox();
    await act(async () => cards.bring(39));
    expect(box.scrollLeft).toBe(39 * 146 - (1280 - 134) / 2);
    expect(cards.shown).toEqual({ start: 29, end: 50 });
    expect(frames).toHaveLength(0);
  });

  it("brings a card past wide ones to where it sits, a wide one by its width", async () => {
    const wide = { wideSlotWidth: 442, isWide: (i: number) => i < 3 || i === 39 };
    await draw({ ...FIFTY, overscan: 9, ...wide });
    const box = sizedBox();
    await act(async () => cards.bring(20));
    expect(box.scrollLeft).toBe(3 * 442 + 17 * 146 - (1280 - 134) / 2);
    await act(async () => cards.bring(39));
    expect(box.scrollLeft).toBe(3 * 442 + 36 * 146 - (1280 - 430) / 2);
    expect(cards.shown).toEqual({ start: 27, end: 50 });
  });

  it("takes the window of a card brought before the box is drawn", async () => {
    await draw(FIFTY, false);
    await act(async () => cards.bring(39));
    expect(cards.shown).toEqual({ start: 29, end: 50 });
  });

  it("counts the cards again where the box is when they change", async () => {
    await draw(FIFTY);
    scrollTo(40);
    await nextFrame();
    await draw({ ...FIFTY, keys: keys(44) });
    expect(cards.shown).toEqual({ start: 34, end: 44 });
  });

  it("keeps a held card and the card on each side when the box scrolls away", async () => {
    await draw(FIFTY);
    cards.hold("focus", "k40");
    expect(cards.shown).toEqual({ start: 0, end: 16 });
    scrollTo(1);
    await nextFrame();
    expect(cards.shown).toEqual({ start: 0, end: 17, anchored: [{ start: 39, end: 42 }] });
    scrollTo(40);
    await nextFrame();
    expect(cards.shown).toEqual({ start: 34, end: 50 });
  });

  it("lets a held card go from the next window on", async () => {
    await draw(FIFTY);
    cards.hold("focus", "k40");
    scrollTo(1);
    await nextFrame();
    cards.hold("focus", undefined);
    scrollTo(0);
    await nextFrame();
    expect(cards.shown).toEqual({ start: 0, end: 16 });
  });

  it("holds one card for each holder, each let go by its own", async () => {
    await draw(FIFTY);
    cards.hold("focus", "k40");
    cards.hold("grab", "k30");
    cards.hold("menu", "k20");
    scrollTo(1);
    await nextFrame();
    expect(cards.shown.anchored?.map((span) => span.start)).toEqual([19, 29, 39]);
    cards.hold("menu", undefined);
    cards.hold("focus", "k45");
    scrollTo(0);
    await nextFrame();
    expect(cards.shown.anchored?.map((span) => span.start)).toEqual([29, 44]);
  });

  it("holds the same card as the row's cards change, none once it is gone", async () => {
    await draw(FIFTY);
    cards.hold("focus", "k40");
    await draw({ ...FIFTY, keys: keys(40, 10) });
    expect(cards.shown).toEqual({ start: 0, end: 16, anchored: [{ start: 29, end: 32 }] });
    await draw({ ...FIFTY, keys: keys(30) });
    expect(cards.shown).toEqual({ start: 0, end: 16 });
  });

  it("shows a place with the held card kept", async () => {
    await draw(FIFTY);
    cards.hold("focus", "k2");
    await act(async () => cards.bring(39));
    expect(cards.shown).toEqual({ start: 29, end: 50, anchored: [{ start: 1, end: 4 }] });
  });

  it("takes the cards of a fast focus over the cards the row has by then", async () => {
    environment = manualEnvironment();
    await draw(FIFTY);
    await act(async () => {
      for (const key of ["k5", "k6", "k7", "k8"]) cards.focused(key);
    });
    expect(cards.shown).toEqual({ start: 0, end: 28 });
    await draw({ ...FIFTY, keys: keys(20) });
    await act(async () => void (await environment?.advance(1_000)));
    expect(cards.shown).toEqual({ start: 0, end: 16 });
    expect(environment.pending).toBe(0);
  });

  it("drops the wait for the focus to stay with the row", async () => {
    environment = manualEnvironment();
    await draw(FIFTY);
    await act(async () => {
      cards.focused("k5");
      cards.focused("k6");
    });
    expect(environment.pending).toBe(0);
    await act(async () => cards.focused("k7"));
    expect(environment.pending).toBe(1);
    await act(async () => root.unmount());
    expect(environment.pending).toBe(0);
    root = createRoot(container);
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
