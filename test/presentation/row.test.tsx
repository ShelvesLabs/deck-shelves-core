// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../i18n/en-US.json";
import { presentation } from "../../src/presentation/facade";
import { screenOf, Surface } from "../../src/presentation/screen";
import { ShelfRow } from "../../src/presentation/shelf/row";
import { shelfCss } from "../../src/presentation/shelf/styles";
import { liveTexts } from "../../src/presentation/texts";
import { byName, drawHome, focusProps, games } from "../support/rows";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;
const DAY = 86_400_000;
const NOW = Date.parse("2026-10-15T15:00:00Z");

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
const boxOf = (card: HTMLElement) => card.closest(".ds-card-box") as HTMLElement;
// A decoration and an end card read by their text, a game by its id, the row's end by its class.
function kindOf(placed: Element) {
  if (placed.classList.contains("ds-card--decoration")) return `deco:${placed.textContent}`;
  if (placed.classList.contains("ds-card--end")) return placed.textContent;
  return placed.getAttribute("data-appid") ?? placed.className;
}
let open: { close(): Promise<void> }[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, options);
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.unstubAllGlobals();
});

describe("the Home area", () => {
  it("mounts one area after the recents, ready once the document and the library are in", async () => {
    const h = await draw(home(byName("a"), byName("b")), { libraryLoaded: false });
    expect(h.areas()).toHaveLength(1);
    expect(h.areas()[0]?.ready).toBe(false);
    await act(async () => h.library.load());
    expect(h.areas()[0]?.ready).toBe(true);
    await h.flush();
    expect(
      [...h.container.querySelectorAll(".ds-shelf")].map((s) => s.getAttribute("data-shelfid")),
    ).toEqual(["a", "b"]);
  });

  it("mounts nothing without the Home port or in Safe Mode, and draws nothing while the plugin is off", async () => {
    expect((await draw(home(byName("a")), { noHome: true })).areas()).toHaveLength(0);
    expect((await draw(home(byName("a")), { safeMode: true })).areas()).toHaveLength(0);
    const off = await draw({ ...home(byName("a")), enabled: false });
    expect(off.container.querySelector(".ds-shelf")).toBeNull();
  });

  it("takes the area out at the teardown", async () => {
    const h = await drawHome(home(byName("a")));
    await h.close();
    expect(h.areas()[0]?.removed).toBe(true);
  });
});

