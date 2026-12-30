// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  chosenItem,
  type HeroItem,
  heroLook,
  heroRoom,
  heroShows,
  labelOffset,
  rowRoom,
} from "../../src/presentation/shelf/hero";
import { rowLook } from "../../src/presentation/shelf/look";
import { byName, drawHome, games } from "../support/rows";
import type { Doc } from "../../src/settings/values";

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
let open: { close(): Promise<void> }[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, options);
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

const lookOf = (shelf: Doc, doc: Doc, first = false) =>
  heroLook(shelf, doc, rowLook(shelf, doc), first);

describe("which shelves have the hero", () => {
  it("draws art with the shelf's switch, the global one, or the first row's under plain hiding", () => {
    expect(lookOf({ heroEnabled: true }, {}).art).toBe(true);
    expect(lookOf({}, { globalHeroEnabled: true }).art).toBe(true);
    expect(lookOf({}, { shelfHeroBackground: true }, true).art).toBe(true);
    expect(lookOf({}, { shelfHeroBackground: true }).art).toBe(false);
    expect(lookOf({}, {}, true).art).toBe(false);
  });

  it("keeps art only for the first row in light mode, switch or not", () => {
    const light = { lightModeEnabled: true, globalHeroEnabled: true };
    expect(lookOf({ heroEnabled: true }, light).art).toBe(false);
    expect(lookOf({}, light, true).art).toBe(true);
  });

  it("draws for the label, the logo or the description in the column alone", () => {
    expect(heroShows(lookOf({ gameInfoAbove: true }, {}))).toBe(true);
    expect(heroShows(lookOf({ enableLogo: true }, {}))).toBe(true);
    expect(heroShows(lookOf({}, {}))).toBe(false);
  });
});

describe("the hero's measures", () => {
  it("puts the label with its card, inside the shelf", () => {
    const card = { left: 400, width: 188 };
    expect(labelOffset("left", card, 120, 1280)).toBe(400);
    expect(labelOffset("center", card, 120, 1280)).toBe(434);
    expect(labelOffset("right", card, 120, 1280)).toBe(468);
    expect(labelOffset("left", { left: 1250, width: 188 }, 120, 1280)).toBe(1160);
    expect(labelOffset("right", { left: -50, width: 60 }, 120, 1280)).toBe(0);
    expect(labelOffset("center", card, 1400, 1280)).toBe(0);
  });

  it("makes room above the cards for the label and the logo, and under them for a logo below", () => {
    expect(heroRoom(lookOf({ gameInfoAbove: true }, {}))).toEqual({ top: 50, bottom: 0 });
    const logo = lookOf({ enableLogo: true, logoSize: 100, logoTopOffset: 20 }, {});
    expect(heroRoom(logo).top).toBeCloseTo(130 + 6.4 + 2);
    const below = lookOf({ enableLogo: true }, { globalLogoBelowShelf: true });
    expect(heroRoom(below)).toEqual({ top: 0, bottom: 130 + 6.4 + 2 });
    expect(heroRoom(lookOf({ enableLogo: true, fullPageShelf: true }, {}))).toEqual({
      top: 0,
      bottom: 0,
    });
  });

  it("opens a band above the first row's cards under plain hiding with art, in place of no room", () => {
    const art = { shelfHeroBackground: true };
    expect(rowRoom(lookOf({}, art, true), true)).toEqual({ top: 128, bottom: 0 });
    expect(rowRoom(lookOf({ fullPageShelf: true }, art, true), true).top).toBe(128);
    expect(rowRoom(lookOf({ gameInfoAbove: true }, art, true), true).top).toBe(50);
    expect(rowRoom(lookOf({ gameInfoAbove: true }, {}, true), true).top).toBe(50);
    expect(rowRoom(lookOf({ heroEnabled: true }, {}), false).top).toBe(0);
  });

  it("chooses the focused card, then the last chosen, then the first game", () => {
    const items: HeroItem[] = [
      { kind: "decoration", key: "d", card: {} },
      { kind: "game", key: "g1", app: { appId: 1, name: "One" } },
      { kind: "game", key: "g2", app: { appId: 2, name: "Two" } },
      { kind: "other", key: "more" },
    ];
    expect(chosenItem(items, undefined, undefined)?.key).toBe("g1");
    expect(chosenItem(items, "g2", "g1")?.key).toBe("g2");
    expect(chosenItem(items, undefined, "g2")?.key).toBe("g2");
    expect(chosenItem(items, undefined, "gone")?.key).toBe("g1");
  });
});

