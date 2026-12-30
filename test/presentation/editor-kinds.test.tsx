// @vitest-environment jsdom
// One editor for every shelf kind: the tabs and fields each kind shows, and what a save keeps.
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { openCreate } from "../../src/presentation/editor/create";
import { openEditor } from "../../src/presentation/editor/editor";
import { editFilter } from "../../src/presentation/filters/filter-details";
import type { Screen } from "../../src/presentation/screen";
import type { Doc } from "../../src/settings/values";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;
const k = (...keys: string[]) => keys.map(t);
const source = (n: number) => `${t("composite_source_label")} ${n}`;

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
const installed = { match: "all", conditions: [{ filter: "installed" }] };
const tabShelf = shelf("a", { source: { type: "tab", tab: "all" } });
const manual = shelf("m", {
  source: { type: "filter", filter: { condition: installed, sort: "manual" } },
  manualOrder: [103, 101],
  highlightedAppIds: [101],
  hiddenAppIds: [102],
  enableLogo: true,
  enableDescription: true,
});
const store = shelf("s", {
  source: {
    type: "composite",
    combine: "union",
    sources: [{ type: "filter", filter: { condition: installed } }, { type: "store" }],
  },
});
const collection = shelf("c", {
  source: {
    type: "collection",
    collectionId: "c1",
    childFilter: { match: "all", conditions: [{ filter: "favorites" }] },
  },
});
const three = shelf("t", {
  sort: "recent",
  source: {
    type: "composite",
    combine: "intersection",
    sources: [
      { type: "tab", tab: "all", sort: "alphabetical", limit: 5 },
      { type: "collection", collectionId: "c2" },
      { type: "wishlist", excludeOwned: true, excludeOwnedNonSteam: true },
    ],
    postFilter: installed,
  },
});
const builtin = shelf("b", { source: { type: "builtin", builtinId: "recently_played" } });
const recipe = shelf("r", {
  source: { type: "smart", mode: "quick_play" },
  sort: "random",
  randomHoldHours: 6,
});
const quick = {
  id: "q",
  title: "Quick",
  mode: "quick_play",
  enabled: true,
  limit: 12,
  compositeModes: ["daily_pick"],
  compositeCombine: "intersection",
  visibleHours: [
    { start: 8, end: 12 },
    { start: 14, end: 18, days: [1] },
    { start: 14, end: 18, days: [3] },
  ],
  visibleDaysOfWeek: [1, 2, 3, 4, 5],
  visibility: { match: "any", rules: [{ kind: "charging" }] },
  autoPin: { match: "any", rules: [{ kind: "offline" }] },
  condition: installed,
  refreshIntervalMinutes: 30,
  sort: "manual",
  manualOrder: [102],
};
const timeOfDay = { id: "tod", title: "Time", mode: "time_of_day", enabled: true };
const saved = { id: "sf", name: "Mine", mode: "quick_play", condition: installed };

const VISUAL = k(
  "match_native_size",
  "highlight_first",
  "highlight_all",
  "highlight_random",
  "hero_enabled_label",
  "game_info_above_label",
  "friends_overlay_label",
  "enable_logo",
  "enable_icon",
  "enable_description",
  "description_size_label",
  "shelf_title_position_label",
  "game_name_position_label",
  "playtime_position_label",
  "full_page_shelf_label",
  "highlight_specific_games",
);
const VISUAL_LOGO = [
  ...VISUAL.slice(0, 8),
  ...k("logo_position_label", "logo_size_label", "logo_top_offset_label"),
  ...VISUAL.slice(8, 10),
  ...k("description_size_label", "description_position_label", "description_below_logo"),
  ...VISUAL.slice(11),
];
const DISPLAY_SMART = k(
  "hide_shelf_title",
  "hide_new_badge",
  "hide_discount_badge",
  "hide_game_name",
  "hide_compat_icons",
  "hide_status_line",
  "hide_see_more_card",
  "hide_install_indicator",
  "hide_refresh_card",
  "edit_hidden_games",
);
const DISPLAY = [
  ...DISPLAY_SMART.slice(0, 3),
  ...k("discount_badge_mode", "discount_badge_focus_mode"),
  ...DISPLAY_SMART.slice(3),
];
const AUTO = k(
  "visibility_autopin_label",
  "visibility_autocollapse_label",
  "visibility_autocollapse_empty",
);
const FILTERS = k("filter_group_mode_label");
const LOOK = { edit_tab_visual: VISUAL, edit_tab_display: DISPLAY };
const SMART_LOOK = {
  edit_tab_visual: VISUAL,
  edit_tab_display: DISPLAY_SMART,
  edit_tab_auto: AUTO,
};
const SHELF_SOURCE = (...rows: string[]) =>
  k("source", ...rows, "edit_dedupe_by_name", "filter_mode", "limit");
const SMART_SOURCE = (...rows: string[]) =>
  k(
    "smart_mode",
    "smart_composite_label",
    "smart_composite_add",
    "edit_dedupe_by_name",
    "limit",
    "smart_sort_override",
    ...rows,
    "smart_refresh_interval",
  );