describe("the row", () => {
  it("draws the library's games of the result in order, capped, with View more and the decorations", async () => {
    const apps = games(30);
    const h = await draw(
      home(
        byName("a", {
          limit: 10,
          syntheticCards: [
            { position: 0, text: "Start" },
            { position: 3, text: "Middle", link: { type: "app", value: "105" } },
          ],
        }),
      ),
      { apps },
    );
    const row = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    // Each card in its box, then the row's end.
    const placed = [...row.children].map((box) => box.firstElementChild ?? box);
    expect(placed.map(kindOf)).toEqual([
      "deco:Start",
      "101",
      "102",
      "deco:Middle",
      ...Array.from({ length: 8 }, (_, i) => String(103 + i)),
      t("view_more"),
      "ds-row-end",
    ]);
  });

  it("draws grey cards before the first result and nothing for an empty one or a shelf off", async () => {
    const h = await draw(
      home(
        byName("a"),
        byName("empty", {
          source: { type: "filter", filter: { condition: { filter: "favorite" } } },
        }),
      ),
    );
    expect(h.container.querySelector('.ds-shelf[data-shelfid="empty"]')).toBeNull();
    const off = await draw(home(byName("a", { enabled: false })));
    expect(off.container.querySelector(".ds-shelf")).toBeNull();
  });

  it("draws only the collapsed title of an empty shelf set to collapse when empty", async () => {
    const empty = { source: { type: "filter", filter: { condition: { filter: "favorite" } } } };
    const h = await draw(
      home(byName("a"), byName("kept", { ...empty, title: "Kept", autoCollapseWhenEmpty: true })),
    );
    const row = h.container.querySelector('.ds-shelf[data-shelfid="kept"]');
    expect(row?.textContent).toBe("+ Kept");
    expect(row?.querySelector(".ds-shelf-card")).toBeNull();
  });

  it("tells a shelf whose plugin source is not registered", async () => {
    const h = await draw(
      home(byName("ext", { source: { type: "external", sourceId: "other.plugin:games" } })),
    );
    expect(h.container.textContent).toContain(t("shelf_source_unavailable"));
  });

  it("draws a far row's grey cards until it comes near the view", async () => {
    const observed: Element[] = [];
    let heard: (entries: { isIntersecting: boolean; target: Element }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof heard) {
          heard = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const h = await draw(home(byName("a"), byName("b"), byName("c")));
    expect(h.container.querySelector('.ds-shelf--placeholder[data-shelfid="c"]')).not.toBeNull();
    expect(h.cards("a").length).toBeGreaterThan(0);
    const far = observed.find((el) => el.getAttribute("data-shelfid") === "c") as Element;
    await act(async () => heard([{ isIntersecting: true, target: far }]));
    expect(h.cards("c").length).toBeGreaterThan(0);
  });

  it("collapses on its title, keeps it on the device, and follows the collapse rule", async () => {
    const h = await draw(home(byName("a")));
    await act(async () => (h.shelfOf("a").querySelector(".ds-shelf-title") as HTMLElement).click());
    await h.flush();
    expect(h.shelfOf("a").querySelector(".ds-shelf-title")?.textContent).toBe("+ A");
    expect(h.cards("a")).toHaveLength(0);
    expect(await h.bindings.storage.read("collapsed-shelves-v1")).toEqual({ a: true });
    // The kit's clock stands on a Thursday.
    const ruled = await draw({
      ...home(byName("a", { autoCollapse: { rules: [{ kind: "dayOfWeek", days: [4] }] } })),
      autoCollapseEnabled: true,
    });
    expect(ruled.shelfOf("a").querySelector(".ds-shelf-title")?.textContent).toBe("+ A");
  });

  it("draws a smart shelf through the same row, 20 games at most without a limit", async () => {
    const smart = { id: "m", title: "M", enabled: true, mode: "random_pick" };
    const h = await draw(
      { ...home(byName("a")), smartShelvesEnabled: true, smartShelves: [smart] },
      { apps: games(40) },
    );
    const row = h.shelfOf("m");
    // Twenty games and the recipe's Refresh card, no View more.
    expect(row.querySelectorAll(".ds-row-scroll > :not(.ds-row-end)").length).toBe(21);
  });

  it("scrolls a focused card to the middle of its row", async () => {
    const h = await draw(home(byName("a")));
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    const card = h.card("a", 108);
    Object.defineProperties(scroller, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 3000 },
    });
    Object.defineProperties(boxOf(card), {
      offsetLeft: { value: 1100 },
      offsetWidth: { value: 134 },
    });
    await act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(scroller.scrollLeft).toBe(Math.round(1100 - (600 - 134) / 2));
  });

  it("moves the row with the focus at once, the ring landing where the card stays", async () => {
    const h = await draw(home(byName("a")));
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    const card = h.card("a", 108);
    Object.defineProperties(scroller, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 3000 },
    });
    Object.defineProperties(boxOf(card), {
      offsetLeft: { value: 1100 },
      offsetWidth: { value: 134 },
    });
    const asked: ScrollToOptions[] = [];
    scroller.scrollTo = ((options: ScrollToOptions) =>
      asked.push(options)) as typeof Element.prototype.scrollTo;
    await act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(asked).toEqual([{ left: Math.round(1100 - (600 - 134) / 2), behavior: "instant" }]);
  });

  it("finds a focused card by its own box, without reading the row's other cards", async () => {
    const h = await draw(home(byName("a")));
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    const card = h.card("a", 108);
    const boxes = scroller.children;
    let reads = 0;
    Object.defineProperties(scroller, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 3000 },
      children: {
        get() {
          reads += 1;
          return boxes;
        },
      },
    });
    Object.defineProperties(boxOf(card), {
      offsetLeft: { value: 1100 },
      offsetWidth: { value: 134 },
    });
    await act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(scroller.scrollLeft).toBe(Math.round(1100 - (600 - 134) / 2));
    expect(reads).toBe(0);
  });

  it("centers a decoration and an end card as it does a game's", async () => {
    const h = await draw(
      home(byName("a", { limit: 5, syntheticCards: [{ position: 0, text: "Start" }] })),
    );
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    Object.defineProperties(scroller, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 3000 },
    });
    const places = { ".ds-card--decoration": 700, ".ds-card--end": 1500 };
    for (const [selector, left] of Object.entries(places)) {
      const card = h.shelfOf("a").querySelector(selector) as HTMLElement;
      Object.defineProperties(boxOf(card), {
        offsetLeft: { value: left },
        offsetWidth: { value: 134 },
      });
      await act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
      expect(scroller.scrollLeft).toBe(Math.round(left - (600 - 134) / 2));
    }
  });

  it("keeps each card in a box of its own, straight in the row", async () => {
    const h = await draw(home(byName("a")));
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    const card = h.card("a", 101);
    expect(boxOf(card).parentElement).toBe(scroller);
    expect(boxOf(card).firstElementChild).toBe(card);
  });

  it("mounts only the card window and keeps the others as slots of their width", async () => {
    const h = await draw(home(byName("a", { limit: 50 })), { apps: games(50) });
    expect(h.cards("a")).toHaveLength(16);
    expect(h.shelfOf("a").querySelectorAll(".ds-card-slot")).toHaveLength(34);
  });

  it("keeps the reference load of 30 shelves and 17 smart shelves at 50 cards to its windows", async () => {
    const shelves = Array.from({ length: 30 }, (_, i) => byName(`s${i}`, { limit: 50 }));
    const smart = Array.from({ length: 17 }, (_, i) => ({
      id: `m${i}`,
      title: `M${i}`,
      enabled: true,
      mode: "random_pick",
      limit: 50,
    }));
    const h = await draw(
      { ...home(...shelves), smartShelvesEnabled: true, smartShelves: smart },
      { apps: games(60) },
    );
    const rows = h.container.querySelectorAll(".ds-shelf:not(.ds-shelf--placeholder)");
    const mounted = h.container.querySelectorAll(".ds-card[data-appid]").length;
    expect(rows.length).toBe(47);
    expect(mounted).toBeLessThanOrEqual(47 * 16);
    expect(h.container.querySelectorAll(".ds-card-slot").length).toBeGreaterThan(47 * 30);
  });

  it("takes the given measures with the native size matched, the given corner and class names", async () => {
    const appearance = {
      measures: { width: 150, height: 225, gap: 14 },
      radius: "6px",
      classes: { row: "native-row", title: "native-title", card: "native-card" },
    };
    const h = await draw({ ...home(byName("a")), globalMatchNativeSize: true }, { appearance });
    const style = h.shelfOf("a").getAttribute("style") ?? "";
    expect(style).toContain("--ds-card-w: 150px");
    expect(style).toContain("--ds-card-scale: 1.119");
    expect(style).toContain("--ds-card-radius: 6px");
    expect(h.shelfOf("a").classList.contains("native-row")).toBe(true);
    expect(h.cards("a")[0]?.classList.contains("native-card")).toBe(true);
    const plain = await draw(home(byName("a")), { appearance });
    expect(plain.shelfOf("a").getAttribute("style")).toContain("--ds-card-w: 134px");
    expect(plain.shelfOf("a").getAttribute("style")).toContain("--ds-card-scale: 1;");
    const none = await draw(home(byName("a")));
    expect(none.shelfOf("a").getAttribute("style")).not.toContain("--ds-card-radius");
    expect(none.cards("a")[0]?.className).toBe("sh-focusable ds-card");
  });
});

