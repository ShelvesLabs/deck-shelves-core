// @vitest-environment jsdom
// The controller across the Home's rows: far rows draw as the focus comes down, up and down land on
// the card in the same place, and coming back to the Home finds the card the focus left from.
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../src/settings/values";
import { byName, CODES, drawHome, focusProps, games } from "../support/rows";
import { fakeStore, SEARCHES } from "../support/store";

type Home = Awaited<ReturnType<typeof drawHome>>;

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
let open: Home[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = { apps: games(14) }) {
  const h = await drawHome(fields, options);
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.unstubAllGlobals();
});

// An observer that never says a row came near.
function neverNear() {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

const placeholder = (h: Home, id: string) =>
  h.container.querySelector(`.ds-shelf--placeholder[data-shelfid="${id}"]`) !== null;

async function focusIn(h: Home, el: Element) {
  await act(async () => el.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
  await h.flush();
}

async function direction(h: Home, el: Element, button: "DIR_UP" | "DIR_DOWN") {
  const move = focusProps(el).onGamepadDirection as ((e: unknown) => boolean) | undefined;
  const event = { detail: { button: CODES[button] }, preventDefault() {}, stopPropagation() {} };
  let handled = false;
  await act(async () => {
    handled = move?.(event) ?? false;
  });
  await h.flush();
  return handled;
}

// Rows of forty cards: "sale" holds store games, none of them in the library, ids from 501.
const sale: Doc = {
  id: "sale",
  title: "On sale",
  enabled: true,
  limit: 40,
  source: { type: "store" },
};
const long = (id: string) => byName(id, { limit: 40 });

async function drawLong(...shelves: Doc[]) {
  const found = Array.from({ length: 40 }, (_, i) => ({ id: 501 + i, name: `Sale ${i + 1}` }));
  const network = fakeStore({ searches: { [SEARCHES[0]]: found } });
  const h = await draw(
    { ...home(...shelves), onlineFeaturesEnabled: true },
    { apps: games(40), ports: { network } },
  );
  await h.flush(8);
  return h;
}

const drawn = (h: Home, id: string, appId: number) =>
  h.shelfOf(id).querySelector(`.ds-card[data-appid="${appId}"]`) !== null;

// A press on the row's 31st card, with the row scrolled to it as moving along it does.
async function directionFar(h: Home, id: string, button: "DIR_UP" | "DIR_DOWN") {
  const box = h.shelfOf(id).querySelector(".ds-row-scroll") as HTMLElement;
  await act(async () => {
    box.scrollLeft = 30 * 146;
    box.dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 50));
  });
  return direction(h, h.card(id, 131), button);
}

describe("the Home's rows under the controller", () => {
  it("draw the next far row as the focus reaches the row above it", async () => {
    neverNear();
    const h = await draw(home(byName("a"), byName("b"), byName("c"), byName("d")));
    expect(placeholder(h, "c")).toBe(true);
    expect(placeholder(h, "d")).toBe(true);
    await focusIn(h, h.cards("b")[0] as Element);
    expect(h.cards("c").length).toBeGreaterThan(0);
    expect(placeholder(h, "d")).toBe(true);
    await focusIn(h, h.cards("c")[0] as Element);
    expect(h.cards("d").length).toBeGreaterThan(0);
  });

  it("go down to the last card of a shorter row, and up to the same place", async () => {
    const h = await draw(home(byName("a"), byName("b", { limit: 1 }), byName("c")));
    expect(await direction(h, h.card("a", 103), "DIR_DOWN")).toBe(true);
    expect(h.calls.at(-1)).toBe("focus b 101");
    expect(await direction(h, h.card("c", 104), "DIR_UP")).toBe(true);
    expect(h.calls.at(-1)).toBe("focus b 101");
    expect(await direction(h, h.card("b", 101), "DIR_DOWN")).toBe(true);
    expect(h.calls.at(-1)).toBe("focus c 101");
  });

  it.each([
    ["up", "DIR_UP", [sale, long("a")]],
    ["down", "DIR_DOWN", [long("a"), sale]],
  ] as const)(
    "go %s to a far card of a row with games outside the library",
    async (_, button, rows) => {
      const h = await drawLong(...rows);
      expect(drawn(h, "sale", 531)).toBe(false);
      expect(await directionFar(h, "a", button)).toBe(true);
      expect(h.calls).toEqual(["focus sale 531"]);
      expect(drawn(h, "sale", 531)).toBe(true);
    },
  );

  it("go up and down to a far card of a library row", async () => {
    const h = await drawLong(long("a"), long("b"), long("c"));
    expect(drawn(h, "a", 131)).toBe(false);
    expect(await directionFar(h, "b", "DIR_UP")).toBe(true);
    expect(await directionFar(h, "b", "DIR_DOWN")).toBe(true);
    expect(h.calls).toEqual(["focus a 131", "focus c 131"]);
  });

  it("leave the move to the place past the first and the last row", async () => {
    const h = await draw(home(byName("a"), byName("b")));
    expect(await direction(h, h.card("a", 102), "DIR_UP")).toBe(false);
    expect(await direction(h, h.card("b", 102), "DIR_DOWN")).toBe(false);
  });

  it("go back to the card the focus left from once the Home is built again and put back", async () => {
    const h = await draw(home(byName("a"), byName("b"), byName("c")));
    const card = h.card("c", 104);
    await focusIn(h, card);
    await act(async () =>
      card.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }),
      ),
    );
    // The client puts the focus on the first card as the Home comes back.
    await focusIn(h, h.card("a", 101));
    h.container.remove();
    h.calls.length = 0;
    await h.rebuild();
    await h.flush();
    expect(h.calls).toEqual([]);
    document.body.append(h.container);
    await act(async () => {
      await h.env.advance(100);
    });
    expect(h.calls).toEqual(["focus c 104"]);
  });

  it("leave the focus to the client when it went from the area to another block of the Home", async () => {
    const h = await draw(home(byName("a"), byName("b"), byName("c")));
    // The Home's list, scrolling, with the client's recents row above the area.
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    const recents = document.createElement("div");
    h.container.before(list);
    list.append(recents, h.container);
    const leave = async (card: Element, to: Element) => {
      await focusIn(h, card);
      await act(async () =>
        card.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to })),
      );
      h.calls.length = 0;
      await h.rebuild();
      await h.flush();
    };
    await leave(h.card("c", 104), recents);
    expect(h.calls).toEqual([]);
    // A page that opens from a card is outside the list.
    await leave(h.card("b", 102), document.body);
    expect(h.calls).toEqual(["focus b 102"]);
    list.remove();
  });

  it("go back to the card that holds the focus when the Home is built again with the focus inside", async () => {
    const h = await draw(home(byName("a"), byName("b"), byName("c")));
    const away = h.card("c", 104);
    await focusIn(h, away);
    await act(async () =>
      away.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }),
      ),
    );
    const card = h.card("b", 102);
    card.setAttribute("tabindex", "-1");
    await act(async () => card.focus());
    await focusIn(h, card);
    h.calls.length = 0;
    await h.rebuild();
    await h.flush();
    await act(async () => {
      await h.env.advance(100);
    });
    expect(h.calls).toEqual(["focus b 102"]);
  });
});
