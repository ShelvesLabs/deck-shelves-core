// @vitest-environment jsdom
// The condition editor in a shelf editor's filter tabs, drawn from the panel over the kit's fakes,
// against the states of the 3.4.2 condition editor.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { conditionOf, FILTER_TYPES, TYPE_TEXTS } from "../../src/editor/conditions";
import type { AppLanguages, LibraryApp } from "../../src/ports";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import type { Doc, Stored } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

let frames: FrameRequestCallback[] = [];
let savedFrame: typeof window.requestAnimationFrame;
beforeEach(() => {
  frames = [];
  savedFrame = window.requestAnimationFrame;
  window.requestAnimationFrame = (cb) => frames.push(cb);
});
let drawn: (() => Promise<void>) | undefined;
afterEach(async () => {
  window.requestAnimationFrame = savedFrame;
  await drawn?.();
  drawn = undefined;
});

const apps = (): LibraryApp[] =>
  games(4, (i) => ({
    installed: i < 2,
    developers: [["Valve"], ["Nintendo", "Valve"], ["Atlus"], []][i] as string[],
    publishers: [["Sega"], [], ["Sega"], ["Bandai"]][i] as string[],
  }));

const filterShelf = (condition?: Doc, more: Doc = {}) => ({
  id: "a",
  title: "A",
  enabled: true,
  limit: 20,
  source: { type: "filter", filter: condition ? { condition } : {} },
  ...more,
});

const COLLECTIONS = [{ id: "c1", name: "RPGs", appIds: [101] }];
const TABS: never[] = [];

async function withFilters(
  condition?: Doc,
  doc: Doc = {},
  more: { apps?: LibraryApp[]; library?: Doc; options?: PanelOptions } = {},
) {
  const library = Object.assign(
    fakeLibrary(more.apps ?? apps(), { collections: more.apps ? [] : COLLECTIONS, tabs: TABS }),
    more.library ?? {},
  );
  const options = more.options ?? {};
  const p = await drawPanel(
    { ...BASE, advancedModeEnabled: true, shelves: [filterShelf(condition)], ...doc },
    { ...options, ports: { ...options.ports, library } },
  );
  const flushFrames = async () => {
    await act(async () => {
      for (const frame of frames.splice(0)) frame(0);
    });
  };
  const click = async (element: HTMLElement) => {
    await p.click(element);
    await flushFrames();
  };
  await p.click(p.button(t("actions")));
  await p.click(p.button(t("edit_shelf")));
  await act(async () => {
    await p.env.advance(500);
  });
  const tabs = () => Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]'));
  const filtersTab = tabs().find((el) => el.textContent?.trim() === t("edit_tab_filters"));
  if (filtersTab) await click(filtersTab);
  const headers = (within: ParentNode = p.dialog()) =>
    Array.from(within.querySelectorAll<HTMLElement>(".ds-condition > .sh-collapsible__header"));
  const title = (header: HTMLElement) =>
    header.querySelector(".sh-collapsible__title > span")?.textContent;
  const mark = (header: HTMLElement) =>
    header.querySelector(".ds-condition-mark")?.getAttribute("aria-label");
  const isOpen = (header: HTMLElement) => header.getAttribute("aria-expanded") === "true";
  const boxOf = (header: HTMLElement) => header.closest(".ds-condition") as HTMLElement;
  /** The headers of the conditions a row holds. */
  const innerHeaders = (box: HTMLElement) => headers(box).filter((h) => boxOf(h) !== box);
  const labelled = (label: string, within: ParentNode = p.dialog()) =>
    within.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  const adds = () =>
    Array.from(
      p.dialog().querySelectorAll<HTMLElement>(`[aria-label="${t("filter_condition_add")}"]`),
    );
  /** The list row labelled `row`, inside `within`. */
  const listRow = (row: string, within: ParentNode = p.dialog()) => {
    const label = Array.from(within.querySelectorAll<HTMLElement>(".sh-row__label")).find(
      (el) => el.textContent === row,
    );
    const target = label?.closest<HTMLElement>("[aria-haspopup]");
    if (!target) throw new Error(`no list ${row}`);
    return target;
  };
  /** Picks an option of the row labelled `row`, inside `within`. */
  const choose = async (row: string, option: string, within: ParentNode = p.dialog()) => {
    await click(listRow(row, within));
    await click(p.button(option, p.dialog()));
  };
  const save = async () => {
    await click(p.button(t("save"), p.dialog()));
    const stored = p.screen().facade.document.current()?.shelves?.[0] as Stored | undefined;
    return stored?.source?.filter?.condition as Stored & { conditions: Stored[] };
  };
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await p.close();
  };
  drawn = close;
  return {
    ...p,
    close,
    click,
    headers,
    title,
    mark,
    isOpen,
    boxOf,
    innerHeaders,
    labelled,
    adds,
    listRow,
    choose,
    save,
    flushFrames,
  };
}

