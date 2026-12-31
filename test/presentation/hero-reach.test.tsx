// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { byName, drawHome, games } from "../support/rows";
import type { Doc } from "../../src/settings/values";

const plain = (fields: Doc = {}): Doc => ({
  enabled: true,
  hideRecents: true,
  shelves: [byName("a", fields), byName("b", { heroEnabled: true })],
});

let open: { close(): Promise<void> }[] = [];
async function draw(fields: Doc) {
  const h = await drawHome(fields, { apps: games(4) });
  open.push(h);
  return h;
}

// The page scrolls the Home in its body, the first row `shelfTop` down in a window of `screen`; a
// box marked as drawn behind the Home covers the whole window.
let screen = { width: 1280, height: 800 };
let shelfTop = 131;
function laidOut(this: Element) {
  const box = (top: number, height: number) =>
    ({
      top,
      height,
      bottom: top + height,
      left: 0,
      right: screen.width,
      width: screen.width,
    }) as DOMRect;
  if (this === document.body) return box(0, screen.height);
  if (this.hasAttribute("data-behind")) return box(0, screen.height);
  if (this.matches('.ds-shelf[data-shelfid="a"]')) return box(shelfTop, 400);
  return box(0, 0);
}

// What the observers of the page heard, to tell them a change.
const heard: (() => void)[] = [];
const observed: Element[] = [];
class Observer {
  constructor(listener: () => void) {
    heard.push(listener);
  }
  observe(el: Element) {
    observed.push(el);
  }
  disconnect() {}
}

beforeEach(() => {
  screen = { width: 1280, height: 800 };
  shelfTop = 131;
  document.body.style.overflowY = "auto";
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(laidOut);
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("MutationObserver", Observer);
});

afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  heard.length = 0;
  observed.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.removeAttribute("style");
  for (const el of document.querySelectorAll("[data-behind]")) el.remove();
});

type Drawn = Awaited<ReturnType<typeof draw>>;
const boxOf = (h: Drawn, id: string) =>
  h.shelfOf(id).querySelector<HTMLElement>(".ds-hero-box") as HTMLElement;

function layerBehind(h: Drawn) {
  const layer = document.body.insertBefore(document.createElement("div"), h.container);
  layer.setAttribute("data-behind", "");
  return layer;
}

const tell = async () =>
  act(async () => {
    for (const listener of heard) listener();
  });

describe("the first row's art over a layer drawn behind the Home", () => {
  it("rises as always without such a layer", async () => {
    const h = await draw({ ...plain(), shelfHeroBackground: true });
    await tell();
    expect(boxOf(h, "a").className).toBe("ds-hero-box ds-hero-box--first");
    expect(boxOf(h, "a").getAttribute("style")).toBe(
      "--ds-hero-rise: 56px; --ds-hero-fade: 140px;",
    );
    expect(h.shelfOf("a").style.paddingTop).toBe("128px");
    expect(boxOf(h, "b").getAttribute("style")).toBe(
      "--ds-hero-rise: 170px; --ds-hero-fade: 140px;",
    );
  });

  it("rises to the top of the Home when the layer comes, and back when it goes", async () => {
    const h = await draw({ ...plain(), shelfHeroBackground: true });
    const layer = layerBehind(h);
    await tell();
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-rise")).toBe("131px");
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-fade")).toBe("140px");
    expect(h.shelfOf("a").style.paddingTop).toBe("128px");
    expect(boxOf(h, "b").style.getPropertyValue("--ds-hero-rise")).toBe("170px");
    layer.remove();
    await tell();
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-rise")).toBe("56px");
  });

  it("follows the art's box, so a change of the row's place is measured again", async () => {
    const h = await draw({ ...plain(), shelfHeroBackground: true });
    layerBehind(h);
    await tell();
    expect(observed).toContain(boxOf(h, "a"));
    expect(observed).toContain(h.shelfOf("a"));
    shelfTop = 300;
    await tell();
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-rise")).toBe("300px");
  });

  it("leaves the Home as it is without the first row's art or without plain hiding", async () => {
    const off = await draw(plain());
    layerBehind(off);
    await tell();
    expect(off.shelfOf("a").querySelector(".ds-hero-box")).toBeNull();
    expect(off.shelfOf("a").style.paddingTop).toBe("");

    const recents = await draw({ ...plain({ heroEnabled: true }), hideRecents: false });
    await tell();
    expect(boxOf(recents, "a").style.getPropertyValue("--ds-hero-rise")).toBe("140px");
  });
});

// Windows the Home is drawn in, in the page's own pixels, with where its first row starts: a wider
// screen, a narrow tall one, and the interface scaled up by half on the Deck's screen.
const SCREENS = [
  { name: "1920 × 1200", width: 1920, height: 1200, shelf: 196 },
  { name: "a narrow tall window, 800 × 1280", width: 800, height: 1280, shelf: 131 },
  { name: "1280 × 800 at 150 % scale", width: 853, height: 533, shelf: 87 },
] as const;

describe.each(SCREENS)("the first row's art on $name", ({ width, height, shelf }) => {
  beforeEach(() => {
    screen = { width, height };
    shelfTop = shelf;
  });

  it("rises as always without a layer behind the Home", async () => {
    const h = await draw({ ...plain(), shelfHeroBackground: true });
    await tell();
    expect(boxOf(h, "a").getAttribute("style")).toBe(
      "--ds-hero-rise: 56px; --ds-hero-fade: 140px;",
    );
    expect(h.shelfOf("a").style.paddingTop).toBe("128px");
    expect(boxOf(h, "b").style.getPropertyValue("--ds-hero-rise")).toBe("170px");
  });

  it("reaches the window's top over a layer behind the Home", async () => {
    const h = await draw({ ...plain(), shelfHeroBackground: true });
    layerBehind(h);
    await tell();
    // The art's box starts its rise above the row's top: there it meets the window's top.
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-rise")).toBe(`${shelf}px`);
    expect(boxOf(h, "a").style.getPropertyValue("--ds-hero-fade")).toBe("140px");
    expect(h.shelfOf("a").style.paddingTop).toBe("128px");
  });
});