describe("the hero on the Home", () => {
  const heroOf = (h: Awaited<ReturnType<typeof drawHome>>, id: string) =>
    h.shelfOf(id).querySelector<HTMLElement>(".ds-hero-box");

  it("shows the first game's art before any focus, once it loads, and fades out when it fails", async () => {
    const h = await draw(home(byName("a", { heroEnabled: true })), { apps: games(4) });
    const box = heroOf(h, "a");
    expect(box).not.toBeNull();
    const img = box?.querySelector<HTMLImageElement>("img");
    expect(img?.getAttribute("src")).toBe("art:101/hero");
    expect(box?.dataset.dsHeroShown).toBeUndefined();
    Object.defineProperty(img, "naturalWidth", { value: 1920 });
    Object.defineProperty(img, "naturalHeight", { value: 620 });
    await act(async () => img?.dispatchEvent(new Event("load")));
    expect(box?.dataset.dsHeroShown).toBe("true");
    expect(box?.querySelector(".ds-hero-art--front img")?.getAttribute("src")).toBe("art:101/hero");

    const failing = await draw(home(byName("b", { heroEnabled: true })), { apps: games(4) });
    const broken = heroOf(failing, "b")?.querySelector<HTMLImageElement>("img");
    await act(async () => broken?.dispatchEvent(new Event("error")));
    expect(heroOf(failing, "b")?.dataset.dsHeroShown).toBeUndefined();
    expect(heroOf(failing, "b")?.querySelector("img")).toBeNull();
    // The library tells the game changed with the same address: the one that failed is not tried
    // again.
    await act(async () => failing.env.advance(600));
    await act(async () => failing.library.change([101]));
    await failing.flush();
    expect(heroOf(failing, "b")?.querySelector("img")).toBeNull();
  });

  it("loads the user's new image over the one on show once the game's art changes", async () => {
    let own = false;
    const art = async (appId: number) => ({
      portrait: [],
      header: [],
      logo: [],
      icon: [],
      hero: [...(own ? [`own:${appId}/hero`] : []), `art:${appId}/hero`],
    });
    const h = await draw(home(byName("a", { heroEnabled: true })), { apps: games(4), art });
    const img = heroOf(h, "a")?.querySelector<HTMLImageElement>("img") as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 1920 });
    Object.defineProperty(img, "naturalHeight", { value: 620 });
    await act(async () => img.dispatchEvent(new Event("load")));
    expect(heroOf(h, "a")?.dataset.dsHeroShown).toBe("true");
    own = true;
    await act(async () => h.env.advance(600));
    await act(async () => h.library.change([101]));
    await h.flush();
    const srcs = [...(heroOf(h, "a")?.querySelectorAll("img") ?? [])].map((i) =>
      i.getAttribute("src"),
    );
    expect(srcs).toEqual(expect.arrayContaining(["art:101/hero", "own:101/hero"]));
  });

  it("shows each image on its own over 0.06 s once it loads, inside its art place's crossfade", async () => {
    const h = await draw(home(byName("a", { heroEnabled: true })), { apps: games(4) });
    const img = heroOf(h, "a")?.querySelector<HTMLImageElement>("img") as HTMLImageElement;
    expect([getComputedStyle(img).opacity, getComputedStyle(img).transition]).toEqual([
      "0",
      "opacity 0.06s",
    ]);
    expect(getComputedStyle(img.parentElement as HTMLElement).transition).toContain("opacity 0.5s");
    Object.defineProperty(img, "naturalWidth", { value: 1920 });
    Object.defineProperty(img, "naturalHeight", { value: 620 });
    await act(async () => img.dispatchEvent(new Event("load")));
    expect(getComputedStyle(img).opacity).toBe("1");
    expect(img.parentElement?.classList.contains("ds-hero-art--front")).toBe(true);
  });

  it("asks for the description at once and every 400 ms until it comes, for 6 s at most", async () => {
    const look = { enableLogo: true, enableDescription: true, descriptionBelowLogo: true };
    let ready = false;
    const descriptions = async (appId: number) => (ready ? { short: `About ${appId}` } : {});
    const h = await draw(home(byName("a", look)), { apps: games(2), descriptions });
    const text = () => h.shelfOf("a").querySelector(".ds-hero-description")?.textContent;
    await act(async () => h.env.advance(300));
    ready = true;
    await act(async () => h.env.advance(99));
    expect(text()).toBeUndefined();
    await act(async () => h.env.advance(1));
    await h.flush();
    expect(text()).toBe("About 101");

    ready = false;
    const late = await draw(home(byName("b", look)), { apps: games(2), descriptions });
    await act(async () => late.env.advance(6_000));
    ready = true;
    await act(async () => late.env.advance(1_000));
    await late.flush();
    expect(late.shelfOf("b").querySelector(".ds-hero-description")).toBeNull();
  });

  it("puts the label 40 px from the left and 310 px above the shelf's end until it is measured", async () => {
    const h = await draw(home(byName("a", { gameInfoAbove: true })), { apps: games(4) });
    const label = h.shelfOf("a").querySelector<HTMLElement>(".ds-hero-label") as HTMLElement;
    expect(label.dataset.dsPlaced).toBe("true");
    expect(getComputedStyle(label).bottom).not.toBe("310px");
    // A label the shelf has not measured yet, as the stylesheet places it.
    const unmeasured = h.shelfOf("a").appendChild(document.createElement("div"));
    unmeasured.className = "ds-hero-label";
    const at = getComputedStyle(unmeasured);
    expect([at.left, at.bottom]).toEqual(["40px", "310px"]);
  });

  it("labels the chosen card from its data, following the focus", async () => {
    const h = await draw(home(byName("a", { gameInfoAbove: true })), { apps: games(4) });
    const name = () => h.shelfOf("a").querySelector(".ds-hero-label__name")?.textContent;
    const status = () => h.shelfOf("a").querySelector(".ds-hero-label__status")?.textContent;
    expect(name()).toBe("Game 01");
    expect(status()).toBe("Not played yet");
    await act(async () => {
      h.card("a", 103).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await h.flush();
    expect(name()).toBe("Game 03");
    expect(h.shelfOf("a").querySelector(".ds-hero-box")).toBeNull();
  });

  it("keeps what it shows while a game runs, and chooses again when it ends", async () => {
    const h = await draw(home(byName("a", { gameInfoAbove: true })), { apps: games(4) });
    const name = () => h.shelfOf("a").querySelector(".ds-hero-label__name")?.textContent;
    await h.setReadings({ gameRunning: true });
    await act(async () => {
      h.card("a", 102).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await h.flush();
    expect(name()).toBe("Game 01");
    await h.setReadings({ gameRunning: false });
    await h.flush();
    expect(name()).toBe("Game 02");
  });

  it("stops the zoom after a minute without input, and starts it with a press", async () => {
    const h = await draw(home(byName("a", { heroEnabled: true })), { apps: games(2) });
    const root = h.container.querySelector<HTMLElement>(".deck-shelves-root");
    await act(async () => h.env.advance(60_000));
    expect(root?.dataset.dsIdle).toBe("true");
    await act(async () => {
      root?.ownerDocument.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    });
    expect(root?.dataset.dsIdle).toBeUndefined();
  });
});

describe("one art behind the whole Home", () => {
  const single = (...shelves: Doc[]): Doc => ({ ...home(...shelves), globalSingleHero: true });
  const loaded = async (img: HTMLImageElement) => {
    Object.defineProperty(img, "naturalWidth", { value: 1920 });
    Object.defineProperty(img, "naturalHeight", { value: 620 });
    await act(async () => img.dispatchEvent(new Event("load")));
  };

  it("takes the place of every shelf's own art", () => {
    expect(lookOf({ heroEnabled: true }, { globalSingleHero: true }).art).toBe(false);
    expect(lookOf({}, { shelfHeroBackground: true, globalSingleHero: true }, true).art).toBe(false);
    expect(lookOf({ enableLogo: true }, { globalSingleHero: true }).logo).toBe(true);
  });

  it("shows the focused game's art, keeps it past a non-game card, none when off", async () => {
    const h = await draw(single(byName("a", { heroEnabled: true }), byName("b")), {
      apps: games(4),
    });
    const backdrop = h.container.querySelector<HTMLElement>(".ds-backdrop");
    expect(h.shelfOf("a").querySelector(".ds-hero-box")).toBeNull();
    expect(backdrop?.querySelector("img")).toBeNull();
    await act(async () => {
      h.card("b", 102).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await h.flush();
    const img = backdrop?.querySelector<HTMLImageElement>("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("art:102/hero");
    await loaded(img);
    expect(backdrop?.dataset.dsShown).toBe("true");
    await act(async () => {
      h.shelfOf("a").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(backdrop?.querySelector(".ds-hero-art--front img")?.getAttribute("src")).toBe(
      "art:102/hero",
    );

    const plain = await draw(home(byName("a", { heroEnabled: true })), { apps: games(4) });
    expect(plain.container.querySelector(".ds-backdrop")).toBeNull();
  });
});