describe("the card that holds the focus", () => {
  const ids = (cards: Element[]) => cards.map((card) => Number(card.getAttribute("data-appid")));
  const firstSixteen = Array.from({ length: 16 }, (_, i) => 101 + i);

  // Fifty cards, the fortieth focused where the row was scrolled to it, then the row back at its
  // start.
  async function focusedFar() {
    const h = await draw(home(byName("a", { limit: 50 })), { apps: games(50) });
    const scroller = h.shelfOf("a").querySelector(".ds-row-scroll") as HTMLElement;
    const scrollTo = (index: number) =>
      act(async () => {
        scroller.scrollLeft = index * 146;
        scroller.dispatchEvent(new Event("scroll"));
        await new Promise((done) => setTimeout(done, 50));
      });
    await scrollTo(39);
    const card = h.card("a", 140);
    await act(async () => card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    await scrollTo(0);
    return { h, card, scrollTo };
  }

  it("stays mounted with the card on each side of it when the row scrolls away", async () => {
    const { h, card } = await focusedFar();
    expect(ids(h.cards("a"))).toEqual([...firstSixteen, 139, 140, 141]);
    expect(h.shelfOf("a").querySelectorAll(".ds-card-slot")).toHaveLength(31);
    expect(h.card("a", 140)).toBe(card);
  });

  it("stays held while the focus moves between the row's own cards", async () => {
    const { h, card, scrollTo } = await focusedFar();
    const beside = h.card("a", 141);
    await act(async () =>
      card.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: beside })),
    );
    await scrollTo(1);
    expect(ids(h.cards("a"))).toEqual([...firstSixteen, 117, 139, 140, 141]);
  });

  it("is let go at the row's next scroll once the focus leaves the row's cards", async () => {
    const { h, card, scrollTo } = await focusedFar();
    await act(async () => card.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(ids(h.cards("a"))).toEqual([...firstSixteen, 139, 140, 141]);
    await scrollTo(1);
    expect(ids(h.cards("a"))).toEqual([...firstSixteen, 117]);
  });
});

