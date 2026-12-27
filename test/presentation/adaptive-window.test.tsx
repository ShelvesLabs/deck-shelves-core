// @vitest-environment jsdom
// The Home's row with its card window following the focus, over boxes laid out as the page lays
// them, and the same row without the option.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, games } from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;

const VIEW = 1280;
const widthOf = (box: Element) =>
  box.firstElementChild?.className.includes("--featured") ? 430 : 134;
const boxesOf = (row: Element) => Array.from(row.querySelectorAll(".ds-card-box"));
const total = (boxes: readonly Element[]) =>
  boxes.reduce((left, box) => left + widthOf(box) + 12, 0);

function layOut(name: "offsetLeft" | "offsetWidth" | "scrollWidth" | "clientWidth") {
  const measures = {
    offsetLeft: (el: Element) => {
      const boxes = boxesOf(el.parentElement as Element);
      return total(boxes.slice(0, boxes.indexOf(el)));
    },
    offsetWidth: (el: Element) => (el.matches(".ds-card-box") ? widthOf(el) : 0),
    scrollWidth: (el: Element) => total(boxesOf(el)) - 12,
    clientWidth: () => VIEW,
  };
  const known = (el: Element) => el.matches(".ds-card-box, .ds-row-scroll");
  vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
    return known(this) ? measures[name](this) : 0;
  });
}

let open: Home[] = [];
let frames: (() => void)[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (heard: () => void) => frames.push(heard));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  for (const name of ["offsetLeft", "offsetWidth", "scrollWidth", "clientWidth"] as const)
    layOut(name);
});
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function draw(shelf: Doc, adaptiveWindow?: boolean) {
  const h = await drawHome(
    { enabled: true, shelves: [byName("a", { unlimited: true, hideSeeMore: true, ...shelf })] },
    { apps: games(300), screens: { adaptiveWindow } },
  );
  open.push(h);
  return h;
}

/** The first and the last mounted card, by their places. */
function ends(h: Home): [number, number] {
  const boxes = boxesOf(h.shelfOf("a"));
  const mounted = boxes.flatMap((box, at) => (box.querySelector(".ds-card") ? [at] : []));
  expect(mounted.length).toBe((mounted.at(-1) as number) - (mounted[0] as number) + 1);
  return [mounted[0] as number, mounted.at(-1) as number];
}

const focus = (h: Home, at: number) =>
  act(async () =>
    boxesOf(h.shelfOf("a"))
      [at]?.querySelector(".ds-card")
      ?.dispatchEvent(new FocusEvent("focusin", { bubbles: true })),
  );

async function nextFrame(h: Home) {
  await act(async () => {
    h.shelfOf("a").querySelector(".ds-row-scroll")?.dispatchEvent(new Event("scroll"));
    for (const frame of frames.splice(0)) frame();
  });
}

describe("a row whose window follows the focus", () => {
  it("takes the window around the card as it takes the focus, before any scroll frame", async () => {
    const h = await draw({}, true);
    expect(ends(h)).toEqual([0, 15]);
    await focus(h, 15);
    expect(ends(h)).toEqual([5, 26]);
    await focus(h, 26);
    expect(ends(h)).toEqual([16, 37]);
    expect(frames).toHaveLength(0);
    await nextFrame(h);
    expect(ends(h)).toEqual([16, 37]);
  });

  it("stands around a card past featured games and decorations", async () => {
    const wide = { size: "featured", kind: "text" };
    const syntheticCards = [2, 4, 6, 8].map((position) => ({ ...wide, position }));
    for (const shelf of [{ highlightedAppIds: [103, 105, 107] }, { syntheticCards }]) {
      const h = await draw(shelf, true);
      await focus(h, 12);
      await focus(h, 20);
      expect(ends(h)).toEqual([7, 34]);
    }
  });

  // The focus on each place in turn, the time given apart.
  async function walk(h: Home, places: readonly number[], apart: number) {
    const seen: [number, number][] = [];
    for (const at of places) {
      await act(async () => void (await h.env.advance(apart)));
      await focus(h, at);
      seen.push(ends(h));
    }
    return seen;
  }
  const FEATURED = { highlightedAppIds: [102, 110, 125, 200] };

  it("holds more cards ahead of a fast focus, and the base again once it stays", async () => {
    const h = await draw(FEATURED, true);
    await focus(h, 9);
    await focus(h, 18);
    await act(async () => void (await h.env.advance(1_000)));
    const places = [31, 32, 33, 34, 35, 36, 37, 38];
    const seen = await walk(h, places, 100);
    const around = (at: number, before: number, after: number) => [at - 4 - before, at + 5 + after];
    expect(seen).toEqual(
      places.map((at, i) => around(at, 9, [9, 18, 27, 27, 27, 27, 27, 27][i] as number)),
    );
    await act(async () => void (await h.env.advance(999)));
    expect(ends(h)).toEqual(around(38, 9, 27));
    await act(async () => void (await h.env.advance(1)));
    expect(ends(h)).toEqual(around(38, 9, 9));
    expect(await walk(h, [37, 36], 100)).toEqual([around(37, 9, 9), around(36, 18, 9)]);
    expect(frames).toHaveLength(0);
  });

  it("mounts six cards a side, nine with featured ones, moved by the scroll alone without the option", async () => {
    for (const [shelf, base] of [
      [{}, 6],
      [FEATURED, 9],
    ] as const) {
      const h = await draw(shelf);
      const first = ends(h);
      const walked = await walk(h, [9, 10, 11, 12], 100);
      expect(new Set(walked.map(String))).toEqual(new Set([String(first)]));
      await focus(h, first[1]);
      await nextFrame(h);
      await walk(h, [first[1] + 1, first[1] + 2], 100);
      await nextFrame(h);
      const at = first[1] + 2;
      expect(ends(h)).toEqual([at - 4 - base, at + 5 + base]);
    }
  });

  it("leaves the window to the scroll without the option", async () => {
    const h = await draw({});
    await focus(h, 15);
    expect(ends(h)).toEqual([0, 15]);
    await nextFrame(h);
    expect(ends(h)).toEqual([5, 26]);
  });
});
