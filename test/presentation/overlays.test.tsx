// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryApp } from "../../src/ports";
import { documentRows, firstShown } from "../../src/home/shelf-nav";
import {
  byName,
  CODES,
  drawHome,
  focusOn,
  focusProps,
  games,
  type OpenedOverlay,
  pressOn,
} from "../support/rows";
import type { Doc } from "../../src/settings/values";

type Home = Awaited<ReturnType<typeof drawHome>>;

const NAMED: LibraryApp[] = [
  { appId: 101, name: "Pony Island", kind: "game", installed: true },
  { appId: 102, name: "Dave the Diver", kind: "game", installed: true },
  { appId: 103, name: "Ghost Game", kind: "game", installed: true },
  { appId: 104, name: "App 104", kind: "game", installed: true },
  { appId: 900, name: "Recent Quest", kind: "game", installed: false },
];

const onHome = (fields: Doc = {}): Doc => ({
  enabled: true,
  contextSearchEnabled: true,
  sideNavEnabled: true,
  shelves: [byName("a"), byName("b"), byName("c")],
  ...fields,
});

let open: Home[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, { apps: NAMED, overlay: true, ...options });
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
  vi.restoreAllMocks();
});

async function later(h: Home, ms: number) {
  await act(async () => {
    await h.env.advance(ms);
  });
  await h.flush();
}

function focusCard(h: Home, row: string, appId: number) {
  const card = h.card(row, appId);
  card.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  return card;
}

// Row "b" ends in a View more card, which takes the focus after a game's card of `from`.
async function onMoreCard(from: string) {
  const h = await draw(onHome({ shelves: [byName("a"), byName("b", { limit: 3 })] }));
  focusCard(h, from, 102);
  const more = h.shelfOf("b").querySelector('[data-ds-card="more"]') as Element;
  more.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  return { h, more };
}

const focusAsks = (h: Home) => h.calls.filter((call) => call.startsWith("focus "));

async function pressBoth(
  h: Home,
  card: Element,
  first: "BUMPER_LEFT",
  second: "BUMPER_LEFT" | "BUMPER_RIGHT",
) {
  await h.press(card, first);
  await h.press(card, second);
}

async function typeInto(h: Home, text: string) {
  const input = h.overlayBox.querySelector("input") as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await h.flush();
}

const rowLabels = (h: Home) =>
  Array.from(h.overlayBox.querySelectorAll(".sh-nav-item__label")).map((el) => el.textContent);
const rowNamed = (h: Home, label: string) =>
  Array.from(h.overlayBox.querySelectorAll<HTMLElement>(".sh-nav-item")).find(
    (el) => el.textContent === label,
  ) as HTMLElement;