describe("the card's corner", () => {
  it("rounds the art with the card's corner, through every box between them", async () => {
    const h = await draw(home(byName("a")));
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = shelfCss;
    const rules = Array.from(style.sheet?.cssRules ?? []).filter(
      (rule): rule is CSSStyleRule => "selectorText" in rule,
    );
    const corner = (el: Element) =>
      rules.filter((rule) => el.matches(rule.selectorText) && rule.style.borderRadius).at(-1)?.style
        .borderRadius;
    const card = h.cards("a")[0] as HTMLElement;
    const boxes: string[] = [];
    for (let el = card.querySelector(".ds-card-art"); el && el !== card; el = el.parentElement)
      boxes.push(`${el.className} ${corner(el)}`);
    expect(boxes).toEqual(["ds-card-art inherit", "ds-card-frame inherit"]);
    expect(corner(card)).toBe("var(--ds-card-radius, var(--sh-corner, 0px))");
    style.remove();
  });
});

describe("the badges' letters", () => {
  const sheet = () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = shelfCss;
    const rules = Array.from(style.sheet?.cssRules ?? []) as CSSStyleRule[];
    style.remove();
    return rules;
  };

  it("draws the discount badges in small bold capitals", () => {
    const badge = sheet().find((rule) => rule.selectorText === ".ds-new-badge")?.style;
    expect([badge?.fontSize, badge?.fontWeight, badge?.lineHeight, badge?.padding]).toEqual([
      "10px",
      "700",
      "20px",
      "2px 12px",
    ]);
    expect(badge?.fontFamily).toBe("var(--sh-font, inherit)");
  });

  it("fills the badges as the client's new badge, a theme's highlight included", () => {
    const badge = sheet().find((rule) => rule.selectorText === ".ds-new-badge")?.style;
    expect(badge?.background).toBe(
      "var(--ds-new-badge-bg, var(--sh-new-badge-bg, var(--sh-accent)))",
    );
    expect(badge?.color).toBe("var(--ds-new-badge-color, var(--sh-text-on-accent, #fff))");
  });

  it("keeps a variable out of every font shorthand, where its fallback would drop the rule", () => {
    expect(shelfCss).not.toMatch(/\bfont:[^;]*var\(/);
  });
});

describe("the row's motion", () => {
  const row = () => /\.ds-row-scroll \{([^}]*)\}/.exec(shelfCss)?.[1] ?? "";

  it("moves without a slide of its own, so the focus never gets ahead of it", () => {
    expect(row()).not.toContain("scroll-behavior");
  });

  it("leaves the depth to each card's box, so a card grows from its own middle", () => {
    expect(row()).not.toContain("perspective");
    expect(shelfCss).toContain(
      ".ds-card-box { display: flex; flex-shrink: 0; align-self: flex-start; perspective: 300px; }",
    );
    expect(shelfCss).not.toContain("perspective-origin");
  });

  it("brings the focused card's box over its neighbours", () => {
    expect(shelfCss).toContain(
      ".ds-card-box:has(> .ds-card:focus, > .ds-card.sh-focus, > .ds-card:hover) { z-index: 12; }",
    );
  });
});

