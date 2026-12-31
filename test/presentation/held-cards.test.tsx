// @vitest-environment jsdom
// The cards a row keeps mounted wherever it is scrolled: the one with its menu open on the Home,
// and the one the user is moving in the editor's preview.
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../i18n/en-US.json";
import { shelfCss } from "../../src/presentation/shelf/styles";
import { editShelf } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { byName, drawHome, games, pressOn } from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;

let open: Home[] = [];
async function draw(ports = {}) {
  const shelves = [byName("a", { limit: 40 }), byName("b", { limit: 40 })];
  const h = await drawHome({ enabled: true, shelves }, { apps: games(40), ports });
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.restoreAllMocks();
});

const tell = (el: Element, event: "focusin" | "focusout") =>
  act(async () => el.dispatchEvent(new FocusEvent(event, { bubbles: true })));

async function scrollTo(row: Element, left: number) {
  await act(async () => {
    row.scrollLeft = left;
    row.dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 50));
  });
}
const scroller = (h: Home, id: string) => h.shelfOf(id).querySelector(".ds-row-scroll") as Element;
const drawn = (h: Home, id: string) => h.cards(id).map((el) => Number(el.dataset.appid));

// The menu of a card opened, which takes the focus out of the row.
async function openMenu(h: Home, appId: number) {
  await scrollTo(scroller(h, "a"), 0);
  const card = h.card("a", appId);
  await tell(card, "focusin");
  await h.press(card, "START");
  await tell(card, "focusout");
}

describe("the card whose menu is open", () => {
  it("stays mounted with the card on each side as its row scrolls away", async () => {
    const h = await draw();
    await openMenu(h, 105);
    await scrollTo(scroller(h, "a"), 30 * 146);
    expect(drawn(h, "a").slice(0, 4)).toEqual([104, 105, 106, 125]);
    expect(h.shelfOf("a").querySelectorAll(".ds-card-box")).toHaveLength(40);
  });

  it("is let go once the focus is back on a card of any row", async () => {
    const h = await draw();
    await openMenu(h, 105);
    await tell(h.card("b", 101), "focusin");
    await scrollTo(scroller(h, "a"), 30 * 146);
    expect(drawn(h, "a")[0]).toBe(125);
  });

  it("is let go for the card another menu opens for", async () => {
    const h = await draw();
    await openMenu(h, 105);
    await act(async () => pressOn(h.card("b", 103), "START"));
    await scrollTo(scroller(h, "a"), 30 * 146);
    await scrollTo(scroller(h, "b"), 30 * 146);
    expect(drawn(h, "a")[0]).toBe(125);
    expect(drawn(h, "b").slice(0, 4)).toEqual([102, 103, 104, 125]);
  });

  it("is let go when the core's own menu closes", async () => {
    const h = await draw({ appMenu: undefined });
    await openMenu(h, 105);
    await scrollTo(scroller(h, "a"), 30 * 146);
    expect(drawn(h, "a")[0]).toBe(104);
    const items = () => Array.from(h.container.querySelectorAll('[role="menuitem"]'));
    await h.press(items().find((item) => item.textContent === english.cancel) as Element, "OK");
    expect(items()).toEqual([]);
    await scrollTo(scroller(h, "a"), 29 * 146);
    expect(drawn(h, "a")[0]).toBe(124);
  });
});

const filter = { condition: { filter: "installed" }, sort: "manual" };
const byHand = () =>
  editShelf(byName("a", { limit: 40, source: { type: "filter", filter } }), {
    library: fakeLibrary(games(40)),
  });

type Editor = Awaited<ReturnType<typeof byHand>>;
const cardIn = (p: Editor, appId: number) =>
  p.dialog().querySelector(`.ds-editor-preview .ds-card[data-appid="${appId}"]`) as Element;
const rowIn = (p: Editor) =>
  p.dialog().querySelector(".ds-editor-preview .ds-row-scroll") as Element;

// A press of A, which grabs the card or lets it go, well after the press before it.
let pressed = 0;
async function grab(p: Editor, appId: number) {
  pressed += 1_000;
  vi.spyOn(Date, "now").mockReturnValue(pressed);
  await act(async () =>
    cardIn(p, appId).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
}

describe("the card grabbed in the preview", () => {
  it("stays mounted with the card on each side until it is let go", async () => {
    const p = await byHand();
    await grab(p, 103);
    await tell(cardIn(p, 103), "focusout");
    await scrollTo(rowIn(p), 35 * 86);
    expect(p.cards().slice(0, 4)).toEqual([102, 103, 104, 130]);
    await grab(p, 103);
    await tell(cardIn(p, 103), "focusout");
    await scrollTo(rowIn(p), 34 * 86);
    expect(p.cards()[0]).toBe(129);
  });

  it("does not let go of the card that has the focus", async () => {
    const p = await byHand();
    await grab(p, 103);
    await tell(cardIn(p, 109), "focusin");
    await scrollTo(rowIn(p), 35 * 86);
    expect(p.cards().slice(0, 7)).toEqual([102, 103, 104, 108, 109, 110, 130]);
  });
});

// What the shelves' stylesheet declares for a selector, however the rule is written.
function declared(selector: string) {
  const style = document.head.appendChild(document.createElement("style"));
  style.textContent = shelfCss;
  const rules = [...(style.sheet?.cssRules ?? [])];
  style.remove();
  const rule = rules.find((r) => r instanceof CSSStyleRule && r.selectorText === selector);
  return (rule as CSSStyleRule | undefined)?.style;
}

describe("the editor's preview at its scale", () => {
  it("shrinks its badges with its cards and keeps only a gap at its sides", async () => {
    const p = await byHand();
    const shelf = rowIn(p).closest(".ds-shelf") as HTMLElement;
    expect(shelf.style.getPropertyValue("--ds-card-scale")).toBe("0.582");
    const band = declared(".ds-editor-preview .ds-new-badge-band");
    expect(band?.getPropertyValue("transform")).toBe("scale(var(--ds-card-scale, 1))");
    expect(band?.getPropertyValue("transform-origin")).toBe("50% 0px");
    expect(
      declared(".ds-editor-preview .ds-row-scroll")?.getPropertyValue("padding-inline-start"),
    ).toBe("var(--ds-card-gap, 12px)");
    expect(declared(".ds-editor-preview .ds-row-end")?.getPropertyValue("min-width")).toBe(
      "var(--ds-card-gap, 12px)",
    );
    await p.close();
  });
});
