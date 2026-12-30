// @vitest-environment jsdom
// Less motion as the browser and the place ask for it, over the Home's own rules and slides.
import { act } from "react";
import * as React from "react";
import { libraryCss } from "@shelveslabs/ui/css-text";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlaceAnswer } from "../../src/ports";
import { lessMotion, stillCss } from "../../src/presentation/motion";
import { SCREEN_CSS, STILL_SCREEN_CSS } from "../../src/presentation/screen";
import {
  byName,
  CODES,
  drawHome,
  focusOn,
  focusProps,
  games,
  hostComponents,
} from "../support/rows";

type Known = boolean | undefined;
type Home = Awaited<ReturnType<typeof drawHome>>;

const system = (asked: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: asked }));
let home: Home | undefined;
afterEach(async () => {
  await home?.close();
  home = undefined;
  vi.unstubAllGlobals();
});

function answer(now: Known) {
  const heard = new Set<() => void>();
  let value = now;
  const port: PlaceAnswer = {
    current: () => value,
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
  const tell = (next: Known) => {
    value = next;
    for (const listener of [...heard]) listener();
  };
  return { port, heard, tell };
}

async function draw(appearance?: object) {
  const components = { focus: { ...hostComponents.focus, moveTo: () => true } };
  const ports = { ui: { components, react: React }, ...(appearance ? { appearance } : {}) };
  home = await drawHome({ enabled: true, shelves: [byName("a")] }, { apps: games(12), ports });
  return home;
}

const rules = () =>
  Array.from(document.head.querySelectorAll("style"), (style) => style.textContent);

// Right on the third card; true when the row took the press, to slide.
async function slides(h: Home) {
  const card = h.shelfOf("a").querySelectorAll('.ds-card[role="listitem"]')[2] as Element;
  await act(async () => focusOn(card));
  await h.flush();
  const move = focusProps(card).onGamepadDirection as (event: unknown) => boolean;
  let took = false;
  await act(async () => {
    took = move({ detail: { button: CODES.DIR_RIGHT }, preventDefault() {}, stopPropagation() {} });
  });
  return took;
}

describe("less motion", () => {
  it.each<[Known, boolean, boolean]>([
    [undefined, false, false],
    [undefined, true, true],
    [false, false, false],
    [false, true, true],
    [true, false, true],
    [true, true, true],
  ])("with %s from the place and %s from the browser is %s", (place, browser, less) => {
    system(browser);
    expect(lessMotion(window, { reducedMotion: answer(place).port })).toBe(less);
  });

  it("is the browser's answer alone without the port or its member", () => {
    for (const asked of [true, false]) {
      system(asked);
      expect(lessMotion(window, undefined)).toBe(asked);
      expect(lessMotion(window, {})).toBe(asked);
    }
  });

  it("stops what the library stops under the browser's preference", () => {
    const library = /prefers-reduced-motion:\s*reduce\)\s*\{[^{]*\{([^}]*)\}/.exec(libraryCss)?.[1];
    const own = /\{([^}]*)\}/.exec(stillCss)?.[1];
    const parts = (text = "") =>
      text
        .split(";")
        .map((part) => part.replace(/\s/g, ""))
        .filter(Boolean);
    expect(parts(own)).toEqual(parts(library));
    expect(parts(own)).toHaveLength(2);
  });
});

describe("the Home with the Appearance port", () => {
  it.each([
    ["no port", undefined],
    ["a port with nothing", {}],
    ["an unknown answer", { reducedMotion: answer(undefined).port }],
    ["a no", { reducedMotion: answer(false).port }],
  ])("keeps its rules and its slide with %s", async (_, appearance) => {
    const h = await draw(appearance);
    expect(rules()).toEqual([SCREEN_CSS]);
    expect(await slides(h)).toBe(true);
  });

  it("stands still while the place asks for less motion, and moves again after", async () => {
    const motion = answer(true);
    const h = await draw({ reducedMotion: motion.port });
    expect(rules()).toEqual([STILL_SCREEN_CSS]);
    expect(await slides(h)).toBe(false);
    await act(async () => motion.tell(undefined));
    expect(rules()).toEqual([SCREEN_CSS]);
    expect(await slides(h)).toBe(true);
    await act(async () => motion.tell(true));
    expect(rules()).toEqual([STILL_SCREEN_CSS]);
    await h.close();
    home = undefined;
    expect(motion.heard.size).toBe(0);
  });

  it("draws as with no answer from a place that throws", async () => {
    const throws = () => {
      throw new Error("not read");
    };
    const h = await draw({ reducedMotion: { current: throws, subscribe: throws } });
    expect(rules()).toEqual([SCREEN_CSS]);
    expect(await slides(h)).toBe(true);
  });

  it("draws the same with a theme on, and asks nothing of it", async () => {
    const plain = (await draw()).shelfOf("a").outerHTML;
    await home?.close();
    const theme = answer(true);
    const current = vi.spyOn(theme.port, "current");
    const h = await draw({ theme: theme.port });
    expect(h.shelfOf("a").outerHTML).toBe(plain);
    expect(rules()).toEqual([SCREEN_CSS]);
    expect(current).not.toHaveBeenCalled();
    expect(theme.heard.size).toBe(0);
  });
});
