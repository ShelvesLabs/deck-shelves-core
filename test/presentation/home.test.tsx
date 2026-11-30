// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BOOTS_KEY, boots } from "../../src/home/boots";
import type { AppMenuContext, AppMenuEntry } from "../../src/ports";
import { surpriseModes } from "../../src/visibility/home";
import { memoryStorage } from "../support/fakes";
import { byName, drawHome } from "../support/rows";
import en from "../../texts/en-US.json";

type Doc = Record<string, any>;

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
const six = () => ["a", "b", "c", "d", "e", "f"].map((id) => byName(id));
// No game is hidden in the library, so this shelf stays empty.
const empty = (id: string) => byName(id, { source: { type: "tab", tab: "hidden" } });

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

const shownRows = (h: Awaited<ReturnType<typeof drawHome>>) =>
  Array.from(h.container.querySelectorAll<HTMLElement>(".ds-shelf[data-shelfid]")).map((el) =>
    el.getAttribute("data-shelfid"),
  );

describe("the placed Home", () => {
  it("draws its rows only while the plugin is on and a shelf or a smart shelf is", async () => {
    expect(shownRows(await draw(home(...six())))).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(shownRows(await draw({ ...home(...six()), enabled: false }))).toEqual([]);
    const smartOnly = await draw({
      enabled: true,
      shelves: [byName("a", { hidden: true })],
      smartShelvesEnabled: true,
      smartShelves: [{ id: "m", title: "M", enabled: true, mode: "random_pick" }],
    });
    expect(shownRows(smartOnly)).toEqual(["m"]);
    expect((await draw(home(...six()), { noHome: true })).areas()).toHaveLength(0);
  });

  it("draws Surprise Me's rows of the day, titled by their recipes", async () => {
    const h = await draw({
      ...home(byName("a")),
      smartShelvesEnabled: true,
      smartSurpriseMe: true,
      smartSurpriseMeCount: 5,
      smartShelvesAtBottom: true,
    });
    const day = surpriseModes(5, h.env.clock.now()).map((m) => `surprise_${m}`);
    expect(h.start.features?.home.order().map((r) => r.id)).toEqual(["a", ...day]);
    // A recipe with no game of this library draws nothing, as any empty row.
    const drawn = shownRows(h).slice(1) as string[];
    expect(drawn.length).toBeGreaterThan(0);
    expect(day.filter((id) => drawn.includes(id))).toEqual(drawn);
    for (const id of drawn) {
      const title = h.shelfOf(id).querySelector(".ds-shelf-title")?.textContent;
      expect(title).toBe((en as Doc)[`smart_template_${id.slice("surprise_".length)}`]);
    }
  });

  it("puts the first row that draws on top under plain hiding, the smart rows right under it, held open", async () => {
    const smart = (id: string) => ({
      id,
      title: id.toUpperCase(),
      enabled: true,
      mode: "random_pick",
    });
    const fields = {
      ...home(empty("a"), byName("b"), byName("c")),
      hideRecents: true,
      smartShelvesEnabled: true,
      smartShelves: [smart("s1"), smart("s2")],
    };
    const h = await draw(fields);
    expect(shownRows(h)).toEqual(["b", "s1", "s2", "c"]);
    expect(h.shelfOf("b").querySelector(".ds-shelf-title--locked")).not.toBeNull();
    const unified = await draw({ ...fields, unifiedListEnabled: true });
    expect(shownRows(unified)).toEqual(["b", "c", "s1", "s2"]);
    const bottom = await draw({ ...fields, smartShelvesAtBottom: true });
    expect(shownRows(bottom)).toEqual(["b", "c", "s1", "s2"]);
  });

  it("hides the client's recents row once a row with games shows, also when the place cannot fill it, and the tabs with their switch", async () => {
    const h = await draw({ ...home(...six()), hideRecents: true, hideHomeTabs: true });
    expect([...h.hidden].sort()).toEqual(["recents", "tabs"]);
    const none = await draw({ ...home(empty("a"), empty("b")), hideRecents: true });
    expect([...none.hidden]).toEqual([]);
    const shown = await draw(home(...six()));
    expect([...shown.hidden]).toEqual([]);
    // The test place has no recents row to fill, so the row is hidden as with the option off.
    const unfilled = await draw({
      ...home(...six()),
      hideRecents: true,
      recentsReplaceSource: true,
    });
    expect([...unfilled.hidden]).toEqual(["recents"]);
    await h.close();
    open = open.filter((o) => o !== h);
    expect([...h.hidden]).toEqual([]);
  });

  it("shows the recents row again when the plugin or the switch goes off", async () => {
    const h = await draw({ ...home(...six()), hideRecents: true });
    expect(h.hidden.has("recents")).toBe(true);
    await h.start.features?.preferences.set("hideRecents", false);
    await h.flush();
    expect(h.blocks).toEqual(["hide recents", "show recents"]);
  });

  it("takes the area out when the place fails it, and mounts it again after Retry", async () => {
    const h = await draw(home(...six()));
    const failed = h.areas()[0];
    await act(async () =>
      failed?.failed("The plugin's Home section threw an error while it was drawn."),
    );
    const mounts = h.start.features?.mounts;
    expect(mounts?.failure("home")).toBe(
      "The plugin's Home section threw an error while it was drawn.",
    );
    expect(failed?.removed).toBe(true);
    await act(async () => mounts?.report("home", false));
    expect(h.areas()).toHaveLength(2);
    expect(h.areas()[1]?.removed).toBe(false);
  });

  it("keeps off the Home in Safe Mode", async () => {
    const h = await draw({ ...home(...six()), hideRecents: true }, { safeMode: true });
    expect(h.areas()).toHaveLength(0);
    expect(h.start.features?.safeMode.current()).toBe(true);
    expect(h.start.features?.safeMode.fromBoots()).toBe(false);
  });

  it("asks for the first card's focus with the recents row hidden, and for the recents row otherwise", async () => {
    const hidden = await draw({ ...home(empty("a"), byName("b")), hideRecents: true });
    expect(hidden.nav).toContain("row b");
    const shown = await draw(home(byName("a")));
    expect(shown.nav).toEqual(["recents"]);
  });

  it("asks for the focus back on the last card when the Home is built again", async () => {
    const h = await draw(home(byName("a")));
    await act(async () => {
      h.card("a", 103).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await h.rebuild();
    expect(h.calls).toContain("focus a 103");
  });

  it("asks for the recents row's focus when the plugin is turned off", async () => {
    const h = await draw(home(byName("a")));
    h.nav.length = 0;
    await h.start.features?.preferences.set("enabled", false);
    await h.flush();
    expect(h.nav).toContain("recents");
  });
});

describe("the boots", () => {
  async function bootOnce(storage: ReturnType<typeof memoryStorage>, completes: boolean) {
    const b = boots({ storage, newSession: true, placeAsks: false });
    await b.ready;
    const safe = b.safeMode();
    if (!safe) {
      b.started();
      if (completes) b.completed();
    }
    await Promise.resolve();
    return { safe, b };
  }

  it("turns Safe Mode on after three of six boots did not finish drawing the Home", async () => {
    const storage = memoryStorage();
    const runs = [false, true, false, true, true];
    for (const completes of runs) expect((await bootOnce(storage, completes)).safe).toBe(false);
    expect((await bootOnce(storage, false)).safe).toBe(false);
    const { safe, b } = await bootOnce(storage, true);
    expect(safe).toBe(true);
    expect(b.fromBoots()).toBe(true);
    b.leave();
    await Promise.resolve();
    expect(b.safeMode()).toBe(false);
    expect(await storage.read(BOOTS_KEY)).toEqual({
      started: false,
      completed: false,
      boots: [],
      safeMode: false,
    });
  });

  it("counts nothing on an activation that is not the client's first", async () => {
    const storage = memoryStorage();
    await bootOnce(storage, false);
    const reload = boots({ storage, newSession: false, placeAsks: false });
    await reload.ready;
    expect(await storage.read(BOOTS_KEY)).toMatchObject({ started: true, boots: [] });
    const unknown = boots({ storage, placeAsks: false });
    await unknown.ready;
    unknown.started();
    unknown.completed();
    expect(await storage.read(BOOTS_KEY)).toMatchObject({ started: true, completed: false });
  });
});

describe("the game menu", () => {
  function withEntries() {
    let given: ((context: AppMenuContext) => readonly AppMenuEntry[]) | undefined;
    return {
      entries: (context: AppMenuContext) => given?.(context) ?? [],
      port: {
        entries(provider: (context: AppMenuContext) => readonly AppMenuEntry[]) {
          given = provider;
          return () => {
            given = undefined;
          };
        },
      },
    };
  }
  const ids = (entries: readonly AppMenuEntry[]): unknown[] =>
    entries.map((e) => (e.children ? [e.id, ids(e.children)] : e.id));
  const find = (entries: readonly AppMenuEntry[], id: string): AppMenuEntry | undefined => {
    for (const e of entries) {
      if (e.id === id) return e;
      const inner = e.children && find(e.children, id);
      if (inner) return inner;
    }
    return undefined;
  };

  it("gives a card's entries in the reference's order", async () => {
    const menu = withEntries();
    const h = await draw(
      home(
        byName("a"),
        byName("b", { sort: "manual", manualOrder: [101] }),
        byName("c", { sort: "manual", manualOrder: [102] }),
      ),
      { ports: { appMenu: menu.port } },
    );
    const card = menu.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    expect(ids(card)).toEqual([
      "ds-card-highlight",
      "ds-card-hide",
      ["ds-card-add-shelf", ["ds-card-add-c"]],
      ["ds-card-remove-shelf", ["ds-card-rm-b"]],
      [
        "ds-shelf-root",
        [
          "ds-sort-dir",
          [
            "ds-mgmt",
            [
              "ds-edit",
              "ds-duplicate",
              "ds-collapse",
              "ds-hide",
              "ds-move-up",
              "ds-move-down",
              "ds-delete",
            ],
          ],
          ["ds-display", expect.any(Array)],
          ["ds-visual", expect.any(Array)],
          "ds-decoration",
          ["ds-compose", ["ds-compose-b", "ds-compose-c"]],
        ],
      ],
    ]);
    expect(find(card, "ds-move-up")?.disabled).toBe(true);
    expect(find(card, "ds-move-down")?.disabled).toBe(false);
    for (const id of ["ds-edit", "ds-decoration"]) {
      expect(find(card, id)?.disabled).toBeFalsy();
      expect(find(card, id)?.onSelect).toBeTypeOf("function");
    }
    expect(h.nav).not.toContain("close menus");
  });

  it("gives every app's menu adding and taking out, and the lists the shelves use", async () => {
    const menu = withEntries();
    await draw(
      {
        ...home(
          byName("a", { source: { type: "pinned_games" } }),
          byName("b", { sort: "manual", manualOrder: [101] }),
        ),
        smartShelves: [{ id: "m", title: "M", enabled: true, mode: "random_pick", sort: "manual" }],
      },
      { ports: { appMenu: menu.port } },
    );
    const entries = menu.entries({ appId: 101 });
    expect(ids(entries)).toEqual([
      ["ds-lib-add-shelf", ["ds-lib-add-a", "ds-lib-add-m"]],
      ["ds-lib-remove-shelf", ["ds-lib-rm-b"]],
      ["ds-lib-lists", ["ds-list-pinned"]],
    ]);
  });

  it("saves what an entry changes, a game added turning the shelf to manual order", async () => {
    const menu = withEntries();
    const h = await draw(home(byName("a"), byName("b", { sort: "lastPlayed" })), {
      ports: { appMenu: menu.port },
    });
    const card = menu.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    await act(async () => find(card, "ds-card-add-b")?.onSelect?.());
    await h.flush();
    expect(h.saved().shelves[1]).toMatchObject({
      id: "b",
      sort: "manual",
      manualBaseSort: "lastPlayed",
      manualOrder: [101],
    });
    expect(h.calls).toContain("focus a 101");
    const again = menu.entries({ appId: 102, card: { shelfId: "a", index: 1 } });
    await act(async () => find(again, "ds-card-highlight")?.onSelect?.());
    await h.flush();
    expect(h.saved().shelves[0].highlightedAppIds).toEqual([102]);
    const hide = menu.entries({ appId: 103, card: { shelfId: "a", index: 2 } });
    await act(async () => find(hide, "ds-card-hide")?.onSelect?.());
    await h.flush();
    expect(h.saved().shelves[0].hiddenAppIds).toEqual([103]);
  });

  it("opens the place's menu for a card where it can, and its own menu otherwise", async () => {
    const placed = await draw(home(byName("a")));
    await placed.press(placed.card("a", 101), "START");
    expect(placed.calls).toContain("menu 101 a");
    const own = await draw(home(byName("a")), { ports: { appMenu: undefined } });
    await own.press(own.card("a", 101), "START");
    const items = Array.from(own.container.querySelectorAll('[role="menuitem"]')).map(
      (el) => el.textContent,
    );
    expect(items.slice(0, 2)).toEqual([en.highlight_this, en.hide_from_shelf]);
    expect(own.nav).toContain("close menus");
  });

  it("asks before Delete and Compose, and keeps the tags a game is given", async () => {
    const menu = withEntries();
    const h = await draw(
      {
        ...home(byName("a"), byName("b")),
        shelves: [
          byName("a", {
            source: { type: "filter", filter: { condition: { filter: "customTags" } } },
          }),
          byName("b"),
        ],
      },
      { ports: { appMenu: menu.port } },
    );
    const card = menu.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    await act(async () => find(card, "ds-delete")?.onSelect?.());
    await h.flush();
    expect(h.container.textContent).toContain(en.delete_shelf);
    expect(h.saved()).toEqual({});
    const tags = find(card, "ds-list-tags");
    expect(tags?.label).toBe(en.menu_edit_tags);
    await act(async () => tags?.onSelect?.());
    await h.flush();
    const field = h.container.querySelector<HTMLInputElement>(
      "#ds-game-tags input, input#ds-game-tags",
    );
    expect(field).not.toBeNull();
  });
});

describe("the debug panel", () => {
  it("shows over the Home with advanced mode and its switch on", async () => {
    await draw({
      ...home(byName("a")),
      advancedModeEnabled: true,
      debugOverlayEnabled: true,
      debugOverlayCorner: "tl",
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 650));
    });
    const panel = document.querySelector<HTMLElement>(".ds-debug-panel");
    expect(panel?.textContent).toContain("fps");
    expect(panel?.textContent).toContain("shelves 1");
    expect(panel?.style.top).toBe("8px");
    const off = await draw({ ...home(byName("b")), debugOverlayEnabled: true });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 650));
    });
    expect(off.container.querySelector(".ds-debug-panel")).toBeNull();
  });
});