describe("the row still loading", () => {
  it("gives its grey cards the measures and the corner of the row's cards", async () => {
    const appearance = { measures: { width: 150, height: 225, gap: 14 }, radius: "6px" };
    const h = await draw({ ...home(byName("a")), globalMatchNativeSize: true }, { appearance });
    const facade = presentation(h.start, h.bindings);
    if (!facade) throw new Error("no facade");
    const screen = screenOf(facade, liveTexts(undefined), h.bindings.ui.components);
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    await act(async () =>
      root.render(
        <Surface screen={screen} surface="modal">
          <ShelfRow shelf={byName("b")} smart={false} result={undefined} />
        </Surface>,
      ),
    );
    const style = box.querySelector(".ds-shelf--placeholder")?.getAttribute("style") ?? "";
    expect(style).toContain("--ds-card-w: 150px");
    expect(style).toContain("--ds-card-radius: 6px");
    await act(async () => root.unmount());
    box.remove();
  });

  it("draws its grey cards for a result still loading with no cards, then the cards", async () => {
    const h = await draw(home(byName("a")));
    const facade = presentation(h.start, h.bindings);
    if (!facade) throw new Error("no facade");
    const screen = screenOf(facade, liveTexts(undefined), h.bindings.ui.components);
    const result = await settled(h.env, facade.preview(byName("b", { limit: 4 })));
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    const row = (shown: typeof result) => (
      <Surface screen={screen} surface="modal">
        <ShelfRow shelf={byName("b", { limit: 4 })} smart={false} result={shown} />
      </Surface>
    );
    await act(async () => root.render(row({ ...result, state: "loading", ids: [] })));
    expect(box.querySelector(".ds-shelf--placeholder")).not.toBeNull();
    expect(box.querySelectorAll(".ds-card[data-appid]")).toHaveLength(0);
    await act(async () => root.render(row(result)));
    await h.flush();
    expect(box.querySelector(".ds-shelf--placeholder")).toBeNull();
    expect(box.querySelectorAll(".ds-card[data-appid]")).toHaveLength(4);
    await act(async () => root.unmount());
    box.remove();
  });
});

// jsdom decodes no image: a load gets a width, as a real image has.
async function load(img: HTMLImageElement | null | undefined) {
  if (!img) return;
  Object.defineProperty(img, "naturalWidth", { value: 300, configurable: true });
  await act(async () => img.dispatchEvent(new Event("load")));
}

