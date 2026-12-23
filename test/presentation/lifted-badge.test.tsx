// @vitest-environment jsdom
// The focused card's badge drawn in the Home's layer over the client's focus ring.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import type { Doc } from "../../src/settings/values";
import { shelfCss } from "../../src/presentation/shelf/styles";
import { byName, drawHome, games } from "../support/rows";

type Home = Awaited<ReturnType<typeof drawHome>>;

const t = (key: string) => (english as Record<string, string>)[key] ?? key;
const DAY = 86_400_000;
const NOW = Date.parse("2026-10-15T15:00:00Z");
// The first game is new, the second is not.
const apps = games(2, (i) => (i === 0 ? { added: NOW - 2 * DAY } : {}));
const home: Doc = { enabled: true, shelves: [byName("a")] };

let open: Home[] = [];
async function draw(options: Parameters<typeof drawHome>[1] = {}, fields: Doc = {}) {
  const h = await drawHome({ ...home, ...fields }, { apps, ...options });
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

const focus = (card: HTMLElement) =>
  act(async () => {
    card.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
const leave = (card: HTMLElement, to: Element | null) =>
  act(async () => {
    card.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to }));
  });
const lifted = (h: Home) => h.layerBox.querySelector<HTMLElement>(".ds-badge-lifted");
const box = (left: number, top: number, width: number) => () =>
  ({ left, top, width, height: 0, right: left + width, bottom: top, x: left, y: top }) as DOMRect;

describe("the badge over the focus ring", () => {
  it("draws the focused card's badge in the layer and hides the card's own", async () => {
    const h = await draw({ aboveFocus: true });
    expect(h.layers[0]?.ready).toBe(true);
    const card = h.card("a", 101);
    await focus(card);
    expect(lifted(h)?.querySelector(".sh-new-badge")?.textContent).toBe(t("badge_new"));
    expect(card.getAttribute("data-ds-badge-lifted")).toBe("true");
  });

  it("sits over the card at rest, its own size, and follows a scroll", async () => {
    const h = await draw({ aboveFocus: true });
    const card = h.card("a", 101);
    const layer = h.layerBox.querySelector<HTMLElement>(".ds-badge-layer");
    const row = card.closest<HTMLElement>(".ds-row-scroll");
    const base = row?.parentElement;
    if (!layer || !row || !base) throw new Error("no layer");
    layer.getBoundingClientRect = box(10, 20, 1280);
    base.getBoundingClientRect = box(100, 200, 1280);
    // A focus transform moves the card's own box; the badge goes by its layout place.
    card.getBoundingClientRect = box(0, 0, 0);
    const own = {
      offsetParent: base,
      offsetLeft: 30,
      offsetTop: 40,
      offsetWidth: 134,
      offsetHeight: 171,
    };
    for (const [name, value] of Object.entries(own))
      Object.defineProperty(card, name, { configurable: true, value });
    await focus(card);
    const at = () => {
      const style = lifted(h)?.style;
      return [style?.left, style?.top, style?.width, style?.height];
    };
    expect(at()).toEqual(["120px", "220px", "134px", "171px"]);
    Object.defineProperty(row, "scrollLeft", { configurable: true, value: 50 });
    await act(async () => {
      row.dispatchEvent(new Event("scroll"));
    });
    expect(at()).toEqual(["70px", "220px", "134px", "171px"]);
  });

  it("rises as the client's badge does when its card takes the focus", async () => {
    const h = await draw({ aboveFocus: true });
    await focus(h.card("a", 101));
    expect(lifted(h)?.getAttribute("data-ds-badge-risen")).toBe("true");
    expect(shelfCss).toContain(".ds-badge-lifted { position: absolute; perspective: 300px; }");
    expect(shelfCss).toContain(
      ".ds-badge-lifted > .ds-new-badge-band { transition: transform 0.32s cubic-bezier(0, 0.73, 0.48, 1); }",
    );
    expect(shelfCss).toContain(
      '.ds-badge-lifted[data-ds-badge-risen="true"] > .ds-new-badge-band { transform: translateZ(28px); }',
    );
  });

  it("leaves with the focus, and draws nothing for a card without a badge", async () => {
    const h = await draw({ aboveFocus: true });
    const [first, second] = [h.card("a", 101), h.card("a", 102)];
    await focus(first);
    await leave(first, second);
    await focus(second);
    expect(lifted(h)).toBeNull();
    expect(first.hasAttribute("data-ds-badge-lifted")).toBe(false);
    await focus(first);
    await leave(first, null);
    expect(lifted(h)).toBeNull();
  });

  it("hides the card's own badge and shows the focused card's mode in the layer", () => {
    expect(shelfCss).toContain(
      '.ds-card[data-ds-badge-lifted="true"] > .ds-new-badge-band { visibility: hidden; }',
    );
    expect(shelfCss).toContain(".ds-badge-lifted .ds-badge-when-focused { display: block; }");
  });

  it("keeps the badge in the card where the Home has no layer over the ring", async () => {
    const h = await draw();
    const card = h.card("a", 101);
    await focus(card);
    expect(h.layers).toHaveLength(0);
    expect(card.hasAttribute("data-ds-badge-lifted")).toBe(false);
    expect(card.querySelector(".sh-new-badge")?.textContent).toBe(t("badge_new"));
  });
});