describe("the condition editor", () => {
  it("adds an installed condition, open, with the focus on its header", async () => {
    const p = await withFilters();
    await p.click(p.adds()[0] as HTMLElement);
    const [header] = p.headers();
    expect(p.title(header as HTMLElement)).toBe(t("filter_type_installed"));
    expect(p.isOpen(header as HTMLElement)).toBe(true);
    expect(document.activeElement).toBe(header);
    await p.click(p.button(t("filter_group_mode_or"), p.dialog()));
    expect(await p.save()).toEqual({
      match: "any",
      conditions: [{ filter: "installed", options: {} }],
    });
    await p.close();
  });

  it("after a removal focuses the condition above, below, then add", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "installed" }, { filter: "favorites" }, { filter: "nonSteam" }],
    });
    const removeAt = async (i: number) => {
      const header = p.headers()[i] as HTMLElement;
      if (!p.isOpen(header)) await p.click(header);
      await p.click(p.labelled(t("remove"), p.boxOf(header)) as HTMLElement);
    };
    await removeAt(1);
    expect(document.activeElement).toBe(p.headers()[0]);
    await removeAt(0);
    expect(p.title(p.headers()[0] as HTMLElement)).toBe(t("filter_type_non_steam"));
    expect(document.activeElement).toBe(p.headers()[0]);
    await removeAt(0);
    expect(document.activeElement).toBe(p.adds()[0]);
    await p.close();
  });

  it("keeps each condition open or closed when another one goes", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "installed" }, { filter: "favorites" }, { filter: "nonSteam" }],
    });
    await p.click(p.headers()[2] as HTMLElement);
    await p.click(p.headers()[0] as HTMLElement);
    await p.click(p.labelled(t("remove"), p.boxOf(p.headers()[0] as HTMLElement)) as HTMLElement);
    expect(p.headers().map(p.isOpen)).toEqual([false, true]);
    await p.close();
  });

  it("shows a single condition as a list joined by all", async () => {
    const p = await withFilters({ filter: "favorites" });
    expect(p.headers().map(p.title)).toEqual([t("filter_type_favorites")]);
    expect(p.button(t("filter_group_mode_and"), p.dialog()).querySelector("svg")).not.toBeNull();
    await p.close();
  });

  it("negates a condition, names it while closed and switches type keeping the negation", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "nameIncludes", options: { text: "zelda" } }],
    });
    const header = () => p.headers()[0] as HTMLElement;
    expect(p.title(header())).toBe(`${t("filter_type_name_includes")} · zelda`);
    await p.click(header());
    await p.click(p.labelled(t("filter_condition_negate")) as HTMLElement);
    expect(p.labelled(t("filter_condition_unnegate"))).not.toBeNull();
    expect(p.title(header())).toBe(
      `${t("filter_condition_negated", { type: t("filter_type_name_includes") })} · zelda`,
    );
    await p.choose(t("filter_condition_type"), t("filter_type_favorites"));
    expect(await p.save()).toEqual({
      match: "all",
      conditions: [{ filter: "favorites", options: {}, negate: true }],
    });
    await p.close();
  });

  it("marks each condition complete or incomplete beside its arrow", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "nameIncludes", options: { text: "" } }, { filter: "installed" }],
    });
    expect(p.headers().map(p.mark)).toEqual([
      t("filter_condition_incomplete"),
      t("filter_condition_complete"),
    ]);
    await p.close();
  });

  it("offers the online types only through their gates, marked online", async () => {
    const closed = await withFilters({ match: "all", conditions: [{ filter: "installed" }] });
    await closed.click(closed.headers()[0] as HTMLElement);
    const listOf = async (q: typeof closed) => {
      const label = Array.from(q.dialog().querySelectorAll<HTMLElement>(".sh-row__label")).find(
        (el) => el.textContent === t("filter_condition_type"),
      );
      await q.click(label?.closest<HTMLElement>("[aria-haspopup]") as HTMLElement);
      return Array.from(q.dialog().querySelectorAll<HTMLElement>("[role='option']"));
    };
    const names = (options: HTMLElement[]) =>
      options.map((o) => o.textContent?.replace(/^✓/, "").trim() ?? "");
    const off = await listOf(closed);
    expect(names(off)).not.toContain(t("filter_type_genres"));
    expect(names(off)).not.toContain(t("filter_type_discount"));
    const sorted = [...names(off)].sort(new Intl.Collator("en-US").compare);
    expect(names(off)).toEqual(sorted);
    await closed.close();
    const open = await withFilters(
      { match: "all", conditions: [{ filter: "installed" }] },
      { onlineFeaturesEnabled: true },
    );
    await open.click(open.headers()[0] as HTMLElement);
    const on = await listOf(open);
    const genres = on.find((o) => o.textContent?.trim() === t("filter_type_genres"));
    expect(genres?.querySelector("svg")).not.toBeNull();
    expect(names(on)).not.toContain(t("filter_type_discount"));
    await open.close();
  });

  it("says under Visibility that the place leaves the hidden games out, and keeps the filter", async () => {
    const stored = { match: "all", conditions: [{ filter: "hidden", options: { mode: "only" } }] };
    const drawnWith = async (library: Doc) => {
      const p = await withFilters(stored, {}, { library });
      await p.click(p.headers()[0] as HTMLElement);
      const said = (p.dialog().textContent ?? "").includes(t("filter_hidden_unavailable"));
      const kept = await p.save();
      await p.close();
      return [said, kept];
    };
    expect(await drawnWith({ tellsHidden: () => false })).toEqual([true, stored]);
    expect(await drawnWith({ tellsHidden: () => true })).toEqual([false, stored]);
    expect(await drawnWith({})).toEqual([false, stored]);
  });

  it("starts each official type with its options and draws its fields", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "installed" }] });
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("filter_condition_type"), t("filter_type_hidden"));
    expect(p.dialog().textContent).toContain(t("filter_hidden_exclude"));
    await p.choose(t("filter_type_hidden"), t("filter_hidden_only"));
    await p.choose(t("filter_condition_type"), t("filter_type_deck_compatibility"));
    const unsupported = p.row(t("compat_unsupported"));
    expect(unsupported.getAttribute("aria-checked")).toBe("false");
    await p.click(unsupported);
    expect(await p.save()).toEqual({
      match: "all",
      conditions: [
        {
          filter: "deckCompatibility",
          options: { levels: ["verified", "playable", "unsupported"] },
        },
      ],
    });
    await p.close();
  });

  it("reads typed values as the reference did", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "appIdList" }] });
    await p.click(p.headers()[0] as HTMLElement);
    await p.type("10, x, -3, 20", 1);
    await p.choose(t("filter_condition_type"), t("filter_type_purchase_date"));
    await p.type("2024-03-05", 1);
    const saved = await p.save();
    expect(saved.conditions[0]).toEqual({
      filter: "purchaseDate",
      options: { op: "after", ts: Date.parse("2024-03-05") / 1000 },
    });
    await p.close();
  });

  it("offers the friends' window below a day, keeping a stored number of days", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [
        { filter: "friendsPlayedRecently", options: { days: 9 } },
        { filter: "friendsPlayedRecently", options: { days: 0.25 } },
      ],
    });
    const window = async (at: number) => {
      await p.click(p.headers()[at] as HTMLElement);
      return p.boxOf(p.headers()[at] as HTMLElement).querySelector<HTMLElement>("[role='slider']");
    };
    const left = async (slider: HTMLElement) => {
      await act(async () => {
        slider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      });
    };
    const nine = (await window(0)) as HTMLElement;
    expect(nine.getAttribute("aria-valuetext")).toBe("9 d");
    const quarter = (await window(1)) as HTMLElement;
    expect(quarter.getAttribute("aria-valuetext")).toBe("6 h");
    await left(quarter);
    expect(quarter.getAttribute("aria-valuetext")).toBe("1 h");
    await left(quarter);
    expect(quarter.getAttribute("aria-valuetext")).toBe("15 min");
    const saved = await p.save();
    expect(saved.conditions.map((c) => c.options)).toEqual([{ days: 9 }, { days: 15 / 1440 }]);
    await p.close();
  });

  it("lists the library's developers sorted, two to a line, and its publishers", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "developer" }] });
    await p.click(p.headers()[0] as HTMLElement);
    const grid = p.dialog().querySelector(".ds-pick-grid") as HTMLElement;
    expect(Array.from(grid.querySelectorAll(".ds-pick-label"), (e) => e.textContent)).toEqual([
      "Atlus",
      "Nintendo",
      "Valve",
    ]);
    await p.click(p.button("·Valve", grid));
    expect(p.title(p.headers()[0] as HTMLElement)).toBe(`${t("filter_type_developer")} · Valve`);
    await p.choose(t("filter_condition_type"), t("filter_type_publisher"));
    expect(p.row("Bandai")).toBeDefined();
    expect(p.row("Sega")).toBeDefined();
    await p.close();
  });

  it("names the collection, with Select first while none of them is picked", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "collection" }] });
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("filter_collection_label"), "RPGs");
    expect(p.title(p.headers()[0] as HTMLElement)).toBe(`${t("filter_type_collection")} · RPGs`);
    expect(p.mark(p.headers()[0] as HTMLElement)).toBe(t("filter_condition_complete"));
    await p.close();
  });

  it("lists the library folders with their kinds and the Steam features by name", async () => {
    const p = await withFilters(
      { match: "all", conditions: [{ filter: "libraryLocation" }, { filter: "storeCategory" }] },
      {},
      {
        library: {
          folders: async () => [
            { id: "0", name: "Internal", kind: "internal", mounted: true },
            { id: "1", name: "Card", kind: "external", mounted: false },
          ],
          featureNames: () => ({ "2": "Single-player" }),
        },
      },
    );
    await p.click(p.headers()[0] as HTMLElement);
    await p.flush();
    const list = p.dialog().querySelector(".ds-pick-list") as HTMLElement;
    expect(list.textContent).toContain("Internal");
    expect(list.textContent).toContain(`Card${t("filter_library_location_unmounted")}`);
    expect(list.querySelectorAll("svg")).toHaveLength(2);
    await p.click(p.headers()[1] as HTMLElement);
    await p.click(p.row("Single-player"));
    expect(p.row("61")).toBeDefined();
    const saved = await p.save();
    expect(saved.conditions[1]).toEqual({ filter: "storeCategory", options: { ids: [2] } });
    await p.close();
  });

  it("says when there are no folders or no developers to pick", async () => {
    const p = await withFilters(
      { match: "all", conditions: [{ filter: "libraryLocation" }] },
      {},
      { apps: [] },
    );
    await p.click(p.headers()[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("filter_library_location_empty"));
    await p.choose(t("filter_condition_type"), t("filter_type_developer"));
    expect(p.dialog().textContent).toContain(t("filter_developer_empty"));
    await p.close();
  });
});