describe("the game card", () => {
  it("shows the status line, the new badge, the rating and the friends as 3.4.2 does", async () => {
    const apps = games(
      6,
      (i) =>
        [
          { playtimeMinutes: 210, deckCompatibility: "verified" },
          { installed: false, deckCompatibility: "playable" },
          { updatePending: true, deckCompatibility: "unsupported" },
          { added: NOW - 2 * DAY, deckCompatibility: "unknown" },
          { kind: "shortcut", deckCompatibility: "verified" },
          { machineCompatibility: "playable", deckCompatibility: "verified" },
        ][i] ?? {},
    );
    const everyGame = {
      type: "filter",
      filter: { condition: { filter: "hidden", options: { mode: "exclude" } } },
    };
    const shelf = byName("a", { friendsPlayingOverlay: true, source: everyGame });
    const h = await draw(
      { ...home(shelf), globalHideNonSteamBadge: true },
      {
        apps,
        friends: { 104: [{ avatar: "a:1" }, { avatar: "a:2" }] },
      },
    );
    const text = (id: number) => h.card("a", id).querySelector(".ds-card-status")?.textContent;
    expect([text(101), text(102), text(103)]).toEqual([
      "Playtime: 3,5 h",
      t("status_not_installed"),
      t("status_no_playtime"),
    ]);
    expect(text(104)).toBe("2 friends playing");
    expect(h.card("a", 104).querySelectorAll(".ds-friend-avatar")).toHaveLength(2);
    expect(h.card("a", 104).textContent).toContain(t("badge_new"));
    expect(h.card("a", 101).textContent).not.toContain(t("badge_new"));
    const compat = (id: number) => h.card("a", id).querySelector(".ds-compat")?.className;
    expect([101, 102, 103, 104, 105, 106].map(compat)).toEqual([
      "ds-compat ds-compat-verified",
      "ds-compat ds-compat-playable",
      "ds-compat ds-compat-unsupported",
      undefined,
      undefined,
      "ds-compat ds-compat-verified",
    ]);
    expect(h.container.querySelector(".sh-new-badge")?.textContent).toBe(t("badge_new"));
    expect(h.container.querySelector(".ds-new-badge")).toBeNull();
    expect(h.container.textContent).not.toContain("% off");
    const machine = await draw(home(byName("a", { source: everyGame })), {
      apps,
      family: "machine",
    });
    expect(machine.card("a", 106).querySelector(".ds-compat")?.className).toBe(
      "ds-compat ds-compat-playable",
    );
    const desktop = await draw(home(byName("a", { source: everyGame })), {
      apps,
      system: "windows",
    });
    expect(desktop.card("a", 101).querySelector(".ds-compat")?.className).toBe(
      "ds-compat ds-compat--controller",
    );
    // Each verdict is a filled disc in its colour, which a theme can change.
    const sign = (id: number) => h.card("a", id).querySelector(".ds-compat-verdict path");
    for (const id of [101, 102, 103]) expect(sign(id)?.getAttribute("fill-rule")).toBe("evenodd");
    expect(new Set([101, 102, 103].map((id) => sign(id)?.getAttribute("d"))).size).toBe(3);
    expect(shelfCss).toContain("color: var(--ds-compat-verified, rgb(89, 191, 64))");
    expect(shelfCss).toContain("color: var(--ds-compat-playable, rgb(255, 200, 44))");
    expect(shelfCss).toContain("color: var(--ds-compat-unsupported, rgb(220, 222, 223))");
  });

  it("draws the client's own compatibility mark when the edition gives it, and its own once that throws", async () => {
    const ratings = ["verified", "playable", "unsupported"];
    const apps = games(3, (i) => ({ deckCompatibility: ratings[i] }));
    const everyGame = {
      type: "filter",
      filter: { condition: { filter: "hidden", options: { mode: "exclude" } } },
    };
    const shelf = home(byName("a", { source: everyGame }));
    const ClientMark = (props: { category: number; className: string }) => (
      <div className={`pill ${props.className}`} data-category={props.category} />
    );
    const h = await draw(shelf, { apps, appearance: { compatibilityMark: ClientMark } });
    const mark = (id: number) => h.card("a", id).querySelector(".ds-compat");
    expect(mark(101)?.className).toBe("ds-compat ds-compat--client ds-compat-verified");
    expect(mark(101)?.querySelector("svg")).toBeNull();
    const categories = [101, 102, 103].map((id) =>
      mark(id)?.querySelector(".pill.ds-compat-client")?.getAttribute("data-category"),
    );
    expect(categories).toEqual(["3", "2", "1"]);

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error("the client's mark");
    };
    const own = await draw(shelf, { apps, appearance: { compatibilityMark: Broken } });
    const drawn = own.card("a", 102).querySelector(".ds-compat");
    expect(drawn?.className).toBe("ds-compat ds-compat-playable");
    expect(drawn?.querySelectorAll("svg")).toHaveLength(2);
    // Either mark sits as the client's own row draws it: scaled with the card, fading in on focus.
    expect(shelfCss).toContain("transform: scale(var(--ds-card-scale, 1));");
    expect(shelfCss).toContain("transition: opacity 0.6s cubic-bezier(0, 0.73, 0.48, 1);");
    expect(shelfCss).toContain("color: var(--ds-compat-device, rgb(220, 222, 223));");
  });

  it("features a quarter of the games of a random shelf with random highlights, at the native size too", async () => {
    const shelf = {
      id: "s_abcc00fe",
      title: "Local",
      enabled: true,
      limit: 50,
      highlightRandom: true,
      source: {
        type: "filter",
        filter: {
          sort: "random",
          filterGroup: { mode: "and", items: [{ type: "installed", params: {} }] },
        },
      },
    };
    const h = await draw({ ...home(shelf), globalMatchNativeSize: true }, { apps: games(12) });
    const featured = h.container.querySelectorAll(".ds-card--featured, .ds-card-slot--featured");
    expect(featured).toHaveLength(3);
    // The picks the earlier line made for this shelf id and these games, whatever their order.
    for (const appId of [101, 102, 103])
      expect(h.card("s_abcc00fe", appId).classList.contains("ds-card--featured")).toBe(true);
  });

  it("walks the art chain and draws the name on a dark card when every address fails", async () => {
    const h = await draw(home(byName("a", { highlightFirst: true })));
    const first = h.card("a", 101).querySelector("img") as HTMLImageElement;
    expect(first.getAttribute("src")).toBe("art:101/header");
    const second = h.card("a", 102).querySelector("img") as HTMLImageElement;
    expect(second.getAttribute("src")).toBe("art:102/portrait");
    await act(async () => second.dispatchEvent(new Event("error")));
    expect(h.card("a", 102).querySelector("img")?.getAttribute("src")).toBe("art:102/hero");
    await act(async () => h.card("a", 102).querySelector("img")?.dispatchEvent(new Event("error")));
    expect(h.card("a", 102).classList.contains("ds-card--text")).toBe(true);
    expect(h.card("a", 102).querySelector(".ds-card-text")?.textContent).toBe("Game 02");
    expect(h.card("a", 101).classList.contains("ds-card--featured")).toBe(true);
  });

  it("asks a mounted card's art again at each library change, and keeps it shown until a new address loads", async () => {
    let revision = 1;
    let asked = 0;
    const h = await draw(home(byName("a")), {
      art: async (appId) => {
        asked += 1;
        const portrait = [`art:${appId}/portrait?${revision}`];
        return { portrait, header: [], hero: [], logo: [], icon: [] };
      },
    });
    const imgs = () => Array.from(h.card("a", 101).querySelectorAll("img"));
    const img = () => imgs()[0];
    expect(img()?.getAttribute("src")).toBe("art:101/portrait?1");
    await load(img());
    const before = asked;
    await act(async () => h.library.change([]));
    await h.flush();
    expect(asked).toBeGreaterThan(before);
    expect(img()?.getAttribute("data-ds-loaded")).toBe("true");
    revision = 2;
    await act(async () => h.library.change([]));
    await h.flush();
    expect(imgs().map((i) => [i.getAttribute("src"), i.getAttribute("data-ds-loaded")])).toEqual([
      ["art:101/portrait?1", "true"],
      ["art:101/portrait?2", null],
    ]);
    expect(h.card("a", 101).querySelector(".ds-card-shimmer")).toBeNull();
    await load(imgs()[1]);
    expect(imgs().map((i) => i.getAttribute("src"))).toEqual(["art:101/portrait?2"]);
    expect(img()?.getAttribute("data-ds-loaded")).toBe("true");
  });

  it("takes an empty answer as a failed address and moves on", async () => {
    const h = await draw(home(byName("a")));
    const img = () => h.card("a", 102).querySelector("img");
    await act(async () => img()?.dispatchEvent(new Event("load")));
    expect(img()?.getAttribute("src")).toBe("art:102/hero");
  });

  it("tries an address that did not load only once, across the library's changes", async () => {
    const tried: string[] = [];
    const h = await draw(home(byName("a")), {
      art: async (appId) => ({
        portrait: [`own:${appId}`, `art:${appId}`],
        header: [],
        hero: [],
        logo: [],
        icon: [],
      }),
    });
    const img = () => h.card("a", 101).querySelector("img");
    tried.push(img()?.getAttribute("src") ?? "");
    await act(async () => img()?.dispatchEvent(new Event("error")));
    tried.push(img()?.getAttribute("src") ?? "");
    await load(img());
    await act(async () => h.library.change([]));
    await h.flush();
    tried.push(img()?.getAttribute("src") ?? "");
    expect(tried).toEqual(["own:101", "art:101", "art:101"]);
    expect(img()?.getAttribute("data-ds-loaded")).toBe("true");
  });

  it("opens the game once, its menu, hides, toggles the highlight and runs the quick action", async () => {
    const h = await draw(home(byName("a", { highlightedAppIds: [103] })), {
      quick: { 101: "resume" },
    });
    const card = h.card("a", 101);
    await h.press(card, "OK");
    await h.press(card, "OK");
    await h.press(card, "START");
    await h.press(card, "SELECT");
    expect(h.calls).toEqual(["open 101", "menu 101 a", "resume 101"]);
    expect(focusProps(card)).toMatchObject({
      onSecondaryActionDescription: t("card_hide"),
      onOptionsActionDescription: t("card_highlight_toggle"),
      onMenuActionDescription: t("card_options"),
    });
    await h.press(card, "SECONDARY");
    expect((h.saved().shelves as Doc[])[0].hiddenAppIds).toEqual([101]);
    await h.press(h.card("a", 103), "OPTIONS");
    expect((h.saved().shelves as Doc[])[0].highlightedAppIds).toEqual([]);
    expect(h.calls.at(-1)).toBe("focus a 103");
  });

  it("takes a game out of the manual order it holds only there", async () => {
    const h = await draw(home(byName("a", { sort: "manual", manualOrder: [999, 102] })), {
      apps: [...games(5), { appId: 999, name: "Added", kind: "game", installed: false }],
    });
    await h.flush(8);
    const added = h.card("a", 999);
    expect(focusProps(added).onSecondaryActionDescription).toBe(t("card_remove"));
    await h.press(added, "SECONDARY");
    expect((h.saved().shelves as Doc[])[0].manualOrder).toEqual([102]);
  });

  it("leaves the card buttons off with card shortcuts off, and follows a rebound one", async () => {
    const off = await draw({ ...home(byName("a")), cardActionShortcutsEnabled: false });
    await off.press(off.card("a", 101), "SECONDARY");
    expect(off.written).toHaveLength(0);
    const bound = await draw({ ...home(byName("a")), buttonBindings: { cardHideRemove: "R1" } });
    await bound.press(bound.card("a", 101), "BUMPER_RIGHT");
    expect((bound.saved().shelves as Doc[])[0].hiddenAppIds).toEqual([101]);
  });
});

