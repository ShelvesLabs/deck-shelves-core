// @vitest-environment jsdom
// The Home's list brings the row the focus comes into to its middle, keeps the first row under
// plain hiding at the top, and scrolls nothing while the focus moves between a row's own cards.
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, games } from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;

const ROW_GAP = 400;
const ROW_HEIGHT = 300;
let open: Home[] = [];
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.unstubAllGlobals();
});

// A list 800 px tall over rows 400 px apart, scrolling at once to where it is told.
function inList(h: Home, heightOf: (id: string) => number = () => ROW_HEIGHT) {
  const list = document.createElement("div");
  list.style.overflowY = "auto";
  h.container.before(list);
  list.append(h.container);
  let scrollTop = 0;
  const scrolls: number[] = [];
  const behaviors: (string | undefined)[] = [];
  Object.defineProperties(list, {
    scrollTop: { get: () => scrollTop, set: (v: number) => (scrollTop = v) },
    clientHeight: { value: 800 },
    scrollHeight: { value: 3000 },
  });
  list.getBoundingClientRect = () => ({ top: 0, height: 800 }) as DOMRect;
  list.scrollTo = ((options: ScrollToOptions) => {
    scrollTop = options.top ?? scrollTop;
    scrolls.push(scrollTop);
    behaviors.push(options.behavior);
  }) as typeof list.scrollTo;
  for (const [index, row] of Array.from(
    h.container.querySelectorAll<HTMLElement>(".ds-shelf"),
  ).entries()) {
    const id = row.getAttribute("data-shelfid") ?? "";
    row.getBoundingClientRect = () =>
      ({ top: index * ROW_GAP + 50 - scrollTop, height: heightOf(id) }) as DOMRect;
  }
  return {
    scrolls,
    behaviors,
    start: (top: number) => {
      scrollTop = top;
    },
  };
}

async function settle(h: Home) {
  await act(async () => {
    await h.env.advance(0);
    await h.env.advance(300);
  });
}

// The focus goes from one card to another, as the client moves it.
async function move(h: Home, from: Element | undefined, to: Element) {
  await act(async () => {
    from?.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to }));
    to.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  await settle(h);
}

async function draw(fields: Doc, ports = {}) {
  const h = await drawHome(fields, { apps: games(14), ports });
  open.push(h);
  return h;
}

const home = (more: Doc = {}): Doc => ({
  enabled: true,
  shelves: [byName("a"), byName("b"), byName("c")],
  ...more,
});

describe("rows in the middle of the Home", () => {
  it("come there smoothly, or at once while the place or the browser asks for less motion", async () => {
    let place: boolean | undefined;
    let browser = false;
    vi.stubGlobal("matchMedia", () => ({ matches: browser }));
    const reducedMotion = { current: () => place, subscribe: () => () => {} };
    const h = await draw(home(), { appearance: { reducedMotion } });
    const list = inList(h);
    const [a, b] = ["a", "b"].map((id) => h.cards(id)[0] as HTMLElement);
    await move(h, a, b as HTMLElement);
    place = true;
    await move(h, b, a as HTMLElement);
    place = false;
    browser = true;
    await move(h, a, b as HTMLElement);
    browser = false;
    await move(h, b, a as HTMLElement);
    expect(list.scrolls).toEqual([200, 0, 200, 0]);
    expect(list.behaviors).toEqual(["smooth", "instant", "instant", "smooth"]);
  });

  it("bring the row the focus comes into to the middle, going down and up", async () => {
    const h = await draw(home());
    const list = inList(h);
    const [a, b, c] = ["a", "b", "c"].map((id) => h.cards(id)[0] as HTMLElement);
    await move(h, undefined, a as HTMLElement);
    await move(h, a, b as HTMLElement);
    await move(h, b, c as HTMLElement);
    await move(h, c, b as HTMLElement);
    expect(list.scrolls).toEqual([200, 600, 200]);
  });

  it("bring a row taller than the list to its end, where its cards are", async () => {
    const h = await draw(home({ globalFullPageShelf: true, globalHeroEnabled: true }));
    const list = inList(h, (id) => (id === "b" ? 1000 : ROW_HEIGHT));
    const cards = h.cards("b");
    await move(h, h.cards("a")[0], cards[0] as HTMLElement);
    await move(h, cards[0], cards[1] as HTMLElement);
    expect(list.scrolls).toEqual([650]);
  });

  it("keep the first row under plain hiding at the top", async () => {
    const h = await draw(home({ hideRecents: true }));
    const list = inList(h);
    list.start(600);
    await move(h, undefined, h.cards("a")[0] as HTMLElement);
    expect(list.scrolls).toEqual([0]);
  });

  it("scroll nothing more over eight moves between a row's own cards, on a full page too", async () => {
    for (const fullPage of [false, true]) {
      // The row's box grows and shrinks with the card it shows, as a row with art does.
      let tall = false;
      const h = await draw(home({ globalFullPageShelf: fullPage, globalHeroEnabled: fullPage }));
      const list = inList(h, (id) => (id === "b" && tall ? ROW_HEIGHT + 100 : ROW_HEIGHT));
      const cards = h.cards("b");
      await move(h, h.cards("a")[0], cards[0] as HTMLElement);
      for (let at = 1; at <= 8; at++) {
        tall = !tall;
        await move(h, cards[at - 1], cards[at] as HTMLElement);
        // The client can tell the same focus twice.
        await move(h, undefined, cards[at] as HTMLElement);
      }
      expect(list.scrolls).toEqual([200]);
    }
  });
});