describe("every official type", () => {
  it("draws from the type list with its own name and fields", async () => {
    const p = await withFilters(
      { match: "all", conditions: [{ filter: "installed" }] },
      { onlineFeaturesEnabled: true },
    );
    await p.click(p.headers()[0] as HTMLElement);
    const offline = new Set(["discount", "priceRange"]);
    for (const type of FILTER_TYPES.filter((x) => !offline.has(x) && x !== "installed")) {
      await p.choose(t("filter_condition_type"), t(TYPE_TEXTS[type] as string));
      const header = p.headers()[0] as HTMLElement;
      expect(p.title(header)?.startsWith(t(TYPE_TEXTS[type] as string))).toBe(true);
      // A row that holds others offers only the grouping types: go back through installed.
      if (type === "group") await p.choose(t("filter_condition_type"), t("filter_type_installed"));
    }
    await p.close();
  });

  it("applies a saved filter closed, the focus on the row it came from", async () => {
    const p = await withFilters(
      { match: "all", conditions: [{ filter: "installed" }] },
      {
        schemaVersion: 3,
        savedFilters: [
          {
            id: "f1",
            name: "Couch",
            condition: {
              match: "any",
              conditions: [{ filter: "favorites" }, { filter: "nonSteam" }],
            },
          },
        ],
      },
    );
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("saved_filter_apply"), "Couch");
    expect(p.headers().map(p.title)).toEqual([
      t("filter_type_favorites"),
      t("filter_type_non_steam"),
    ]);
    expect(p.headers().map(p.isOpen)).toEqual([false, false]);
    expect(document.activeElement).toBe(p.listRow(t("saved_filter_apply")));
    await p.close();
  });
});