describe("the end and decoration cards", () => {
  it("refreshes a random shelf and dims it, and opens the source from View more", async () => {
    const h = await draw(home(byName("a", { sort: "random", limit: 5 })));
    const refresh = h.shelfOf("a").querySelector(".ds-card--end") as HTMLElement;
    expect(refresh.textContent).toBe(t("refresh"));
    await h.press(refresh, "OK");
    expect(h.shelfOf("a").classList.contains("ds-shelf--dimmed")).toBe(true);
    await act(async () => h.env.advance(400));
    expect(h.shelfOf("a").classList.contains("ds-shelf--dimmed")).toBe(false);
    const more = h.shelfOf("a").querySelectorAll(".ds-card--end")[1] as HTMLElement;
    await h.press(more, "OK");
    expect(h.calls).toEqual(["source A"]);
  });

  it("opens a decoration's app, removes it and switches its size", async () => {
    const cards = [
      { position: 0, text: "Go", link: { type: "app", value: "105" } },
      { position: 5, text: "Plain" },
    ];
    const h = await draw(home(byName("a", { syntheticCards: cards })));
    const deco = h.shelfOf("a").querySelector(".ds-card--decoration") as HTMLElement;
    await h.press(deco, "OK");
    expect(h.calls).toEqual(["open 105"]);
    focusProps(deco).onOptionsButton?.();
    await h.flush();
    expect(((h.saved().shelves as Doc[])[0].syntheticCards as Doc[])[0].size).toBe("featured");
    focusProps(
      h.shelfOf("a").querySelector(".ds-card--decoration") as HTMLElement,
    ).onSecondaryButton?.();
    await h.flush();
    expect((h.saved().shelves as Doc[])[0].syntheticCards).toMatchObject([
      { position: 5, text: "Plain" },
    ]);
    expect((h.saved().shelves as Doc[])[0].syntheticCards).toHaveLength(1);
  });
});

