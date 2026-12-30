// @vitest-environment jsdom
import type { Result } from "@santojon/resolver";
import React, { act, type ReactElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { BOOTS_KEY, boots } from "../../src/home/boots";
import type { AppMenuContext, AppMenuEntry } from "../../src/ports";
import { firstRow } from "../../src/presentation/home/area";
import { PLUGIN_ID } from "../../src/presentation/screen";
import { focusAfterLeaving } from "../../src/presentation/home/leaving";
import { type HomeRow, surpriseModes } from "../../src/visibility/home";
import { memoryStorage } from "../support/fakes";
import { byName, drawHome, games, hostComponents } from "../support/rows";
import en from "../../i18n/en-US.json";
import type { Doc } from "../../src/settings/values";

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

  it("sets the first row's cards a band lower under plain hiding with its art, the art rising from above the band", async () => {
    const h = await draw({
      ...home(byName("a"), byName("b")),
      hideRecents: true,
      shelfHeroBackground: true,
    });
    const first = h.shelfOf("a");
    expect(first.style.paddingTop).toBe("128px");
    expect(first.querySelector(".ds-hero-box--first")).not.toBeNull();
    expect(h.shelfOf("b").style.paddingTop).toBe("");
    const off = await draw({ ...home(byName("a"), byName("b")), hideRecents: true });
    expect(off.shelfOf("a").style.paddingTop).toBe("");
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

  it("draws the rows as loading while the library lists no game yet, and asks the first row's focus once it does", async () => {
    const h = await draw({ ...home(byName("a"), byName("b")), hideRecents: true }, { apps: [] });
    const placeholders = () =>
      [...h.container.querySelectorAll(".ds-shelf--placeholder")].map((s) =>
        s.getAttribute("data-shelfid"),
      );
    expect(placeholders()).toEqual(["a", "b"]);
    expect(h.nav).toEqual([]);
    await act(async () => h.library.replace(games(14)));
    await h.flush();
    expect(placeholders()).toEqual([]);
    expect(h.nav).toEqual(["row a"]);
  });

  it("picks the first row only once no row is still loading, or 3 s after the rows changed", () => {
    const rows = ["a", "b", "store"].map((id) => ({ id, smart: false }) as HomeRow);
    const result = (state: Result["state"], ids: number[] = []): Result =>
      ({
        ids,
        state,
        absent: [],
        revision: `${state} ${ids.join()}`,
        from: new Map(),
        children: [],
        complete: true,
        cut: [],
      }) as Result;
    const results = new Map([
      ["a", result("loading")],
      ["b", result("loading")],
      ["store", result("ready", [7])],
    ]);
    expect(firstRow(rows, results, false)).toBeUndefined();
    expect(firstRow(rows, results, true)).toBe("a");
    results.set("a", result("empty"));
    results.set("b", result("ready", [1]));
    expect(firstRow(rows, results, false)).toBe("b");
  });

  it("asks for the focus back on the last card when the Home is built again", async () => {
    const h = await draw(home(byName("a")));
    await act(async () => {
      h.card("a", 103).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await h.rebuild();
    expect(h.calls).toContain("focus a 103");
  });

  it("tells the public API the card that holds the focus, and none once it leaves or the area goes", async () => {
    const h = await draw(home(byName("a"), byName("b")));
    const focused = () => h.start.activation?.focusedCard.current();
    const focus = (row: string, appId: number) =>
      act(async () => {
        h.card(row, appId).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      });
    await focus("a", 103);
    expect(focused()).toEqual({ appid: 103, shelfId: "a" });
    await focus("b", 105);
    expect(focused()).toEqual({ appid: 105, shelfId: "b" });
    await act(async () => {
      h.card("b", 105).dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }),
      );
    });
    expect(focused()).toBeNull();
    await focus("a", 103);
    await act(async () => h.start.features?.mounts.report("home", true, "gone"));
    expect(focused()).toBeNull();
  });

  it("tells no card, and runs no card action, on a card that is not a game's", async () => {
    const link = { type: "app", value: "105" };
    const shelf = byName("a", {
      limit: 3,
      sort: "random",
      syntheticCards: [{ position: 0, text: "Go", link }],
    });
    const fields = { ...home(shelf), buttonBindings: { cardHideRemove: "L4" } };
    const h = await draw(fields, { input: "no-keyboard" });
    const focused = () => h.start.activation?.focusedCard.current();
    const focus = (card: Element) =>
      act(async () => void card.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    const press = async () => {
      await h.sendInput({ device: "controller", button: 44, name: "L4", pressed: true });
      await h.sendInput({ device: "controller", button: 44, name: "L4", pressed: false });
      await h.flush();
    };
    const cards = [...h.shelfOf("a").querySelectorAll(".ds-card")];
    const game = cards.find((card) => card.hasAttribute("data-appid")) as Element;
    const others = cards.filter((card) => !card.hasAttribute("data-appid"));
    const appid = Number(game.getAttribute("data-appid"));
    expect(others.map((card) => card.getAttribute("data-ds-card"))).toEqual([
      "decoration",
      "refresh",
      "more",
    ]);
    for (const other of others) {
      await focus(game);
      expect(focused()).toEqual({ appid, shelfId: "a" });
      await focus(other);
      expect(focused()).toBeNull();
      await press();
      expect(h.written).toHaveLength(0);
    }
    await focus(game);
    await press();
    expect((h.saved().shelves as Doc[])[0]?.hiddenAppIds).toEqual([appid]);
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
      "ds-card-why",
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

  it("puts the edition's switches of a shelf's fields after the compatibility icons' one", async () => {
    const menu = withEntries();
    const places = {
      shelfMenuDisplay: () => [{ field: "hideNonSteamBadge", label: "Hide the other mark" }],
    };
    const h = await draw(home(byName("a", { hideNonSteamBadge: true })), {
      ports: { appMenu: menu.port },
      screens: { places },
    });
    const card = menu.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    const display = find(card, "ds-display")?.children ?? [];
    const at = display.findIndex((e) => e.id === "ds-d-compat");
    expect(display[at + 1]).toMatchObject({
      id: "ds-d-hideNonSteamBadge",
      label: "✓ Hide the other mark",
    });
    expect(display).toHaveLength(10);
    await act(async () => display[at + 1]?.onSelect?.());
    await h.flush();
    expect((h.saved().shelves as Doc[])[0]?.hideNonSteamBadge).toBe(false);
    const plain = withEntries();
    await draw(home(byName("a")), { ports: { appMenu: plain.port } });
    const own = plain.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    expect(find(own, "ds-display")?.children).toHaveLength(9);
  });

  const LEVELS = {
    light: { lightModeEnabled: true },
    normal: {},
    advanced: { advancedModeEnabled: true },
  };
  const ALL_ON = {
    ...Object.fromEntries(
      ["matchNativeSize", "highlightFirst", "highlightAll", "highlightRandom", "heroEnabled"]
        .concat(["enableLogo", "enableIcon", "enableDescription", "fullPageShelf"])
        .concat(["descriptionBelowLogo", "hideNewBadge", "hideDiscountBadge", "hideCompatIcons"])
        .concat(["hideSeeMore", "hideRefreshCard"])
        .map((field) => [field, true]),
    ),
    hiddenAppIds: [101],
  };
  const cardAt = async (level: keyof typeof LEVELS, fields: Doc = {}) => {
    const menu = withEntries();
    const shelves = [byName("a", fields), byName("b", { sort: "manual", manualOrder: [101] })];
    const h = await draw(
      { ...home(...shelves), ...LEVELS[level] },
      { ports: { appMenu: menu.port } },
    );
    const card = () => menu.entries({ appId: 101, card: { shelfId: "a", index: 0 } });
    return { h, card };
  };
  const everyday = {
    display: ["ds-d-title", "ds-d-names", "ds-d-status", "ds-d-install"],
    visual: ["ds-v-native", "ds-v-hiFirst"],
  };
  const under = (entries: readonly AppMenuEntry[], id: string) =>
    (find(entries, id)?.children ?? []).map((e) => e.id);

  it("gives a card the entries the level's editor has controls for", async () => {
    const light = (await cardAt("light")).card();
    expect(ids(light).map((e) => (Array.isArray(e) ? e[0] : e))).toEqual(["ds-shelf-root"]);
    expect(under(light, "ds-shelf-root")).toEqual([
      "ds-sort-dir",
      "ds-mgmt",
      "ds-display",
      "ds-visual",
      "ds-decoration",
    ]);
    expect(under(light, "ds-display")).toEqual(everyday.display);
    expect(under(light, "ds-visual")).toEqual(everyday.visual);
    const normal = (await cardAt("normal")).card();
    expect(normal.map((e) => e.id)).toEqual([
      "ds-card-highlight",
      "ds-card-hide",
      "ds-card-remove-shelf",
      "ds-card-why",
      "ds-shelf-root",
    ]);
    expect(find(normal, "ds-compose")).toBeDefined();
    expect(under(normal, "ds-display")).toHaveLength(9);
    expect(under(normal, "ds-visual")).toHaveLength(8);
    const advanced = (await cardAt("advanced")).card();
    const more = under(advanced, "ds-visual").filter(
      (id) => !under(normal, "ds-visual").includes(id),
    );
    expect(more).toEqual(["ds-v-fullpage"]);
  });

  it("keeps an entry that is on at every level until it is turned off there", async () => {
    const { h, card } = await cardAt("light", ALL_ON);
    expect(find(card(), "ds-card-highlight")?.label).toBe(`✓ ${en.remove_highlight}`);
    expect(find(card(), "ds-card-hide")?.label).toBe(en.show_in_shelf);
    expect(under(card(), "ds-display")).toHaveLength(9);
    expect(under(card(), "ds-visual")).toHaveLength(10);
    const above = ["ds-v-descBelow", "ds-v-fullpage", "ds-v-logo", "ds-d-seemore", "ds-card-hide"];
    for (const id of above) {
      await act(async () => find(card(), id)?.onSelect?.());
      await h.flush();
      expect(find(card(), id), id).toBeUndefined();
    }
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
    expect((h.saved().shelves as Doc[])[1]).toMatchObject({
      id: "b",
      sort: "manual",
      manualBaseSort: "lastPlayed",
      manualOrder: [101],
    });
    expect(h.calls).toContain("focus a 101");
    const again = menu.entries({ appId: 102, card: { shelfId: "a", index: 1 } });
    await act(async () => find(again, "ds-card-highlight")?.onSelect?.());
    await h.flush();
    expect((h.saved().shelves as Doc[])[0].highlightedAppIds).toEqual([102]);
    const hide = menu.entries({ appId: 103, card: { shelfId: "a", index: 2 } });
    await act(async () => find(hide, "ds-card-hide")?.onSelect?.());
    await h.flush();
    expect((h.saved().shelves as Doc[])[0].hiddenAppIds).toEqual([103]);
  });

  it("moves the focus to the card or the row that takes a hidden card's place", async () => {
    const menu = withEntries();
    const three = (id: string) => byName(id, { limit: 3 });
    const h = await draw(home(three("a"), three("b"), three("c")), {
      ports: { appMenu: menu.port },
    });
    // What the menu asked for first: the area asks for its first focus again once its rows change.
    const select = async (appId: number, shelfId: string, entry: string) => {
      const from = { calls: h.calls.length, nav: h.nav.length };
      const entries = menu.entries({ appId, card: { shelfId, index: 0 } });
      await act(async () => find(entries, entry)?.onSelect?.());
      await h.flush();
      return [...h.calls.slice(from.calls), ...h.nav.slice(from.nav)][0];
    };
    expect(await select(102, "a", "ds-card-hide")).toBe("focus a 103");
    expect(await select(103, "b", "ds-card-hide")).toBe("focus b 102");
    expect(await select(101, "b", "ds-hide")).toBe("row c");
    expect(await select(101, "c", "ds-hide")).toBe("row a");
    expect(await select(101, "a", "ds-hide")).toBe("recents");
    expect((h.saved().shelves as Doc[]).map((s) => s.hidden === true)).toEqual([true, true, true]);
  });

  it("hides a shelf from its menu as the panel's own command does", async () => {
    const menu = withEntries();
    const fromHome = await draw(home(byName("a"), byName("b")), { ports: { appMenu: menu.port } });
    const entries = menu.entries({ appId: 101, card: { shelfId: "b", index: 0 } });
    await act(async () => find(entries, "ds-hide")?.onSelect?.());
    await fromHome.flush();
    const fromPanel = await draw(home(byName("a"), byName("b")));
    await act(async () => fromPanel.start.features?.commands.toggleHidden("b"));
    await fromPanel.flush();
    expect(fromHome.saved().shelves).toEqual(fromPanel.saved().shelves);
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

  it("opens its own menu when the place answers that it opened nothing", async () => {
    const asked: string[] = [];
    const appMenu = {
      openForCard: (appId: number) => {
        asked.push(`menu ${appId}`);
        return false;
      },
    };
    const h = await draw(home(byName("a")), { ports: { appMenu } });
    await h.press(h.card("a", 101), "START");
    expect(asked).toEqual(["menu 101"]);
    const items = Array.from(h.container.querySelectorAll('[role="menuitem"]')).map(
      (el) => el.textContent,
    );
    expect(items.slice(0, 2)).toEqual([en.highlight_this, en.hide_from_shelf]);
    const opened = await draw(home(byName("a")), {
      ports: { appMenu: { openForCard: () => true } },
    });
    await opened.press(opened.card("a", 101), "START");
    expect(opened.container.querySelectorAll('[role="menuitem"]')).toHaveLength(0);
  });

  it("nests the shelf's submenus in its own menu, as in the place's", async () => {
    const h = await draw(home(byName("a")), { ports: { appMenu: undefined } });
    await h.press(h.card("a", 101), "START");
    const branch = (id: string) =>
      h.container.querySelector<HTMLElement>(`[data-sh-branch="${id}"]`);
    const root = branch("ds-shelf-root");
    if (root) await h.press(root, "OK");
    for (const id of ["ds-mgmt", "ds-display", "ds-visual"]) expect(branch(id)).not.toBeNull();
    const items = Array.from(h.container.querySelectorAll('[role="menuitem"]'));
    expect(items.filter((el) => el.textContent?.includes("›"))).toEqual([]);
  });

  it("draws its own menu in a root of its own on a stack that frames its dialogs", async () => {
    const stack = document.body.appendChild(document.createElement("div"));
    const root = createRoot(stack);
    const dialogs = {
      open: (dialog: ReactElement) => root.render(dialog),
      DialogFrame: (p: { children?: ReactNode }) => <div>{p.children}</div>,
    };
    const ui = { components: { ...hostComponents, dialogs }, react: React };
    const h = await draw(home(byName("a")), { ports: { appMenu: undefined, ui } });
    await h.press(h.card("a", 101), "START");
    const box = stack.querySelector('[role="menu"]')?.closest(".ds-own-menu");
    expect(box?.parentElement?.getAttribute("data-sh-plugin")).toBe(PLUGIN_ID);
    await act(async () => root.unmount());
    stack.remove();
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

describe("the focus after a card leaves the Home", () => {
  it("takes the next card, the one before, then the next row, the row before, or none", () => {
    const cards: Record<string, number[]> = { a: [1, 2, 3], b: [4], c: [5, 6] };
    const after = (shelfId: string, appId: number, rowGoes = false, rows = ["a", "b", "c"]) =>
      focusAfterLeaving({ shelfId, appId, index: 0 }, rowGoes, rows, (row) => cards[row] ?? []);
    expect(after("a", 2)).toEqual({ row: "a", appId: 3 });
    expect(after("a", 3)).toEqual({ row: "a", appId: 2 });
    expect(after("b", 4)).toEqual({ row: "c" });
    expect(after("c", 5, true)).toEqual({ row: "b" });
    expect(after("a", 1, true, ["a"])).toBeUndefined();
    expect(after("recents", 7)).toBeUndefined();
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