describe("conditions holding others", () => {
  it("applies a saved filter inside a group, the focus on that group's row", async () => {
    const p = await withFilters(
      { match: "all", conditions: [{ match: "all", conditions: [{ filter: "installed" }] }] },
      {
        schemaVersion: 3,
        savedFilters: [
          {
            id: "f1",
            name: "Couch",
            condition: { match: "any", conditions: [{ filter: "favorites" }] },
          },
        ],
      },
    );
    await p.click(p.headers()[0] as HTMLElement);
    const group = p.boxOf(p.headers()[0] as HTMLElement);
    await p.choose(t("saved_filter_apply"), "Couch", group);
    expect(p.innerHeaders(group).map(p.title)).toEqual([t("filter_type_favorites")]);
    expect(document.activeElement).toBe(p.listRow(t("saved_filter_apply"), group));
    await p.close();
  });
  it("adds inside a nested group and keeps the grouping types on offer", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ match: "all", conditions: [] }, { filter: "installed" }],
    });
    await p.click(p.headers()[0] as HTMLElement);
    const inner = p.boxOf(p.headers()[0] as HTMLElement);
    await p.click(p.labelled(t("filter_condition_add"), inner) as HTMLElement);
    expect(document.activeElement).toBe(p.innerHeaders(inner)[0]);
    expect(p.dialog().textContent).toContain(t("filter_condition_type_locked"));
    await p.choose(t("filter_condition_type"), t("filter_type_weighted"));
    const saved = await p.save();
    expect(saved.conditions[0]).toEqual({
      filter: "weightedFilter",
      options: { conditions: [{ filter: "installed", options: {} }], weights: [1], threshold: 1 },
    });
    await p.close();
  });

  it("keeps the weights beside the conditions and the threshold within their count", async () => {
    const two = [{ filter: "installed" }, { filter: "favorites" }];
    const p = await withFilters({
      match: "all",
      conditions: [
        { filter: "weightedFilter", options: { conditions: two, weights: [2, 3], threshold: 1 } },
      ],
    });
    await p.click(p.headers()[0] as HTMLElement);
    const box = p.boxOf(p.headers()[0] as HTMLElement);
    expect(box.textContent).toContain(t("filter_weighted_hint"));
    expect(box.textContent).not.toContain(t("filter_group_mode_and"));
    const slider = box.querySelector<HTMLElement>("[role='slider']");
    expect(slider?.getAttribute("aria-valuemax")).toBe("2");
    const inner = p.innerHeaders(box);
    await p.click(inner[0] as HTMLElement);
    await p.click(p.labelled(t("remove"), p.boxOf(inner[0] as HTMLElement)) as HTMLElement);
    const saved = await p.save();
    expect(saved.conditions[0].options).toEqual({
      conditions: [{ filter: "favorites" }],
      weights: [3],
      threshold: 1,
    });
    await p.close();
  });
});