describe("the editor's preview", () => {
  it("draws a held result with no button but A, which toggles the selection", async () => {
    const h = await draw(home(byName("a")));
    const facade = presentation(h.start, h.bindings);
    if (!facade) throw new Error("no facade");
    const screen = screenOf(facade, liveTexts(undefined), h.bindings.ui.components);
    const result = await settled(h.env, facade.preview(byName("draft", { limit: 4 })));
    const toggled: number[] = [];
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    await act(async () =>
      root.render(
        <Surface screen={screen} surface="modal">
          <ShelfRow
            shelf={byName("draft", { limit: 4 })}
            smart={false}
            result={result}
            preview
            selections={new Map([[102, "hidden"]])}
            onToggleSelection={(id) => toggled.push(id)}
          />
        </Surface>,
      ),
    );
    await h.flush();
    const cards = [...box.querySelectorAll<HTMLElement>(".ds-card[data-appid]")];
    expect(cards.map((c) => c.getAttribute("data-appid"))).toEqual(["101", "102", "103", "104"]);
    expect(cards[1]?.querySelector(".ds-card-selection--hidden")).not.toBeNull();
    await act(async () => focusProps(cards[0] as HTMLElement).onActivate?.());
    await act(async () =>
      focusProps(cards[0] as HTMLElement).onButtonDown?.({ detail: { button: 2 } }),
    );
    expect(toggled).toEqual([101]);
    expect(h.calls).toEqual([]);
    expect(focusProps(cards[0] as HTMLElement).onSecondaryActionDescription).toBeUndefined();
    await act(async () => root.unmount());
    box.remove();
  });
});