describe("the lifted badge kept to the card's own", () => {
  it("follows the card's badge as it changes, and goes with it", async () => {
    const h = await draw({ aboveFocus: true });
    const card = h.card("a", 101);
    await focus(card);
    await act(async () => {
      const own = card.querySelector(".sh-new-badge");
      if (own) own.textContent = "Sale";
    });
    expect(lifted(h)?.textContent).toBe("Sale");
    await act(async () => card.querySelector(".ds-new-badge-band")?.remove());
    expect(lifted(h)).toBeNull();
    expect(card.hasAttribute("data-ds-badge-lifted")).toBe(false);
  });

  it("keeps its drawing while the rest of the card changes", async () => {
    const h = await draw({ aboveFocus: true });
    const card = h.card("a", 101);
    await focus(card);
    const drawn = lifted(h)?.firstElementChild;
    await act(async () => {
      card.querySelector(".ds-card-frame")?.append(card.ownerDocument.createElement("span"));
      const name = card.querySelector(".ds-card-label-text");
      if (name) name.textContent = "Another name";
    });
    expect(lifted(h)?.firstElementChild).toBe(drawn);
  });
});

describe("the lifted badge under a cover", () => {
  it("hides while something of the client's lies over the Home, and comes back after", async () => {
    const h = await draw({ aboveFocus: true, covered: true });
    const card = h.card("a", 101);
    await focus(card);
    await h.setCovered(true);
    expect(lifted(h)).toBeNull();
    expect(card.hasAttribute("data-ds-badge-lifted")).toBe(false);
    await h.setCovered(false);
    expect(lifted(h)?.textContent).toBe(t("badge_new"));
  });

  it("hides while a game is in play", async () => {
    const h = await draw({ aboveFocus: true });
    await focus(h.card("a", 101));
    await h.setReadings({ gameRunning: true });
    expect(lifted(h)).toBeNull();
    await h.setReadings({ gameRunning: false });
    expect(lifted(h)).not.toBeNull();
  });

  it("hides while one of the plugin's overlays is open", async () => {
    const h = await draw({ aboveFocus: true, overlay: true }, { sideNavEnabled: true });
    const card = h.card("a", 101);
    await focus(card);
    await h.press(card, "BUMPER_LEFT");
    await h.press(card, "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(1);
    expect(lifted(h)).toBeNull();
    await h.closeOverlay("back");
    expect(lifted(h)).not.toBeNull();
  });
});
