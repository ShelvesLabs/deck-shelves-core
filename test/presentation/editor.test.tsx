// @vitest-environment jsdom
// The shelf and smart shelf editors and "Add shelf", drawn from the panel over the kit's fakes.
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { openEditor } from "../../src/presentation/editor/editor";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import type { Doc, Stored } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const library = () =>
  fakeLibrary(
    games(8, (i) => ({ installed: i < 4 })),
    {
      collections: [
        { id: "c1", name: "Faves", appIds: [101, 102] },
        { id: "c2", name: "Auto", dynamic: true, appIds: [103] },
      ],
      tabs: [
        { id: "all", name: "All Games", appIds: [101, 102, 103] },
        { id: "collections", name: "Collections", appIds: [] },
      ],
    },
  );
const shelf = (id: string, fields: Doc = {}): Doc => ({
  id,
  title: id.toUpperCase(),
  enabled: true,
  limit: 20,
  ...fields,
});
const installed = {
  type: "filter",
  filter: { condition: { match: "all", conditions: [{ filter: "installed" }] } },
};
const manualFilter = { type: "filter", filter: { ...installed.filter, sort: "manual" } };

async function withEditor(fields: Doc, more: Doc = {}) {
  const p = await drawPanel(
    { ...BASE, advancedModeEnabled: true, ...fields },
    { ports: { library: library() }, ...more },
  );
  const resolve = async () => {
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
  };
  const tabs = () =>
    Array.from(p.dialog().querySelectorAll('[role="tab"]')).map((el) => el.textContent?.trim());
  const tab = async (label: string) => {
    const found = Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (el) => el.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no tab ${label} in ${tabs().join(", ")}`);
    await p.click(found);
  };
  const cards = () =>
    Array.from(p.dialog().querySelectorAll<HTMLElement>(".ds-card[data-appid]")).map((el) =>
      Number(el.dataset.appid),
    );
  const choose = async (row: string, option: string) => {
    const label = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label")).find(
      (el) => el.textContent === row,
    );
    const target = label?.closest<HTMLElement>("[aria-haspopup]");
    if (!target) throw new Error(`no list ${row}`);
    await p.click(target);
    await p.click(p.button(option, p.dialog()));
  };
  return { ...p, resolve, tabs, tab, cards, choose };
}

async function openEdit(p: Awaited<ReturnType<typeof withEditor>>) {
  await p.click(p.button(t("actions")));
  await p.click(p.button(t("edit_shelf")));
  await p.resolve();
}

describe("the shelf editor", () => {
  it("opens from the shelf's menu, titled, with the count and the tabs of a tab shelf", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: { type: "tab", tab: "all" } })] });
    await openEdit(p);
    expect(p.dialog().textContent).toContain(t("editing", { name: "A" }));
    expect(p.dialog().textContent).toContain(t("preview_count", { count: 3 }));
    expect(p.tabs()).toEqual([
      t("edit_tab_source"),
      t("edit_tab_additional_filters"),
      t("edit_tab_visual"),
      t("edit_tab_display"),
      t("edit_tab_decoration"),
      t("edit_tab_auto"),
    ]);
    await p.close();
  });

  it("says the library is not available where the place gives none, in place of no match", async () => {
    const fields = { shelves: [shelf("a", { source: { type: "tab", tab: "all" } })] };
    const countWith = async (lib: object | undefined) => {
      const p = await withEditor(fields, { ports: { library: lib } });
      await openEdit(p);
      const count = p.dialog().querySelector(".ds-editor-count")?.textContent;
      await p.close();
      return count;
    };
    expect(await countWith(undefined)).toBe(`⚠️ ${t("place_without_library")}`);
    expect(await countWith(fakeLibrary([]))).toBe(`⚠️ ${t("preview_empty")}`);
  });

  it("tells the place what the open preview reads, and resolves again when the place loads it", async () => {
    const told: string[][] = [];
    const lib = Object.assign(library(), {
      fieldsInUse: (fields: readonly string[]) => told.push([...fields]),
    });
    const source = {
      type: "filter",
      filter: { condition: { filter: "developer", options: { developers: ["North"] } } },
    };
    const p = await drawPanel(
      { ...BASE, shelves: [shelf("a", { source })] },
      { ports: { library: lib } },
    );
    await p.click(p.button(t("actions")));
    await p.click(p.button(t("edit_shelf")));
    await act(async () => {
      await p.env.advance(500);
    });
    const cards = () => p.dialog().querySelectorAll(".ds-card[data-appid]").length;
    expect(told.at(-1)).toContain("game.developers");
    expect(cards()).toBe(0);
    await act(async () => {
      lib.replace(games(8, (i) => ({ developers: i === 0 ? ["North"] : ["South"] })));
      await p.env.advance(0);
    });
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
    expect(cards()).toBe(1);
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(told.at(-1)).toEqual([]);
    await p.close();
  });

  it("resolves the open preview again when a plugin refreshes the source it is on", async () => {
    const source = { type: "external", sourceId: "acme.picks" };
    const p = await withEditor({ shelves: [shelf("a", { source })] });
    let picks = [101];
    let refresh = () => {};
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        api.registerShelfSource({ id: "acme.picks", resolve: () => picks });
        refresh = () => api.refreshShelfSource("acme.picks");
      },
    });
    await openEdit(p);
    expect(p.cards()).toEqual([101]);
    picks = [101, 102];
    await act(async () => refresh());
    await p.resolve();
    expect(p.cards()).toEqual([101, 102]);
    await p.close();
  });

  it("saves with Save, and nothing with Cancel", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await openEdit(p);
    await p.type("Couch");
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.written).toHaveLength(0);
    await openEdit(p);
    await p.type("Couch");
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0]).toMatchObject({
      id: "a",
      title: "Couch",
      source: installed,
    });
    expect(p.toasts.at(-1)).toMatchObject({ body: t("toast_shelf_saved") });
    await p.close();
  });

  it("ends with Save and then Cancel after the preview, the focus on the title", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await openEdit(p);
    const dialog = p.dialog();
    const save = p.button(t("save"), dialog);
    const cancel = p.button(t("cancel"), dialog);
    const preview = dialog.querySelector(".ds-card");
    const focused = document.activeElement;
    expect(save.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(preview?.compareDocumentPosition(save)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const field = dialog.querySelector("input");
    await p.close();
    expect(field?.closest(".sh-modal")).not.toBeNull();
    expect(focused?.contains(field)).toBe(true);
  });

  it("shows the filter tabs of a filter shelf joined with the Store while online is on", async () => {
    const source = { type: "composite", combine: "union", sources: [installed, { type: "store" }] };
    const p = await withEditor({ onlineFeaturesEnabled: true, shelves: [shelf("a", { source })] });
    await openEdit(p);
    expect(p.tabs().slice(0, 3)).toEqual([
      t("edit_tab_source"),
      t("edit_tab_filters"),
      t("edit_tab_online_filters"),
    ]);
    await p.tab(t("edit_tab_online_filters"));
    expect(p.dialog().textContent).toContain(t("composite_post_filter_title"));
    await p.close();
  });

  it("puts the placed games first and marks those the source does not hold", async () => {
    const p = await withEditor({
      shelves: [shelf("a", { source: manualFilter, manualOrder: [103, 107] })],
    });
    await openEdit(p);
    expect(p.cards()).toEqual([103, 101, 102, 104, 107]);
    const added = p.dialog().querySelector('.ds-card[data-appid="107"] .ds-card-selection--added');
    expect(added).not.toBeNull();
    await p.close();
  });

  it("grabs a card with A under a manual sort and moves it with the D-pad", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: manualFilter })] });
    await openEdit(p);
    const card = p.dialog().querySelector<HTMLElement>('.ds-card[data-appid="101"]') as HTMLElement;
    await act(async () => {
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await act(async () => {
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(p.cards().slice(0, 2)).toEqual([102, 101]);
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0].manualOrder).toEqual([102, 101, 103, 104]);
    await p.close();
  });

  it("offers the source types in order and starts a collection on its first one, titled by it", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await openEdit(p);
    await p.choose(t("source"), t("source_collection"));
    expect(p.dialog().querySelector("input")?.value).toBe("Faves");
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0]).toMatchObject({
      title: "Faves",
      source: { type: "collection", collectionId: "c1" },
    });
    await p.close();
  });

  it("adds a second source with the way they combine", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: { type: "tab", tab: "all" } })] });
    await openEdit(p);
    await p.click(p.button(`+ ${t("composite_add_source")}`, p.dialog()));
    expect(p.dialog().textContent).toContain(`${t("composite_source_label")} 2`);
    expect(p.dialog().textContent).toContain(t("composite_combine_label"));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0].source).toMatchObject({
      type: "composite",
      combine: "union",
      sources: [
        { type: "tab", tab: "all" },
        { type: "collection", collectionId: "c1" },
      ],
    });
    await p.close();
  });

  it("orders by a plugin's field declared for sorting, named after its provider", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: { type: "tab", tab: "all" } })] });
    p.start.activation?.runtime.global.api.registerDataProvider({
      id: "acme",
      displayName: "Acme",
      fields: [
        {
          id: "acme.rating",
          displayName: "Rating",
          scope: "game",
          type: "number",
          uses: ["sort"],
          dependsOnAccount: false,
        },
        {
          id: "acme.tag",
          displayName: "Tag",
          scope: "game",
          type: "string",
          uses: ["filter"],
          dependsOnAccount: false,
        },
      ],
      resolve: async () => ({ cells: {}, complete: true }),
    });
    await p.flush();
    await openEdit(p);
    const rating = t("plugin_entry_name", { provider: "Acme", name: "Rating" });
    const order = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label"))
      .find((el) => el.textContent === t("filter_mode"))
      ?.closest(".sh-row")
      ?.querySelector<HTMLElement>("[aria-haspopup]");
    await p.click(order as HTMLElement);
    await p.click(p.button(rating, p.dialog()));
    expect(p.dialog().textContent).not.toContain(
      t("plugin_entry_name", { provider: "Acme", name: "Tag" }),
    );
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0]).toMatchObject({ sort: "acme.rating" });
    await p.close();
  });

  it("offers a plugin's sort key no longer listed only on the shelf that sorts by it", async () => {
    const tab = { type: "tab", tab: "all" };
    const offered = async (sort: string) => {
      const p = await withEditor({ shelves: [shelf("a", { source: tab, sort })] });
      p.start.activation?.runtime.global.api.registerDataProvider({
        id: "acme",
        displayName: "Acme",
        fields: [
          {
            id: "acme.rating",
            displayName: "Rating",
            scope: "game",
            type: "number",
            uses: [],
            dependsOnAccount: false,
          },
        ],
        aliases: [
          {
            sortKey: "acme.best",
            displayName: "Best first",
            parts: [{ field: "acme.rating" }],
            listed: false,
          },
        ],
        resolve: async () => ({ cells: {}, complete: true }),
      });
      await p.flush();
      await openEdit(p);
      const row = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label"))
        .find((el) => el.textContent === t("filter_mode"))
        ?.closest(".sh-row");
      const box = row?.querySelector<HTMLElement>("[aria-haspopup]") as HTMLElement;
      const shown = box.textContent;
      await p.click(box);
      const options = Array.from(p.dialog().querySelectorAll<HTMLElement>("[role='option']"));
      const names = options.map((o) => o.textContent?.replace(/^✓/, "").trim() ?? "");
      await p.close();
      return { shown, names };
    };
    const using = await offered("acme.best");
    expect(using.shown).toContain("Best first");
    expect(using.names).toContain("Best first");
    const other = await offered("recent");
    expect(other.names.length).toBeGreaterThan(1);
    expect(other.names).not.toContain("Best first");
    expect(other.names.join()).not.toContain("Rating");
  });

  it("offers how long a random order holds only under a random order, and saves the choice", async () => {
    const tab = { type: "tab", tab: "all" };
    const recent = await withEditor({ shelves: [shelf("a", { source: tab, sort: "recent" })] });
    await openEdit(recent);
    expect(recent.dialog().textContent).not.toContain(t("sort_random_hold"));
    await recent.close();
    const p = await withEditor({ shelves: [shelf("a", { source: tab, sort: "random" })] });
    await openEdit(p);
    expect(p.dialog().textContent).toContain(t("sort_random_hold_24"));
    await p.choose(t("sort_random_hold"), t("sort_random_hold_6"));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0]).toMatchObject({ sort: "random", randomHoldHours: 6 });
    await p.close();
  });

  it("saves a filter source's tree as a saved filter", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await openEdit(p);
    await p.tab(t("edit_tab_filters"));
    await p.click(p.button(t("saved_filter_save_current"), p.dialog()));
    await p.type("Mine", 1);
    await p.click(p.button(t("saved_filter_save"), p.dialog()));
    expect((p.saved().savedFilters as Doc[]).at(-1)).toMatchObject({
      name: "Mine",
      condition: installed.filter.condition,
    });
    expect(p.toasts.at(-1)).toMatchObject({ body: t("toast_filter_saved") });
    await p.close();
  });

  it("keeps the edition's row in the Display tab, and the hidden games off clears them", async () => {
    const p = await withEditor(
      { shelves: [shelf("a", { source: installed, hiddenAppIds: [101] })] },
      {
        screens: {
          places: {
            shelfDisplay: (_f: unknown, d: { get(k: string): unknown }) => (
              <span>edition row {String(d.get("hideShelfTitle"))}</span>
            ),
          },
        },
      },
    );
    await openEdit(p);
    await p.tab(t("edit_tab_display"));
    expect(p.dialog().textContent).toContain("edition row false");
    await p.click(p.row(t("edit_hidden_games")));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0].hiddenAppIds).toBeUndefined();
    await p.close();
  });
});

describe("the smart shelf editor", () => {
  it("draws the recipe's parameters, and starts another recipe's over", async () => {
    const p = await withEditor({});
    const smart = { id: "quick", title: "Quick", mode: "quick_play", enabled: true };
    await act(async () => openEditor(p.screen(), smart, { kind: "smart", mode: "edit" }));
    await p.resolve();
    expect(p.tabs()).toEqual([
      t("edit_tab_source"),
      t("edit_tab_smart_short"),
      t("edit_tab_additional_filters"),
      t("edit_tab_visual"),
      t("edit_tab_display"),
      t("edit_tab_auto"),
    ]);
    await p.tab(t("edit_tab_smart_short"));
    expect(p.dialog().textContent).toContain(t("smart_param_max_playtime"));
    expect(p.dialog().textContent).toContain(t("smart_param_min_deck_level"));
    await p.close();
  });
});

describe("adding a shelf", () => {
  it("opens the editor on a template's draft with its tab, and adds it first", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await p.click(p.button(t("add_shelf")));
    expect(p.dialog().textContent).toContain(t("create_shelf_modal_title"));
    await p.click(p.button(t("template_favorites"), p.dialog()));
    await p.resolve();
    expect(p.dialog().textContent).toContain(t("editing", { name: t("template_favorites") }));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.source)).toEqual([
      { type: "tab", tab: "favorites" },
      installed,
    ]);
    expect(p.toasts.at(-1)).toMatchObject({ body: t("toast_shelf_created") });
    await p.close();
  });

  it("offers the shelf in my language, the dubbed and subtitled ones while online is on, and opens its draft", async () => {
    const offline = await withEditor({ shelves: [] });
    await offline.click(offline.button(t("add_shelf")));
    expect(offline.dialog().textContent).toContain(t("template_my_language"));
    expect(offline.dialog().textContent).not.toContain(t("template_my_language_audio"));
    await offline.close();
    const p = await withEditor({ shelves: [], onlineFeaturesEnabled: true });
    await p.click(p.button(t("add_shelf")));
    expect(p.dialog().textContent).toContain(t("template_my_language_subtitles"));
    await p.click(p.button(t("template_my_language_audio"), p.dialog()));
    await p.resolve();
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0]?.source).toEqual({
      type: "filter",
      filter: {
        sort: "alphabetical",
        condition: {
          match: "all",
          conditions: [{ filter: "gameLanguage", options: { language: "current", audio: true } }],
        },
      },
    });
    await p.close();
  });

  it("keeps Save off on a blank shelf until a library section is picked", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await p.click(p.button(t("add_shelf")));
    await p.click(p.button(t("template_blank"), p.dialog()));
    await p.resolve();
    const save = () => p.button(t("save"), p.dialog());
    expect(p.dialog().textContent).toContain(t("source_tab_to_pick"));
    expect(save().getAttribute("aria-disabled")).toBe("true");
    await p.click(save());
    expect(p.written).toHaveLength(0);
    await p.choose(t("source_tab"), "All Games");
    expect(p.dialog().textContent).not.toContain(t("source_tab_to_pick"));
    await p.click(save());
    expect((p.saved().shelves as Doc[])[0]?.source).toEqual({ type: "tab", tab: "all" });
    await p.close();
  });

  it("says under the Hidden section that the place leaves the hidden games out", async () => {
    const fields = { shelves: [shelf("a", { source: { type: "tab", tab: "hidden" } })] };
    const said = (p: { dialog(): HTMLElement }) =>
      (p.dialog().textContent ?? "").includes(t("filter_hidden_unavailable"));
    const leftOut = Object.assign(library(), { tellsHidden: () => false });
    const p = await withEditor(fields, { ports: { library: leftOut } });
    await openEdit(p);
    expect(said(p)).toBe(true);
    await p.choose(t("source_tab"), "All Games");
    expect(said(p)).toBe(false);
    await p.close();
    const told = await withEditor(fields);
    await openEdit(told);
    expect(said(told)).toBe(false);
    await told.close();
  });

  it("adds a smart shelf first from the smart list, on the Smart tab", async () => {
    const office = { id: "office", title: "Office", mode: "quick_play", enabled: true };
    const p = await withEditor({ smartShelvesEnabled: true, smartShelves: [office] });
    await p.click(p.button(t("smart_add_shelf")));
    await p.click(p.button(t("smart_template_daily_pick"), p.dialog()));
    await p.resolve();
    expect(p.tabs()[1]).toBe(t("edit_tab_smart_short"));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().smartShelves as Doc[]).map((s: Doc) => s.mode)).toEqual([
      "daily_pick",
      "quick_play",
    ]);
    expect((p.saved().smartShelves as Doc[])[0]).toMatchObject({
      title: t("smart_template_daily_pick"),
      sort: "random",
      condition: { match: "all", conditions: [{ filter: "hidden", options: { mode: "exclude" } }] },
    });
    expect(p.toasts.at(-1)).toMatchObject({ body: t("toast_shelf_created") });
    await p.close();
  });

  it("asks where a play-together template's games come from", async () => {
    const p = await withEditor({ shelves: [shelf("a", { source: installed })] });
    await p.click(p.button(t("add_shelf")));
    await p.click(p.button(t("template_local_coop"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("template_origin_title"));
    await p.click(p.button(t("template_origin_library"), p.dialog()));
    await p.resolve();
    await p.click(p.button(t("save"), p.dialog()));
    const condition = p.saved().shelves?.[0]?.source?.filter?.condition as Stored;
    expect(condition.conditions?.[0]).toEqual({
      filter: "multiplayerType",
      options: { kind: "local_coop" },
    });
    await p.close();
  });
});