describe("plugins' conditions", () => {
  const provider = (fields: Doc[], label?: string) => ({
    id: "acme",
    displayName: "Acme",
    fields,
    aliases: [
      {
        filterType: "acme.short",
        displayName: label,
        condition: { field: "acme.minutes", operator: "lessThan", value: 60 },
      },
    ],
    async resolve() {
      return { cells: {}, complete: true };
    },
  });
  const FIELDS = [
    {
      id: "acme.minutes",
      displayName: "Minutes",
      scope: "game",
      type: "duration",
      unit: "minutes",
      uses: ["filter"],
      dependsOnAccount: false,
    },
    {
      id: "acme.done",
      displayName: "Done",
      scope: "game",
      type: "boolean",
      uses: ["filter"],
      dependsOnAccount: false,
    },
    {
      id: "acme.tier",
      displayName: "Tier",
      scope: "game",
      type: "enum",
      values: ["gold", "silver"],
      uses: ["filter"],
      dependsOnAccount: false,
    },
    {
      id: "acme.note",
      displayName: "Note",
      scope: "game",
      type: "string",
      uses: ["filter"],
      dependsOnAccount: false,
    },
    {
      id: "acme.day",
      displayName: "Day",
      scope: "game",
      type: "date",
      uses: ["filter"],
      dependsOnAccount: false,
    },
    {
      id: "acme.labels",
      displayName: "Labels",
      scope: "game",
      type: "set",
      uses: ["filter"],
      dependsOnAccount: false,
    },
  ];

  const acme = (name: string) => t("plugin_entry_name", { provider: "Acme", name });

  async function withPlugin(condition: Doc, fields: Doc[] = FIELDS) {
    const p = await withFilters(condition);
    p.start.activation?.runtime.global.api.registerDataProvider(provider(fields) as never);
    await p.flush();
    return p;
  }

  it("offers a plugin's filter type by id, with no options, complete", async () => {
    const p = await withPlugin({ match: "all", conditions: [{ filter: "installed" }] });
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("filter_condition_type"), "acme.short");
    expect(p.mark(p.headers()[0] as HTMLElement)).toBe(t("filter_condition_complete"));
    expect(await p.save()).toEqual({
      match: "all",
      conditions: [{ filter: "acme.short", options: {} }],
    });
    await p.close();
  });

  it("draws a row for each option of a plugin's filter type, and stores what it sets", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "installed" }] });
    const capped = {
      ...provider(FIELDS),
      aliases: [
        {
          filterType: "acme.capped",
          displayName: "Capped",
          condition: { field: "acme.minutes", operator: "lessThan", value: 60 },
          options: [
            { name: "finished", label: "Finished only", type: "boolean", default: false },
            {
              name: "tier",
              label: "Tier",
              type: "enum",
              values: ["gold", "silver"],
              default: "gold",
            },
          ],
        },
      ],
    };
    p.start.activation?.runtime.global.api.registerDataProvider(capped as never);
    await p.flush();
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("filter_condition_type"), "Capped");
    expect(p.dialog().textContent).toContain("Finished only");
    await p.click(p.row("Finished only"));
    await p.choose("Tier", "silver");
    expect((await p.save()).conditions).toEqual([
      { filter: "acme.capped", options: { finished: true, tier: "silver" } },
    ]);
    await p.close();
  });

  it("names a plugin's filter type by its alias's label, stored and on offer", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "acme.short" }] });
    const labelled = provider(FIELDS, "Short games");
    p.start.activation?.runtime.global.api.registerDataProvider(labelled as never);
    await p.flush();
    expect(p.title(p.headers()[0] as HTMLElement)).toBe("Short games");
    await p.click(p.headers()[0] as HTMLElement);
    await p.choose(t("filter_condition_type"), acme("Minutes"));
    await p.choose(t("filter_condition_type"), "Short games");
    expect((await p.save()).conditions).toEqual([{ filter: "acme.short", options: {} }]);
    await p.close();
  });

  it("offers a type no longer listed only on the condition that uses it, named and editable", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "acme.short", options: { minutes: 30 } }, { filter: "installed" }],
    });
    const { aliases, ...rest } = provider(FIELDS, "Short games");
    const options = [
      { name: "minutes", label: "Up to", type: "number", min: 5, max: 90, step: 5, default: 60 },
    ];
    const retired = { ...rest, aliases: [{ ...aliases[0], options, listed: false }] };
    p.start.activation?.runtime.global.api.registerDataProvider(retired as never);
    await p.flush();
    const offered = async (at: number) => {
      await p.click(p.headers()[at] as HTMLElement);
      await p.click(p.listRow(t("filter_condition_type")));
      const names = Array.from(p.dialog().querySelectorAll<HTMLElement>("[role='option']"));
      return names.map((o) => o.textContent?.replace(/^✓/, "").trim() ?? "");
    };
    const [stored] = p.headers();
    expect(p.title(stored as HTMLElement)).toContain("Short games");
    expect(p.mark(stored as HTMLElement)).toBe(t("filter_condition_complete"));
    expect(await offered(1)).not.toContain("Short games");
    await p.click(p.headers()[1] as HTMLElement);
    expect(await offered(0)).toContain("Short games");
    expect(p.dialog().textContent).toContain("Up to");
    expect((await p.save()).conditions).toEqual([
      { filter: "acme.short", options: { minutes: 30 } },
      { filter: "installed" },
    ]);
    await p.close();
  });

  it("names a stored type nothing holds as unavailable and keeps its options", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ filter: "gone.type", options: { a: 1 } }],
    });
    const header = p.headers()[0] as HTMLElement;
    expect(p.title(header)).toBe(t("filter_type_unavailable", { type: "gone.type" }));
    expect(p.mark(header)).toBe(t("filter_condition_incomplete"));
    await p.click(p.button(t("filter_group_mode_or"), p.dialog()));
    expect((await p.save()).conditions).toEqual([{ filter: "gone.type", options: { a: 1 } }]);
    await p.close();
  });

  it("generates a row for each type of field and writes its condition", async () => {
    const p = await withPlugin({ match: "all", conditions: [{ filter: "installed" }] });
    await p.click(p.headers()[0] as HTMLElement);
    const pick = (name: string) => p.choose(t("filter_condition_type"), name);
    await pick(acme("Minutes"));
    expect(p.dialog().textContent).toContain(`${t("filter_min")} (min)`);
    await p.type("5", 1);
    await p.type("30", 2);
    expect((await p.save()).conditions[0]).toEqual({
      field: "acme.minutes",
      operator: "between",
      value: [5, 30],
    });
    await p.click(p.button(t("actions")));
    await p.click(p.button(t("edit_shelf")));
    await p.click(
      Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]')).find(
        (e) => e.textContent?.trim() === t("edit_tab_filters"),
      ) as HTMLElement,
    );
    await p.click(p.headers()[0] as HTMLElement);
    expect(p.title(p.headers()[0] as HTMLElement)).toBe(acme("Minutes"));
    await pick(acme("Done"));
    await p.click(p.row(acme("Done")));
    await pick(acme("Tier"));
    await p.click(p.row("gold"));
    await pick(acme("Day"));
    await p.choose(t("filter_compare"), t("filter_date_unknown"));
    expect((await p.save()).conditions[0]).toEqual({ field: "acme.day", operator: "isUnknown" });
    await p.close();
  });

  it("lists a plugin's types and fields after the official ones, named by the plugin", async () => {
    const p = await withFilters({ match: "all", conditions: [{ filter: "installed" }] });
    const api = p.start.activation?.runtime.global.api;
    // As a plugin does on its mount: its texts first, then its provider.
    api?.registerTranslations("en-US", {
      "integration_acme.short": "Short games",
      "integration_acme.done": "Finished",
    });
    api?.registerDataProvider(provider(FIELDS) as never);
    await p.flush();
    await p.click(p.headers()[0] as HTMLElement);
    await p.click(p.listRow(t("filter_condition_type")));
    const names = Array.from(p.dialog().querySelectorAll<HTMLElement>("[role='option']")).map(
      (o) => o.textContent?.replace(/^✓/, "").trim() ?? "",
    );
    const plugin = [
      acme("Day"),
      acme("Finished"),
      acme("Labels"),
      acme("Minutes"),
      acme("Note"),
      acme("Tier"),
      "Short games",
    ].sort(new Intl.Collator("en-US").compare);
    expect(names.slice(-plugin.length)).toEqual(plugin);
    expect(names.indexOf(t("integration_history.playedYears"))).toBeLessThan(
      names.length - plugin.length,
    );
    expect(names).toContain(t("filter_type_installed"));
    expect(names.indexOf(t("filter_type_installed"))).toBeLessThan(names.length - plugin.length);
    await p.close();
  });

  it("draws a field's own editor in a boundary, and a failure leaves remove working", async () => {
    const thrown: unknown[] = [];
    const quiet = console.error;
    console.error = (e: unknown) => thrown.push(e);
    const p = await withPlugin(
      {
        match: "all",
        conditions: [
          { field: "acme.note", operator: "contains", value: "x" },
          { filter: "installed" },
        ],
      },
      [
        FIELDS[0] as Doc,
        {
          ...FIELDS[3],
          renderEditor: () => {
            throw new Error("broken fields");
          },
        },
      ],
    );
    await p.click(p.headers()[0] as HTMLElement);
    await p.click(p.labelled(t("remove"), p.boxOf(p.headers()[0] as HTMLElement)) as HTMLElement);
    expect((await p.save()).conditions).toEqual([{ filter: "installed" }]);
    expect(p.log.entries.some((e) => e.message.includes("condition editor failed"))).toBe(true);
    console.error = quiet;
    await p.close();
  });

  it("keeps a condition on a field no provider holds, as unavailable", async () => {
    const p = await withFilters({
      match: "all",
      conditions: [{ field: "gone.score", operator: "equals", value: 1 }],
    });
    const header = p.headers()[0] as HTMLElement;
    expect(p.title(header)).toBe(t("filter_type_unavailable", { type: "gone.score" }));
    expect(p.mark(header)).toBe(t("filter_condition_incomplete"));
    await p.click(p.button(t("filter_group_mode_or"), p.dialog()));
    expect((await p.save()).conditions).toEqual([
      { field: "gone.score", operator: "equals", value: 1 },
    ]);
    await p.close();
  });
});