describe("the search", () => {
  it("opens a saved filter's preview when the Home's search picks it", async () => {
    const h = await draw(
      onHome({ schemaVersion: 3, savedFilters: [{ id: "f", name: "Couch co-op" }] }),
    );
    const [hit] = (await h.start.activation?.filterSearch.provider.search("couch", 5)) ?? [];
    expect(hit?.title).toBe("Couch co-op");
    await act(async () => {
      hit?.onActivate?.();
    });
    await h.flush();
    const layer = Array.from(document.querySelectorAll(".ds-dialog-layer")).at(-1);
    expect(layer?.textContent).toContain("Couch co-op");
  });

  it("opens by its combination on a card, once, and lands on the hit's card two seconds after typing", async () => {
    const h = await draw(onHome(), { input: true });
    const card = focusCard(h, "b", 102);
    await pressBoth(h, card, "BUMPER_LEFT", "BUMPER_RIGHT");
    expect(h.overlays).toHaveLength(1);
    expect(h.nav).toContain("close menus");
    await h.drawOverlay();
    expect(h.calls).toContain("keyboard by field");
    await later(h, 60);
    expect(h.calls).toContain("keyboard");

    await typeInto(h, "pony");
    await later(h, 1_999);
    expect(h.overlays[0]?.open).toBe(true);
    await later(h, 1);
    expect(h.overlays[0]?.closedWith).toEqual({ row: "a", appId: 101 });
    expect(h.calls).toContain("focus a 101");
    expect(h.calls).toContain("keyboard hidden");
    expect(h.start.features?.usage.summary().featureUse.search).toBe(1);
  });

  it("runs on Enter at once with the search running by itself too, in the look the settings ask", async () => {
    const h = await draw(onHome(), { input: true });
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".sh-overlay-search")).not.toBeNull();
    expect(h.overlayBox.querySelector("input")?.placeholder).toBe("Search games");
    expect(h.overlayBox.querySelector(".ds-search-pill")).toBeNull();
    await typeInto(h, "pony");
    await h.sendKey("Enter");
    await h.flush();
    expect(h.overlays[0]?.closedWith).toEqual({ row: "a", appId: 101 });
    const clean = await draw(onHome({ contextSearchLook: "clean" }), { input: true });
    await pressBoth(clean, focusCard(clean, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await clean.drawOverlay();
    expect(clean.overlayBox.querySelector(".sh-overlay-search.ds-search-pill")).not.toBeNull();
  });

  it("asks for no keyboard with the virtual keyboard option off", async () => {
    const h = await draw(onHome({ contextSearchKeyboardEnabled: false }), { input: true });
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await later(h, 200);
    expect(h.overlays).toHaveLength(1);
    expect(h.calls.filter((c) => c.startsWith("keyboard") && c !== "keyboard hidden")).toEqual([]);
  });

  it("locks every opening out for 600 ms after one, the Input port opening them too", async () => {
    const h = await draw(onHome(), { input: true });
    const card = focusCard(h, "a", 104);
    await pressBoth(h, card, "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.closeOverlay("back");
    await later(h, 300);
    await pressBoth(h, card, "BUMPER_LEFT", "BUMPER_RIGHT");
    await pressBoth(h, card, "BUMPER_LEFT", "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(1);
    await later(h, 300);
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 5, name: "R1", pressed: true });
    expect(h.overlays).toHaveLength(2);
    await h.closeOverlay("back");
    await later(h, 400);
    await pressBoth(h, focusCard(h, "a", 104), "BUMPER_LEFT", "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(2);
    await later(h, 300);
    await pressBoth(h, focusCard(h, "a", 104), "BUMPER_LEFT", "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(3);
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-sidenav")).not.toBeNull();
  });

  it("closes without a hit back on the card, and gives the query back within 30 s", async () => {
    const h = await draw(onHome());
    const card = focusCard(h, "b", 102);
    await pressBoth(h, card, "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await typeInto(h, "zzzz");
    await later(h, 2_000);
    expect(h.overlays[0]?.closedWith).toBeNull();
    await later(h, 180);
    expect(h.calls.filter((c) => c === "focus b 102")).toHaveLength(1);

    await later(h, 1_000);
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    expect((h.overlayBox.querySelector("input") as HTMLInputElement).value).toBe("zzzz");
    await h.closeOverlay("back");
    await later(h, 40_000);
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    expect((h.overlayBox.querySelector("input") as HTMLInputElement).value).toBe("");
  });

  it("gives the query back with the caret after its last character, nothing selected", async () => {
    const h = await draw(onHome());
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await typeInto(h, "zzzz");
    await h.closeOverlay("back");
    await later(h, 1_000);
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    const input = h.overlayBox.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("zzzz");
    expect([input.selectionStart, input.selectionEnd]).toEqual([4, 4]);
  });

  it("asks no focus back as it closes from a card that is not a game's, which the place returns to", async () => {
    const { h, more } = await onMoreCard("b");
    await pressBoth(h, more, "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-search-overlay input")).not.toBeNull();
    await h.closeOverlay("back");
    await later(h, 180);
    expect(focusAsks(h)).toEqual([]);

    await later(h, 1_000);
    await pressBoth(h, focusCard(h, "b", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.closeOverlay("back");
    await later(h, 180);
    expect(focusAsks(h)).toEqual(["focus b 102"]);
  });

  it("closes on L1, R1 and B, and runs only on Enter in that mode", async () => {
    const h = await draw(onHome({ contextSearchOnEnter: true }), { input: true });
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await typeInto(h, "ghost");
    await later(h, 5_000);
    expect(h.overlays[0]?.open).toBe(true);
    await h.sendKey("Enter");
    await h.flush();
    expect(h.overlays[0]?.closedWith).toEqual({ row: "a", appId: 103 });

    await later(h, 1_000);
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.sendInput({ device: "controller", button: 5, name: "R1", pressed: true });
    expect(h.overlays[1]?.open).toBe(false);
  });

  it("stays open on the press through the Input port that opened it, and closes on the next", async () => {
    const h = await draw(onHome(), { input: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 5, name: "R1", pressed: true });
    expect(h.overlays).toHaveLength(1);
    expect(h.overlays[0]?.open).toBe(true);
    await h.sendInput({ device: "controller", button: 5, name: "R1", pressed: false });
    expect(h.overlays[0]?.open).toBe(true);
    await h.sendInput({ device: "controller", button: 5, name: "R1", pressed: true });
    expect(h.overlays[0]?.open).toBe(false);
  });

  it("types the on-screen keyboard's keys at the caret", async () => {
    const h = await draw(onHome(), { input: true });
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    const input = h.overlayBox.querySelector("input") as HTMLInputElement;
    for (const key of ["d", "a", "v", "x", "Backspace", "Shift"]) await h.sendKey(key);
    expect(input.value).toBe("dav");
  });

  it("opens at every interface level, where the shelf nav stays shut at Light", async () => {
    const levels = [{ lightModeEnabled: true }, {}, { advancedModeEnabled: true }];
    const opens = async (fields: Doc, second: "BUMPER_LEFT" | "BUMPER_RIGHT") => {
      const h = await draw(onHome(fields));
      await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", second);
      return h.overlays.length;
    };
    const opened = [];
    for (const level of levels)
      opened.push([await opens(level, "BUMPER_RIGHT"), await opens(level, "BUMPER_LEFT")]);
    expect(opened).toEqual([
      [1, 0],
      [1, 1],
      [1, 1],
    ]);
  });

  it("stays shut while a game runs and with the search off", async () => {
    const off = await draw(onHome({ contextSearchEnabled: false, lightModeEnabled: true }));
    await pressBoth(off, focusCard(off, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    expect(off.overlays).toHaveLength(0);
    const h = await draw(onHome());
    await h.setReadings({ gameRunning: true });
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    expect(h.overlays).toHaveLength(0);
  });

  it("finds the recents row's games while the recents show, and lands on their tile", async () => {
    const h = await draw(onHome(), { recentsRow: [900] });
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await typeInto(h, "quest");
    await later(h, 2_000);
    expect(h.overlays[0]?.closedWith).toEqual({ recents: true, appId: 900 });
    expect(h.nav).toContain("recents 900");
  });

  it("brings a hit's card outside its row's window into it before asking the focus", async () => {
    const many = games(40);
    const h = await draw(
      { enabled: true, contextSearchEnabled: true, shelves: [byName("a", { limit: 40 })] },
      { apps: many },
    );
    expect(h.shelfOf("a").querySelector('.ds-card[data-appid="140"]')).toBeNull();
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    await typeInto(h, "game 40");
    await later(h, 2_000);
    expect(h.shelfOf("a").querySelector('.ds-card[data-appid="140"]')).not.toBeNull();
    expect(h.calls).toContain("focus a 140");
  });
});

describe("the shelf nav", () => {
  it("lists the recents row, then the rows the area draws by their stored titles", async () => {
    const h = await draw(
      onHome({
        shelves: [
          byName("a"),
          byName("b", { hideShelfTitle: true }),
          byName("c"),
          byName("d", { title: " " }),
        ],
      }),
    );
    await pressBoth(h, focusCard(h, "c", 101), "BUMPER_LEFT", "BUMPER_LEFT");
    expect(h.overlays).toHaveLength(1);
    await h.drawOverlay();
    expect(rowLabels(h)).toEqual(["Recents", "A", "B", "C", "Shelf"]);
    expect(rowNamed(h, "C").getAttribute("aria-current")).toBe("true");
    expect(h.start.features?.usage.summary().featureUse.sidenav).toBe(1);
    const column = h.overlayBox.querySelector(".sh-side-nav__column") as Element;
    expect(focusProps(column)["flow-children"]).toBe("column");
  });

  it("names the recents row by the shelf it shows, and leaves it out while hidden", async () => {
    const hidden = await draw(onHome({ hideRecents: true }));
    await pressBoth(hidden, focusCard(hidden, "a", 101), "BUMPER_LEFT", "BUMPER_LEFT");
    await hidden.drawOverlay();
    expect(rowLabels(hidden)).toEqual(["A", "B", "C"]);
  });

  it("lists the document's shelves while the area draws none, and the plugins' entries under them", async () => {
    const h = await draw(onHome({ shelves: [byName("a")] }), { apps: [], input: true });
    h.start.activation?.registry.register("sideMenuProvider", "mount:1", {
      id: "p",
      displayName: "P",
      resolve: (context: Doc) => [
        {
          id: "go",
          label: `Go from ${context.shelfId}`,
          onActivate: () => h.calls.push("went"),
        },
      ],
    } as never);
    h.start.activation?.registry.register("sideMenuProvider", "mount:2", {
      id: "q",
      displayName: "Q",
      resolve: () => {
        throw new Error("down");
      },
    } as never);
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.drawOverlay();
    expect(rowLabels(h)).toEqual(["Recents", "A", "Go from a"]);
    expect(h.overlayBox.querySelector(".sh-side-nav__heading")?.textContent).toBe("Plugins");
    await act(async () => pressOn(rowNamed(h, "Go from a"), "OK"));
    expect(h.calls).toContain("went");
    expect(h.overlays[0]?.open).toBe(false);
  });

  it("orders the document's rows with the smart ones first unless they go at the bottom", () => {
    const shows = () => true;
    const doc = {
      shelves: [
        { id: "a", title: "A", enabled: true },
        { id: "b", enabled: true, hidden: true },
      ],
      smartShelvesEnabled: true,
      smartShelves: [{ id: "m", title: "" }],
    };
    expect(documentRows(doc, shows)).toEqual([
      { id: "m", title: "—" },
      { id: "a", title: "A" },
    ]);
    expect(documentRows({ ...doc, smartShelvesAtBottom: true }, shows).map((r) => r.id)).toEqual([
      "a",
      "m",
    ]);
    expect(documentRows({ ...doc, hideRecents: true }, shows).map((r) => r.id)).toEqual(["a", "m"]);
    expect(firstShown(doc, (s) => s.id !== "a")).toBe("m");
  });

  it("opens on the first row drawn without a focused card, and moves up and down, wrapping", async () => {
    const focused: Element[] = [];
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement) {
      focused.push(this);
    });
    const h = await draw(onHome(), { input: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.drawOverlay();
    expect(rowNamed(h, "A").getAttribute("aria-current")).toBe("true");
    await later(h, 80);
    expect(focused.at(-1)).toBe(rowNamed(h, "A"));
    pressOn(rowNamed(h, "A"), "DIR_DOWN");
    expect(focused.at(-1)).toBe(rowNamed(h, "B"));
    pressOn(rowNamed(h, "B"), "DIR_UP");
    expect(focused.at(-1)).toBe(rowNamed(h, "A"));
    pressOn(rowNamed(h, "A"), "DIR_UP");
    expect(focused.at(-1)).toBe(rowNamed(h, "Recents"));
    pressOn(rowNamed(h, "Recents"), "DIR_UP");
    expect(focused.at(-1)).toBe(rowNamed(h, "C"));
    pressOn(rowNamed(h, "C"), "DIR_DOWN");
    expect(focused.at(-1)).toBe(rowNamed(h, "Recents"));
    const before = focused.length;
    pressOn(rowNamed(h, "B"), "DIR_LEFT");
    expect(focused.length).toBe(before);
  });

  it("keeps a move made while it still asks for the focus of the row it opened on", async () => {
    const focused: Element[] = [];
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement) {
      focused.push(this);
    });
    const h = await draw(onHome());
    await pressBoth(h, focusCard(h, "a", 101), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    await later(h, 100);
    expect(focused.at(-1)).toBe(rowNamed(h, "A"));
    pressOn(rowNamed(h, "A"), "DIR_DOWN");
    await later(h, 500);
    expect(focused.at(-1)).toBe(rowNamed(h, "B"));
  });

  it("opens on the recents row while it has the focus, and on the first row from above the list", async () => {
    const focused: Element[] = [];
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement) {
      focused.push(this);
    });
    const h = await draw(onHome(), { input: true });
    // The Home's list, scrolling, with the client's recents row above the area and a bar above it.
    const bar = document.createElement("button");
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    const tile = document.createElement("button");
    h.container.before(bar, list);
    list.append(tile, h.container);
    const openFrom = async (el: HTMLElement) => {
      Object.defineProperty(document, "activeElement", { configurable: true, get: () => el });
      await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
      await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
      await h.drawOverlay();
    };
    await openFrom(tile);
    expect(rowNamed(h, "Recents").getAttribute("aria-current")).toBe("true");
    await later(h, 80);
    expect(focused.at(-1)).toBe(rowNamed(h, "Recents"));
    pressOn(rowNamed(h, "Recents"), "DIR_DOWN");
    expect(focused.at(-1)).toBe(rowNamed(h, "A"));
    await act(async () => pressOn(rowNamed(h, "A"), "CANCEL"));
    await later(h, 1_000);
    await openFrom(bar);
    expect(rowNamed(h, "A").getAttribute("aria-current")).toBe("true");
    Reflect.deleteProperty(document, "activeElement");
    bar.remove();
    list.remove();
  });

  it("opens on the first row with the focus above the area while the recents row is hidden", async () => {
    const h = await draw(onHome({ hideRecents: true }), { input: true });
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    const tile = document.createElement("button");
    h.container.before(list);
    list.append(tile, h.container);
    Object.defineProperty(document, "activeElement", { configurable: true, get: () => tile });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.drawOverlay();
    expect(rowLabels(h)).toEqual(["A", "B", "C"]);
    expect(rowNamed(h, "A").getAttribute("aria-current")).toBe("true");
    Reflect.deleteProperty(document, "activeElement");
    list.remove();
  });

  it("wraps through the plugins' entries under the shelves", async () => {
    const focused: Element[] = [];
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement) {
      focused.push(this);
    });
    const h = await draw(onHome(), { input: true });
    h.start.activation?.registry.register("sideMenuProvider", "mount:1", {
      id: "p",
      displayName: "P",
      resolve: () => [{ id: "go", label: "Go", onActivate: () => {} }],
    } as never);
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.sendInput({ device: "controller", button: 4, name: "L1", pressed: true });
    await h.drawOverlay();
    pressOn(rowNamed(h, "C"), "DIR_DOWN");
    expect(focused.at(-1)).toBe(rowNamed(h, "Go"));
    pressOn(rowNamed(h, "Go"), "DIR_DOWN");
    expect(focused.at(-1)).toBe(rowNamed(h, "Recents"));
    pressOn(rowNamed(h, "Recents"), "DIR_UP");
    expect(focused.at(-1)).toBe(rowNamed(h, "Go"));
  });

  it("closes on a pick with the focus on the row's first card, and back on the card otherwise", async () => {
    const h = await draw(onHome());
    await pressBoth(h, focusCard(h, "b", 103), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    await act(async () => pressOn(rowNamed(h, "C"), "OK"));
    expect(h.overlays[0]?.closedWith).toEqual({ row: "c", appId: 104 });
    expect(h.calls).toContain("focus c 104");

    for (const close of [
      async () => act(async () => pressOn(rowNamed(h, "A"), "CANCEL")),
      async () => act(async () => pressOn(rowNamed(h, "A"), "DIR_RIGHT")),
      async () =>
        act(async () => {
          h.overlayBox
            .querySelector(".ds-sidenav")
            ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        }),
      async () => later(h, 30_000),
    ]) {
      await later(h, 1_000);
      h.calls.length = 0;
      await pressBoth(h, focusCard(h, "b", 103), "BUMPER_LEFT", "BUMPER_LEFT");
      await h.drawOverlay();
      await close();
      expect(h.overlays.at(-1)?.closedWith).toBeNull();
      expect(h.calls).toContain("focus b 103");
    }
  });

  it("opens on the row of a card that is not a game's, names no app to a plugin, and asks no focus back", async () => {
    const { h, more } = await onMoreCard("a");
    const asked: Doc[] = [];
    h.start.activation?.registry.register("sideMenuProvider", "mount:1", {
      id: "p",
      displayName: "P",
      resolve(context: Doc) {
        asked.push(context);
        return [];
      },
    } as never);
    await pressBoth(h, more, "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    expect(rowNamed(h, "B").getAttribute("aria-current")).toBe("true");
    expect(asked).toEqual([{ shelfId: "b", focusedAppid: null }]);
    await act(async () => pressOn(rowNamed(h, "B"), "CANCEL"));
    expect(h.overlays[0]?.closedWith).toBeNull();
    expect(focusAsks(h)).toEqual([]);
  });

  it("picks a row that keeps the focus 3 s, and the recents row through its own focus", async () => {
    const h = await draw(onHome());
    await pressBoth(h, focusCard(h, "b", 103), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    focusOn(rowNamed(h, "A"));
    await later(h, 2_999);
    expect(h.overlays[0]?.open).toBe(true);
    await later(h, 1);
    expect(h.overlays[0]?.closedWith).toEqual({ row: "a", appId: 104 });

    await later(h, 1_000);
    await pressBoth(h, focusCard(h, "b", 103), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    await act(async () => pressOn(rowNamed(h, "Recents"), "OK"));
    expect(h.overlays.at(-1)?.closedWith).toEqual({ recents: true });
    expect(h.nav).toContain("recents");
  });
  it("moves to the row A is pressed on at once", async () => {
    const h = await draw(onHome());
    await pressBoth(h, focusCard(h, "b", 103), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    const row = rowNamed(h, "C");
    focusOn(row);
    const event = { detail: { button: CODES.OK }, preventDefault() {}, stopPropagation() {} };
    await act(async () => focusProps(row).onButtonDown?.(event));
    expect(h.overlays[0]?.closedWith).toEqual({ row: "c", appId: 104 });
    expect(h.calls).toContain("focus c 104");
    await later(h, 3_000);
    expect(h.overlays).toHaveLength(1);
  });
});

describe("the screensaver", () => {
  const saver = (fields: Doc = {}): Doc => ({
    enabled: true,
    screensaverShelvesEnabled: true,
    screensaverStartAfterSeconds: 60,
    shelves: [byName("a")],
    ...fields,
  });

  it("turns the client's idle timeouts off once saved, and opens after the wait over the pool", async () => {
    const h = await draw(saver(), { idle: { onPower: 300, onBattery: 120 }, logos: true });
    await later(h, 1_000);
    expect(h.idleWrites).toEqual([{ onPower: 0, onBattery: 0 }]);
    expect(h.start.features?.store.current()).toMatchObject({
      screensaverIdleBackupAcSec: 300,
      screensaverIdleBackupBatterySec: 120,
    });
    await later(h, 48_000);
    expect(h.overlays).toHaveLength(0);
    await later(h, 12_000);
    expect(h.overlays).toHaveLength(1);
    expect(h.overlays[0]?.dismissOnInput).toBe(true);
    await h.drawOverlay();
    const art = h.overlayBox.querySelector<HTMLImageElement>(".ds-screensaver__art");
    expect(art?.getAttribute("src")).toBe("art:104/hero");
    expect(h.overlayBox.querySelector(".ds-screensaver__logo-img")?.getAttribute("src")).toBe(
      "art:104/logo",
    );
  });

  it("closes on input and waits again; never opens while a game runs or the client's own shows", async () => {
    const h = await draw(saver(), { idle: { onPower: 300, onBattery: 120 }, input: true });
    await later(h, 61_000);
    expect(h.overlays).toHaveLength(1);
    await h.sendInput({ device: "controller", button: 0, name: "A", pressed: true });
    expect(h.overlays[0]?.open).toBe(false);
    await later(h, 30_000);
    expect(h.overlays).toHaveLength(1);

    await h.setReadings({ gameRunning: true });
    await later(h, 120_000);
    expect(h.overlays).toHaveLength(1);
    await h.setReadings({ gameRunning: false });
    h.setClientSaver(true);
    await later(h, 120_000);
    expect(h.overlays).toHaveLength(1);
  });

  it("holds the focus and closes on any input, which goes no further", async () => {
    const h = await draw(saver({ contextSearchEnabled: true }), {
      idle: { onPower: 300, onBattery: 120 },
    });
    await later(h, 61_000);
    expect(h.overlays[0]).toMatchObject({ open: true, dismissOnInput: true });
    expect(h.overlays[0]?.passInput).toBeFalsy();
    await act(async () => {
      const saverOverlay = h.overlays[0] as OpenedOverlay;
      saverOverlay.open = false;
      saverOverlay.closed?.("input");
    });
    await later(h, 1_000);
    expect(h.overlays).toHaveLength(1);

    await later(h, 61_000);
    expect(h.overlays).toHaveLength(2);
    await pressBoth(h, focusCard(h, "a", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    expect(h.overlays[1]?.open).toBe(false);
    expect(h.overlays).toHaveLength(2);
  });

  it("builds no pool again before the next input when the place opens nothing or none shows", async () => {
    const h = await draw(saver(), { idle: { onPower: 300, onBattery: 120 }, input: true });
    let tries = 0;
    Object.assign(h.bindings.home ?? {}, {
      overlay: () => {
        tries += 1;
        return undefined;
      },
    });
    await later(h, 61_000);
    expect(tries).toBe(1);
    await later(h, 10_000);
    expect(tries).toBe(1);
    await h.sendInput({ device: "controller", button: 0, name: "A", pressed: true });
    await later(h, 59_000);
    expect(tries).toBe(1);
    await later(h, 2_000);
    expect(tries).toBe(2);

    const empty = await draw(saver({ shelves: [] }), {
      idle: { onPower: 300, onBattery: 120 },
      input: true,
      recent: [],
    });
    let pools = 0;
    Object.assign(empty.library, {
      recent: async () => {
        pools += 1;
        return [];
      },
    });
    await later(empty, 71_000);
    expect(pools).toBe(1);
    expect(empty.overlays).toHaveLength(0);
    await empty.sendInput({ device: "controller", button: 0, name: "A", pressed: true });
    await later(empty, 61_000);
    expect(pools).toBe(2);
  });

  it("never opens while the plugin is off", async () => {
    const h = await draw(saver({ enabled: false }), { idle: { onPower: 300, onBattery: 120 } });
    await later(h, 61_000);
    expect(h.overlays).toHaveLength(0);
    expect(h.idleWrites).toEqual([]);
  });

  it("closes the menus first and waits, and draws nothing while one covers it", async () => {
    const h = await draw(saver(), { idle: { onPower: 300, onBattery: 120 } });
    h.setMenusOpen(true);
    await later(h, 61_000);
    expect(h.overlays).toHaveLength(0);
    expect(h.nav.filter((n) => n === "close menus").length).toBeGreaterThan(0);
    h.setMenusOpen(false);
    await later(h, 1_000);
    expect(h.overlays).toHaveLength(1);
    await h.drawOverlay();
    h.setMenusOpen(true);
    await later(h, 1_000);
    expect(h.overlayBox.querySelector(".ds-screensaver")).toBeNull();
  });

  it("places the logo and the description as the fields say, on screenshots by their own field", async () => {
    const h = await draw(
      saver({
        screensaverLogoPosition: "right",
        screensaverLogoAtTop: true,
        screensaverLogoOffset: 12,
        screensaverLogoSize: 150,
        screensaverDescriptionEnabled: true,
        screensaverDescriptionAboveLogo: true,
        screensaverDescriptionLogoGap: 20,
        screensaverShelvesIncludeScreenshots: true,
        screensaverLogoOnScreenshots: false,
        screensaverDwellSeconds: 8,
      }),
      {
        apps: [{ appId: 101, name: "Pony Island", kind: "game", installed: true }],
        idle: { onPower: 300, onBattery: 120 },
        logos: true,
        screenshots: [{ appId: 102, address: "shot:102" }],
      },
    );
    await later(h, 61_000);
    await h.drawOverlay();
    const logo = h.overlayBox.querySelector<HTMLElement>(".ds-screensaver__logo");
    expect(logo?.style.right).toBe("12%");
    expect(logo?.style.top).toBe("12%");
    expect(
      h.overlayBox.querySelector<HTMLElement>(".ds-screensaver__logo-img")?.style.maxWidth,
    ).toBe("57%");
    const description = h.overlayBox.querySelector<HTMLElement>(".ds-screensaver__description");
    expect(description?.textContent).toBe("About 101");
    expect(description?.style.marginBottom).toBe("20px");
    expect(logo?.firstElementChild).toBe(description);
    await later(h, 8_000);
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-screensaver__art")?.getAttribute("src")).toBe(
      "shot:102",
    );
    expect(h.overlayBox.querySelector(".ds-screensaver__logo")).toBeNull();
  });

  it("asks for a slide's description at once and every 400 ms until it comes, for 6 s at most", async () => {
    let ready = false;
    const options = {
      apps: [{ appId: 101, name: "Pony Island", kind: "game", installed: true }] as LibraryApp[],
      idle: { onPower: 300, onBattery: 120 },
      logos: true,
      descriptions: async (appId: number) => (ready ? { short: `About ${appId}` } : {}),
    };
    const fields = saver({ screensaverDescriptionEnabled: true });
    const description = (h: Home) =>
      h.overlayBox.querySelector(".ds-screensaver__description")?.textContent;
    const h = await draw(fields, options);
    await later(h, 61_000);
    await h.drawOverlay();
    await later(h, 300);
    ready = true;
    await later(h, 99);
    expect(description(h)).toBeUndefined();
    await later(h, 1);
    expect(description(h)).toBe("About 101");

    ready = false;
    const late = await draw(fields, options);
    await later(late, 61_000);
    await late.drawOverlay();
    await later(late, 6_000);
    ready = true;
    await later(late, 1_000);
    expect(description(late)).toBeUndefined();
  });

  it("takes an overlay of its own over an open search, the focus back once it closes", async () => {
    const h = await draw(saver({ contextSearchEnabled: true }), {
      idle: { onPower: 300, onBattery: 120 },
      input: true,
    });
    await pressBoth(h, focusCard(h, "a", 102), "BUMPER_LEFT", "BUMPER_RIGHT");
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-search-overlay input")).not.toBeNull();
    await later(h, 61_000);
    expect(h.overlays).toHaveLength(2);
    expect(h.overlays[0]?.open).toBe(false);
    expect(h.overlays[1]).toMatchObject({ open: true, dismissOnInput: true });
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-search-overlay input")).toBeNull();
    expect(h.overlayBox.querySelector(".ds-screensaver__art")).not.toBeNull();
    await later(h, 180);
    expect(h.calls).not.toContain("focus a 102");

    await h.sendInput({ device: "controller", button: 1, name: "B", pressed: true });
    expect(h.overlays[1]?.open).toBe(false);
    expect(h.overlays).toHaveLength(2);
    await later(h, 180);
    expect(h.calls).toContain("focus a 102");
  });

  it("takes an overlay of its own over an open shelf nav", async () => {
    const h = await draw(saver({ sideNavEnabled: true, screensaverStartAfterSeconds: 15 }), {
      idle: { onPower: 300, onBattery: 120 },
    });
    await pressBoth(h, focusCard(h, "a", 102), "BUMPER_LEFT", "BUMPER_LEFT");
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-sidenav")).not.toBeNull();
    await later(h, 16_000);
    expect(h.overlays).toHaveLength(2);
    expect(h.overlays[0]?.open).toBe(false);
    expect(h.overlays[1]).toMatchObject({ open: true, dismissOnInput: true });
    await h.drawOverlay();
    expect(h.overlayBox.querySelector(".ds-sidenav")).toBeNull();
    expect(h.overlayBox.querySelector(".ds-screensaver__art")).not.toBeNull();
  });

  it("goes to the next slide when an image fails, and closes once every slide failed", async () => {
    const h = await draw(saver(), { idle: { onPower: 300, onBattery: 120 }, apps: games(2) });
    await later(h, 61_000);
    for (const expected of ["art:101/hero", "art:102/hero"]) {
      await h.drawOverlay();
      const art = h.overlayBox.querySelector(".ds-screensaver__art") as HTMLImageElement;
      expect(art.getAttribute("src")).toBe(expected);
      await act(async () => art.dispatchEvent(new Event("error")));
      await h.flush();
    }
    await h.drawOverlay();
    const art = h.overlayBox.querySelector(".ds-screensaver__art") as HTMLImageElement;
    await act(async () => art.dispatchEvent(new Event("error")));
    await h.flush();
    expect(h.overlays[0]?.open).toBe(false);
  });

  it("stays off without the Client settings port", async () => {
    const h = await draw(saver());
    await later(h, 120_000);
    expect(h.overlays).toHaveLength(0);
  });
});

describe("the showcase", () => {
  it("walks the shelves' cards after the wait, and stops at input", async () => {
    const h = await draw(
      {
        enabled: true,
        showcaseModeEnabled: true,
        showcaseStartAfterSeconds: 15,
        showcasePanCards: false,
        shelves: [byName("a"), byName("b")],
      },
      { input: true },
    );
    h.calls.length = 0;
    await later(h, 15_000);
    expect(h.calls).toEqual(["focus a 104"]);
    await later(h, 10_000);
    expect(h.calls).toEqual(["focus a 104", "focus b 104"]);
    await h.sendInput({ device: "controller", button: 0, name: "A", pressed: true });
    await later(h, 10_000);
    expect(h.calls).toHaveLength(2);
  });
});