interface Case {
  readonly name: string;
  readonly doc: Doc;
  readonly open: (screen: Screen) => void;
  readonly template?: string;
  /** The fields of each tab, in the order of the tab strip. */
  readonly tabs: Readonly<Record<string, readonly string[]>>;
}

const edit = (row: Doc) => (s: Screen) => openEditor(s, row, { kind: "shelf", mode: "edit" });
const editSmart = (row: Doc) => (s: Screen) => openEditor(s, row, { kind: "smart", mode: "edit" });

const CASES: readonly Case[] = [
  {
    name: "tab shelf",
    doc: { shelves: [tabShelf] },
    open: edit(tabShelf),
    tabs: {
      edit_tab_source: SHELF_SOURCE("source_tab"),
      edit_tab_additional_filters: FILTERS,
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "manual filter shelf",
    doc: { shelves: [manual] },
    open: edit(manual),
    tabs: {
      edit_tab_source: k(
        "source",
        "edit_dedupe_by_name",
        "filter_mode",
        "manual_base_sort",
        "limit",
      ),
      edit_tab_filters: FILTERS,
      edit_tab_visual: VISUAL_LOGO,
      edit_tab_display: DISPLAY,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "shelf joined with the Store",
    doc: { onlineFeaturesEnabled: true, shelves: [store] },
    open: edit(store),
    tabs: {
      edit_tab_source: [
        ...k(
          "source",
          "composite_source_sort",
          "composite_source_limit",
          "composite_combine_label",
        ),
        source(2),
        ...k("composite_source_sort", "composite_source_limit", "exclude_owned_label"),
        ...k("edit_dedupe_by_name", "filter_mode", "limit"),
      ],
      edit_tab_filters: FILTERS,
      edit_tab_online_filters: [...FILTERS, ...FILTERS],
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "collection shelf",
    doc: { shelves: [collection] },
    open: edit(collection),
    tabs: {
      edit_tab_source: SHELF_SOURCE("source_collection"),
      edit_tab_additional_filters: FILTERS,
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "three-source shelf",
    doc: { onlineFeaturesEnabled: true, shelves: [three] },
    open: edit(three),
    tabs: {
      edit_tab_source: [
        ...k("source", "source_tab", "composite_source_sort", "composite_source_limit"),
        t("composite_combine_label"),
        source(2),
        ...k("source_collection", "composite_source_sort", "composite_source_limit"),
        source(3),
        ...k("composite_source_sort", "composite_source_limit", "exclude_owned_label"),
        ...k("hide_owned_non_steam", "hide_owned_non_steam_cloud"),
        ...k("edit_dedupe_by_name", "filter_mode", "limit"),
      ],
      edit_tab_online_filters: [...FILTERS, ...FILTERS, ...FILTERS],
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "built-in shelf",
    doc: { shelves: [builtin] },
    open: edit(builtin),
    tabs: {
      edit_tab_source: SHELF_SOURCE("source_builtin"),
      edit_tab_additional_filters: FILTERS,
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "recipe shelf",
    doc: { shelves: [recipe] },
    open: edit(recipe),
    tabs: {
      edit_tab_source: k(
        "source",
        "edit_tab_smart_short",
        "edit_dedupe_by_name",
        "filter_mode",
        "sort_random_hold",
        "limit",
      ),
      edit_tab_additional_filters: FILTERS,
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "blank shelf from the templates",
    doc: { shelves: [tabShelf] },
    open: (s) => openCreate(s),
    template: "template_blank",
    tabs: {
      edit_tab_source: SHELF_SOURCE("source_tab"),
      edit_tab_additional_filters: FILTERS,
      ...LOOK,
      edit_tab_decoration: [],
      edit_tab_auto: AUTO,
    },
  },
  {
    name: "smart shelf with hours and overrides",
    doc: { smartShelvesEnabled: true, smartShelves: [quick] },
    open: editSmart(quick),
    tabs: {
      edit_tab_source: SMART_SOURCE("manual_base_sort"),
      edit_tab_smart_short: [
        ...k("smart_param_max_playtime", "smart_param_min_deck_level", "smart_visible_hours_label"),
        "08:00 → 12:00",
        ...k("smart_visible_days_label", "smart_allow_day_overrides", "visibility_rules_label"),
        t("visibility_rule_charging"),
      ],
      edit_tab_overrides: [t("smart_overrides_info_label"), "14:00 → 18:00", "14:00 → 18:00"],
      edit_tab_additional_filters: FILTERS,
      ...SMART_LOOK,
      edit_tab_auto: k(
        "visibility_autopin_label",
        "visibility_rule_offline",
        "visibility_autocollapse_label",
        "visibility_autocollapse_empty",
      ),
    },
  },
  {
    name: "time of day smart shelf",
    doc: { smartShelvesEnabled: true, smartShelves: [timeOfDay] },
    open: editSmart(timeOfDay),
    tabs: {
      edit_tab_source: SMART_SOURCE(),
      edit_tab_smart_short: k(
        "smart_time_of_day_info_label",
        "smart_visible_hours_label",
        "smart_visible_days_label",
        "visibility_rules_label",
      ),
      edit_tab_additional_filters: FILTERS,
      ...SMART_LOOK,
    },
  },
  {
    name: "smart shelf from the templates",
    doc: { smartShelvesEnabled: true, smartShelves: [] },
    open: (s) => openCreate(s, "smart"),
    template: "smart_template_daily_pick",
    tabs: {
      edit_tab_source: SMART_SOURCE("sort_random_hold"),
      edit_tab_smart_short: k(
        "smart_visible_hours_label",
        "smart_visible_days_label",
        "visibility_rules_label",
      ),
      edit_tab_additional_filters: FILTERS,
      ...SMART_LOOK,
    },
  },
  {
    name: "saved smart filter",
    doc: { savedSmartFilters: [saved] },
    open: (s) => editFilter(s, "savedSmartFilters", saved),
    tabs: {
      edit_tab_source: k("smart_mode", "limit", "smart_sort_override"),
      edit_tab_smart_short: k(
        "smart_param_max_playtime",
        "smart_param_min_deck_level",
        "smart_visible_hours_label",
        "smart_visible_days_label",
      ),
      edit_tab_additional_filters: FILTERS,
    },
  },
];

async function open(c: Case) {
  const p = await drawPanel(
    { ...BASE, advancedModeEnabled: true, ...c.doc },
    { ports: { library: library() } },
  );
  const resolve = async () => {
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
  };
  await act(async () => c.open(p.screen()));
  await p.flush();
  if (c.template) await p.click(p.button(t(c.template), p.dialog()));
  await resolve();
  const tabs = () => Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]'));
  const fields = async (tab: HTMLElement) => {
    await p.click(tab);
    await resolve();
    const panel = p.dialog().querySelector('[role="tabpanel"]');
    return Array.from(panel?.querySelectorAll(".sh-row__label") ?? []).map((el) =>
      el.textContent?.trim(),
    );
  };
  const save = async () => {
    await p.click(tabs()[0] as HTMLElement);
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
  };
  return { ...p, tabs, fields, save };
}

describe("one editor for every shelf kind", () => {
  it.each(CASES)("shows the tabs and fields of a $name", async (c) => {
    const p = await open(c);
    expect(p.tabs().map((el) => el.textContent?.trim())).toEqual(Object.keys(c.tabs).map(t));
    for (const [i, rows] of Object.values(c.tabs).entries()) {
      expect(await p.fields(p.tabs()[i] as HTMLElement)).toEqual(rows);
    }
    await p.close();
  });

  it("opens on the tab it is asked for", async () => {
    const p = await drawPanel(
      { ...BASE, advancedModeEnabled: true, shelves: [manual] },
      { ports: { library: library() } },
    );
    await act(async () =>
      openEditor(p.screen(), manual, { kind: "shelf", mode: "edit", tab: "decoration" }),
    );
    await p.flush();
    const active = p.dialog().querySelector('[role="tab"][aria-selected="true"]');
    expect(active?.textContent?.trim()).toBe(t("edit_tab_decoration"));
    await p.close();
  });

  it.each(["tab shelf", "manual filter shelf", "three-source shelf", "recipe shelf"])(
    "writes nothing of a %s saved untouched",
    async (name) => {
      const c = CASES.find((x) => x.name === name) as Case;
      const p = await open(c);
      await p.save();
      expect(p.written).toHaveLength(0);
      expect(p.toasts.at(-1)?.body).toBe(t("toast_shelf_saved"));
      await p.close();
    },
  );

  it("keeps the order by hand a shelf holds outside its filter, however many times it is saved", async () => {
    const { sort: _, ...filter } = (manual.source as { filter: Doc }).filter;
    const source = { type: "filter", filter };
    const byHand: Doc = { ...manual, source, sort: "manual" };
    const p = await drawPanel(
      { ...BASE, advancedModeEnabled: true, shelves: [byHand] },
      { ports: { library: library() } },
    );
    const stored = () => p.screen().facade.document.current()?.shelves?.[0] as unknown as Doc;
    for (const title of ["Once", "Twice"]) {
      await act(async () => openEditor(p.screen(), stored(), { kind: "shelf", mode: "edit" }));
      await p.flush();
      expect(p.dialog().textContent).toContain(t("manual_base_sort"));
      await p.type(title);
      await p.click(p.button(t("save"), p.dialog()));
      await p.flush();
      expect(stored()).toMatchObject({ ...byHand, title });
    }
    await p.close();
  });

  it("writes nothing of a smart shelf saved untouched", async () => {
    const p = await open(CASES.find((x) => x.name.startsWith("smart shelf with")) as Case);
    await p.save();
    expect(p.written).toHaveLength(0);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_shelf_saved"));
    await p.close();
  });

  it("saves a saved smart filter in its own list, with its sort and limit", async () => {
    const p = await open(CASES.at(-1) as Case);
    await p.save();
    expect(p.saved().savedSmartFilters).toEqual([
      expect.objectContaining({ ...saved, sort: "recent", limit: 20 }),
    ]);
    expect(p.saved().smartShelves).toEqual([]);
    await p.close();
  });
});