describe("the combined result's area", () => {
  it("offers only the types a joined result reads, and adds the first", async () => {
    const source = {
      type: "composite",
      combine: "union",
      sources: [
        {
          type: "filter",
          filter: { condition: { match: "all", conditions: [{ filter: "installed" }] } },
        },
        { type: "filter", filter: {} },
      ],
    };
    const p = await withFilters(undefined, {
      shelves: [{ id: "a", title: "A", enabled: true, limit: 20, source }],
    });
    const area = p.dialog().querySelector(".ds-editor-area--divided") as HTMLElement;
    await p.click(p.labelled(t("filter_condition_add"), area) as HTMLElement);
    expect(p.title(p.headers(area)[0] as HTMLElement)).toBe(t("filter_type_multiplayer_type"));
    await p.close();
  });
});

describe("a game language condition", () => {
  const LANGUAGE = t("filter_game_language_language");
  const sameAs = (language: string) => t("filter_game_language_current", { language });
  const kinds = { interface: true, subtitles: true, audio: true };
  const on = (options: Doc) => ({ filter: "gameLanguage", options });
  const START = conditionOf("gameLanguage") as Doc;
  const listOf = (...conditions: Doc[]) => ({ match: "all", conditions });
  const SPOKEN = ["en", "pt-BR"];

  // The place's languages of games: every game comes in English and Brazilian Portuguese, and
  // the store's lists arrive when the test gives them.
  function heldLanguages() {
    const asked: number[][] = [];
    let arrive: (lists: ReadonlyMap<number, never>) => void = () => {};
    let end = () => {};
    const port: AppLanguages = {
      of: () => SPOKEN,
      lists: (ids, { arrived }) =>
        new Promise<void>((done) => {
          asked.push([...ids]);
          arrive = arrived as typeof arrive;
          end = done;
        }),
    };
    const give = (ids: readonly number[], at: number) => {
      const lists = { at, complete: true, interface: SPOKEN, audio: ["en"], subtitles: SPOKEN };
      arrive(new Map(ids.map((id) => [id, lists as never])));
    };
    return { port, asked, give, end: () => end() };
  }

  async function drawn(condition: Doc, doc: Doc = {}, steamLanguage = "pt-BR") {
    const languages = heldLanguages();
    const p = await withFilters(listOf(condition), doc, {
      apps: games(40),
      library: { languages: languages.port },
      options: { steamLanguage },
    });
    await p.click(p.headers()[0] as HTMLElement);
    const header = () => p.headers()[0] as HTMLElement;
    return { ...p, languages, header };
  }

  it("names the language Steam is in on the first line, follows it, and asks for one where none is said", async () => {
    const p = await drawn(START);
    expect(p.listRow(LANGUAGE).textContent).toContain(sameAs("Portuguese (Brazil)"));
    expect(p.mark(p.header())).toBe(t("filter_condition_complete"));
    await p.setSteamLanguage("pt-PT");
    expect(p.listRow(LANGUAGE).textContent).toContain(sameAs("Portuguese (Portugal)"));
    expect(p.dialog().textContent).not.toContain(t("filter_game_language_pick"));
    await p.setSteamLanguage(undefined);
    expect(p.listRow(LANGUAGE).textContent).toContain(t("filter_game_language_current_unknown"));
    expect(p.dialog().textContent).toContain(t("filter_game_language_pick"));
    expect(p.mark(p.header())).toBe(t("filter_condition_incomplete"));
    expect((await p.save()).conditions).toEqual([START]);
    await p.close();
  });

  it("lists the platform's languages by name, then the store's, and keeps a stored one no list names", async () => {
    const p = await drawn(on({ language: "xx", audio: true }));
    const unavailable = t("filter_type_unavailable", { type: "xx" });
    expect(p.listRow(LANGUAGE).textContent).toContain(unavailable);
    expect(p.mark(p.header())).toBe(t("filter_condition_incomplete"));
    await p.click(p.listRow(LANGUAGE));
    const names = Array.from(p.dialog().querySelectorAll<HTMLElement>("[role='option']")).map(
      (o) => o.textContent?.replace(/^✓/, "").trim() ?? "",
    );
    expect(names).toHaveLength(104);
    expect(names.slice(0, 5)).toEqual([
      sameAs("Portuguese (Brazil)"),
      "Arabic",
      "Bulgarian",
      "Chinese (China)",
      "Chinese (Taiwan)",
    ]);
    expect(names.slice(29, 31)).toEqual(["Vietnamese", "Afrikaans"]);
    expect(names.at(-1)).toBe(unavailable);
    await p.click(p.button("Japanese", p.dialog()));
    expect(p.mark(p.header())).toBe(t("filter_condition_complete"));
    expect((await p.save()).conditions).toEqual([on({ language: "ja", audio: true })]);
    await p.close();
  });

  it("starts on Steam's language with subtitles and audio, and writes each switch and the match", async () => {
    const p = await drawn({ filter: "installed" });
    await p.choose(t("filter_condition_type"), t("filter_type_game_language"));
    const checked = (kind: string) =>
      p.row(t(`filter_game_language_${kind}`)).getAttribute("aria-checked");
    expect(["interface", "subtitles", "audio"].map(checked)).toEqual(["false", "true", "true"]);
    await p.click(p.row(t("filter_game_language_interface")));
    await p.click(p.row(t("filter_game_language_subtitles")));
    await p.choose(t("filter_match_label"), t("filter_game_language_all"));
    expect((await p.save()).conditions).toEqual([
      on({ language: "current", interface: true, audio: true, match: "all" }),
    ]);
    await p.close();
  });

  it("says nothing under the three kinds with at least one, and offline that only confirmed games are listed", async () => {
    const some = await drawn(on({ language: "current", ...kinds, match: "any" }));
    for (const note of ["offline", "asking", "unanswered", "negated", "unavailable"])
      expect(some.dialog().textContent).not.toContain(
        t(`filter_game_language_note_${note}`).slice(0, 20),
      );
    await some.close();
    const two = await drawn({ ...START, negate: true });
    expect(two.dialog().textContent).toContain(t("filter_game_language_note_offline"));
    expect(two.dialog().textContent).toContain(t("filter_game_language_note_negated"));
    expect(two.languages.asked).toEqual([]);
    await two.close();
  });

  it("counts down the games being asked while the online features are on", async () => {
    const p = await drawn(START, { onlineFeaturesEnabled: true });
    const asking = (count: number) => t("filter_game_language_note_asking", { count });
    const ids = games(40).map((g) => g.appId);
    expect(p.languages.asked).toEqual([ids]);
    expect(p.dialog().textContent).toContain(asking(40));
    expect(p.dialog().textContent).not.toContain(t("filter_game_language_note_offline"));
    await act(async () => p.languages.give(ids.slice(0, 30), p.env.clock.now()));
    expect(p.dialog().textContent).toContain(asking(10));
    await act(async () => {
      p.languages.give(ids.slice(30), p.env.clock.now());
      p.languages.end();
    });
    expect(p.dialog().textContent).not.toContain(asking(0).slice(0, 20));
    expect(p.mark(p.header())).toBe(t("filter_condition_complete"));
    await p.close();
  });

  it("says how many games the store gave no answer for, until it answers", async () => {
    const p = await drawn(START, { onlineFeaturesEnabled: true });
    const unanswered = (count: number) => t("filter_game_language_note_unanswered", { count });
    const ids = games(40).map((g) => g.appId);
    await act(async () => {
      p.languages.give(ids.slice(0, 30), p.env.clock.now());
      p.languages.end();
    });
    expect(p.dialog().textContent).toContain(unanswered(10));
    expect(p.dialog().textContent).not.toContain(
      t("filter_game_language_note_asking").slice(0, 20),
    );
    expect((await p.save()).conditions).toEqual([START]);
    await p.close();
  });

  it("says the type is unavailable, incomplete, where the place gives no languages of games", async () => {
    const p = await withFilters(listOf(START), {}, { options: { steamLanguage: "ja" } });
    await p.click(p.headers()[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("filter_game_language_note_unavailable"));
    expect(p.mark(p.headers()[0] as HTMLElement)).toBe(t("filter_condition_incomplete"));
    await p.close();
  });
});
