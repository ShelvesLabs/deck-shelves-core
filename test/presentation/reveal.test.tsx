// @vitest-environment jsdom
// A card is drawn before its focus is asked, so a place finds it however far its row scrolled.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { AppMenuContext, AppMenuEntry } from "../../src/ports";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, games } from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;

const FAR = 140;
const forty = (fields: Doc = {}): Doc => ({
  enabled: true,
  sideNavEnabled: true,
  shelves: [byName("a", { limit: 40 })],
  ...fields,
});

let open: Home[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, { apps: games(40), overlay: true, ...options });
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

const scroller = (h: Home) => h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
const drawn = (h: Home, appId: number) =>
  h.shelfOf("a").querySelector(`.ds-card[data-appid="${appId}"]`) !== null;

// The row scrolled so its window starts at the card, as moving along it does.
async function scrollTo(h: Home, appId: number, slot = 146) {
  await act(async () => {
    scroller(h).scrollLeft = (appId - 101) * slot;
    scroller(h).dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 50));
  });
}

const focusIn = (card: Element) =>
  act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
// The focus goes out of the row's cards, as when an overlay takes it.
const focusOut = (card: Element) =>
  act(async () => card.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

// The far card took the focus and lost it, then the row scrolled back to its start.
async function focusFarAndLeave(h: Home, slot = 146) {
  await scrollTo(h, FAR, slot);
  await focusIn(h.card("a", FAR));
  await focusOut(h.card("a", FAR));
  await scrollTo(h, 101);
  expect(drawn(h, FAR)).toBe(false);
  h.calls.length = 0;
}

describe("a focus request on a card", () => {
  it("draws the last card again when the Home is built again", async () => {
    const h = await draw(forty());
    await focusFarAndLeave(h);
    await h.rebuild();
    await h.flush();
    expect(drawn(h, FAR)).toBe(true);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("draws the remembered card again when the shelf nav closes", async () => {
    const h = await draw(forty());
    await scrollTo(h, FAR);
    const card = h.card("a", FAR);
    await focusIn(card);
    await h.press(card, "BUMPER_LEFT");
    await h.press(card, "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(1);
    await focusOut(card);
    await scrollTo(h, 101);
    expect(drawn(h, FAR)).toBe(false);
    h.calls.length = 0;
    await h.closeOverlay("back");
    expect(drawn(h, FAR)).toBe(true);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("centers a card that kept the focus as its row scrolled, drawn all along", async () => {
    const h = await draw(forty());
    await scrollTo(h, FAR);
    const card = h.card("a", FAR);
    await focusIn(card);
    await scrollTo(h, 101);
    expect(h.card("a", FAR)).toBe(card);
    h.calls.length = 0;
    await h.rebuild();
    await h.flush();
    expect(scroller(h).scrollLeft).toBe(39 * 146 - (1280 - 134) / 2);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("centers a card past featured ones where it sits in the row", async () => {
    const h = await draw(forty({ shelves: [byName("a", { limit: 40, highlightFirst: true })] }));
    await focusFarAndLeave(h);
    await h.rebuild();
    await h.flush();
    expect(scroller(h).scrollLeft).toBe(442 + 38 * 146 - (1280 - 134) / 2);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("draws a far card of a row of featured cards, centered by its own width", async () => {
    const h = await draw(forty({ shelves: [byName("a", { limit: 40, highlightAll: true })] }));
    await focusFarAndLeave(h, 442);
    await h.rebuild();
    await h.flush();
    expect(drawn(h, FAR)).toBe(true);
    expect(scroller(h).scrollLeft).toBe(39 * 442 - (1280 - 430) / 2);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("centers the card whose highlight it toggled before asking its focus again", async () => {
    const h = await draw(forty());
    await scrollTo(h, FAR);
    h.calls.length = 0;
    await h.press(h.card("a", FAR), "OPTIONS");
    expect(scroller(h).scrollLeft).toBe(39 * 146 - (1280 - 134) / 2);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });

  it("brings the card back at once, without the row's slide", async () => {
    const h = await draw(forty());
    await scrollTo(h, FAR);
    const asked: ScrollToOptions[] = [];
    scroller(h).scrollTo = ((options: ScrollToOptions) =>
      asked.push(options)) as typeof Element.prototype.scrollTo;
    await h.press(h.card("a", FAR), "OPTIONS");
    expect(asked).toEqual([{ left: 39 * 146 - (1280 - 134) / 2, behavior: "instant" }]);
  });

  it("draws the card again after an entry of its menu runs", async () => {
    let given: ((context: AppMenuContext) => readonly AppMenuEntry[]) | undefined;
    const appMenu = {
      entries(provider: (context: AppMenuContext) => readonly AppMenuEntry[]) {
        given = provider;
        return () => {};
      },
    };
    const h = await draw(forty(), { ports: { appMenu } });
    await scrollTo(h, FAR);
    const entries = given?.({ appId: FAR, card: { shelfId: "a", index: 39 } }) ?? [];
    await scrollTo(h, 101);
    h.calls.length = 0;
    await act(async () => entries.find((e) => e.id === "ds-card-highlight")?.onSelect?.());
    await h.flush();
    expect(drawn(h, FAR)).toBe(true);
    expect(h.calls).toContain(`focus a ${FAR}`);
  });
});
