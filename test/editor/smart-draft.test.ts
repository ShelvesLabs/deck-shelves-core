// The smart editor's draft and the editors' choices, the plugins' among them, against the 3.4.2
// editor's cases.
import { afterEach, describe, expect, it } from "vitest";
import { SMART_RECIPES } from "../../src/editor/choices";
import {
  smartDraft,
  smartFilterPayload,
  smartPatch,
  storedHours,
  withRecipe,
  withSmartFilter,
} from "../../src/editor/smart-draft";
import { registrations } from "./support";
import type { Doc } from "../../src/settings/values";

// The 3.4.2 editor's starting values of the official recipes.
const REFERENCE_DEFAULTS: Readonly<Record<string, Record<string, number>>> = {
  quick_play: { maxPlaytimeMinutes: 120, minDeckLevel: 2 },
  not_started: { minDeckLevel: 0 },
  deck_picks: { minDeckLevel: 3 },
  rediscover: { monthsAgo: 6, minPlaytimeMinutes: 60, minDeckLevel: 2 },
  best_unplayed: { minDeckLevel: 0 },
  interrupted: { minPlaytimeMinutes: 30, maxPlaytimeMinutes: 180, minDeckLevel: 0 },
  time_of_day: {},
  daily_pick: {},
  on_deck: { minDeckLevel: 2 },
  recently_played: { daysAgo: 30 },
  long_session: { minPlaytimeMinutes: 180, minDeckLevel: 0 },
  non_steam: {},
  random_pick: {},
  forgotten: { yearsAgo: 3 },
  spare_time: { maxPlaytimeMinutes: 120, minDeckLevel: 0 },
  backlog_rescue: { minPlaytimeMinutes: 60, stalenessDays: 30, cooldownDays: 14, minDeckLevel: 0 },
  forgotten_gems: { minMetacritic: 80, minReviewScore: 85, minDeckLevel: 0 },
  hidden_gems: { minReviewScore: 85, minDeckLevel: 0 },
  weekly_rotation: { rotateEveryDays: 7, minDeckLevel: 0 },
  short_battery: { maxPlaytimeMinutes: 120, maxSizeMb: 4096, minDeckLevel: 2 },
  travel_mode: { maxSizeMb: 5120, minDeckLevel: 2 },
  recent_hidden_installs: { daysAgo: 30, minDeckLevel: 0 },
  low_battery_mode: {
    batteryThresholdPct: 30,
    maxPlaytimeMinutes: 120,
    maxSizeMb: 4096,
    minDeckLevel: 2,
  },
  friends_playing: { minDeckLevel: 0, includeRecentlyPlayed: 1 },
  almost_finished: { minAchievementPct: 70, minDeckLevel: 0 },
  couch_gaming: { minDeckLevel: 0 },
  coop_ready: { minDeckLevel: 0 },
  party_games: { minDeckLevel: 0 },
};

const acmeMode = {
  id: "acme.mode",
  displayName: "Acme mode",
  defaultParams: { minutes: 20, count: 5 },
  paramMeta: {
    minutes: { label: "Acme minutes", min: 0, max: 120, step: 5, unit: "min" },
    count: { label: "Acme count", min: 1, max: 10, step: 1 },
    broken: { label: "Broken", min: Number.NaN, max: 1, step: 1 },
  },
};
const shelf = (more: Doc = {}): Doc => ({
  id: "m",
  title: "Mine",
  mode: "acme.mode",
  enabled: true,
  ...more,
});
let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

describe("the recipes the editors offer", () => {
  it("start each official recipe with the reference's values and its own sort", () => {
    const { choices } = registrations();
    for (const [id, defaults] of Object.entries(REFERENCE_DEFAULTS)) {
      expect(choices.recipeDefaults(id)).toEqual(defaults);
      expect(choices.recipeParams(id)).toEqual(Object.keys(defaults));
    }
    expect(choices.recipeSort("travel_mode")).toBe("size_on_disk");
    expect(choices.recipeSort("daily_pick")).toBe("random");
  });

  it("draw each official parameter as the reference did", () => {
    const { choices } = registrations();
    expect(choices.paramControl("quick_play", "maxPlaytimeMinutes")).toMatchObject({
      label: { text: "smart_param_max_playtime" },
      unit: { text: "smart_unit_min" },
      kind: "text",
    });
    expect(choices.paramControl("quick_play", "minDeckLevel")?.options).toHaveLength(4);
    expect(choices.paramControl("rediscover", "monthsAgo")).toMatchObject({
      min: 1,
      max: 60,
      step: 1,
    });
    expect(choices.paramControl("rediscover", "monthsAgo")?.kind).toBeUndefined();
  });

  it("list the official recipes in the reference's order, then a plugin's after them by name", () => {
    const { choices, offs: added } = registrations([{ kind: "smartSource", d: acmeMode }]);
    offs = added;
    const recipes = choices.recipes();
    expect(recipes.map((r) => r.id)).toEqual([...SMART_RECIPES, "acme.mode"]);
    expect(recipes.at(-1)?.label).toEqual({ name: "Acme mode" });
    expect(recipes[0]?.label).toEqual({ text: "smart_template_daily_pick" });
  });

  it("take a plugin recipe's controls from its declaration and give none for a malformed one", () => {
    const { choices, offs: added } = registrations([{ kind: "smartSource", d: acmeMode }]);
    offs = added;
    expect(choices.recipeDefaults("acme.mode")).toEqual({ minutes: 20, count: 5 });
    expect(choices.recipeDefaults("acme.mode")).not.toBe(acmeMode.defaultParams);
    expect(choices.recipeParams("acme.mode")).toEqual(["minutes", "count", "broken"]);
    expect(choices.paramControl("acme.mode", "minutes")).toEqual({
      label: { name: "Acme minutes" },
      unit: { name: "min" },
      min: 0,
      max: 120,
      step: 5,
    });
    expect(choices.paramControl("acme.mode", "broken")).toBeUndefined();
    expect(choices.paramControl("acme.mode", "missing")).toBeUndefined();
    expect(choices.recipeSort("acme.mode")).toBe("source_order");
  });

  it("keep the saved keys of a recipe nothing registers", () => {
    const { choices } = registrations();
    expect(choices.recipeParams("acme.gone", { minutes: 30 })).toEqual(["minutes"]);
    expect(choices.isOfficialRecipe("acme.gone")).toBe(false);
  });

  it("list a plugin's sources, the focused-game ones marked, and its sorts", () => {
    const { choices, offs: added } = registrations([
      { kind: "source", d: { id: "acme.source", displayName: "Acme" } },
      {
        kind: "contextSource",
        d: { id: "acme.near", label: "Near", context: { requiresFocusedApp: true } },
      },
      { kind: "orderProvider", d: { id: "acme.order", displayName: "Acme order" } },
      {
        kind: "dataProvider",
        d: {
          id: "acme",
          displayName: "Acme",
          fields: [],
          aliases: [{ sortKey: "acme.rank", parts: [] }],
        },
      },
    ]);
    offs = added;
    expect(choices.sources()).toEqual([
      { id: "acme.source", label: { name: "Acme" }, needsFocus: false },
      { id: "acme.near", label: { name: "Near" }, needsFocus: true },
    ]);
    expect(choices.pluginSorts()).toEqual([
      { id: "acme.order", label: { name: "Acme order" } },
      { id: "acme.rank", label: { name: "acme.rank" } },
    ]);
  });
});

describe("the smart editor's draft", () => {
  it("starts a plugin recipe in source order with the saved values over its defaults", () => {
    const { choices, offs: added } = registrations([{ kind: "smartSource", d: acmeMode }]);
    offs = added;
    const draft = smartDraft(shelf({ smartParams: { minutes: 35 } }), choices);
    expect([draft.sort, draft.smartParams]).toEqual(["source_order", { minutes: 35, count: 5 }]);
  });

  it("starts the spare time recipe with its hours on, and another on one range", () => {
    const { choices } = registrations();
    const spare = smartDraft(shelf({ mode: "spare_time" }), choices);
    expect([spare.visibleHoursEnabled, spare.defaultHours]).toEqual([
      true,
      [
        { start: 6, end: 9 },
        { start: 12, end: 14 },
        { start: 19, end: 22 },
      ],
    ]);
    const other = smartDraft(shelf({ mode: "daily_pick" }), choices);
    expect([other.visibleHoursEnabled, other.defaultHours]).toEqual([
      false,
      [{ start: 9, end: 17 }],
    ]);
  });

  it("splits the stored hours into the plain ranges and the days' own, and back", () => {
    const { choices } = registrations();
    const hours = [
      { start: 8, end: 12 },
      { start: 18, end: 22, days: [0, 6] },
    ];
    const draft = smartDraft(shelf({ mode: "daily_pick", visibleHours: hours }), choices);
    expect([draft.defaultHours, draft.dayOverrides, draft.allowDayOverrides]).toEqual([
      [{ start: 8, end: 12 }],
      { "0": [{ start: 18, end: 22 }], "6": [{ start: 18, end: 22 }] },
      true,
    ]);
    expect(storedHours(draft)).toEqual([
      { start: 8, end: 12 },
      { start: 18, end: 22, days: [0] },
      { start: 18, end: 22, days: [6] },
    ]);
    expect(
      smartDraft(shelf({ mode: "daily_pick", logoTopOffset: -80 }), choices).logoTopOffset,
    ).toBe(-50);
  });

  it("resets the parameters on another recipe, and the sort only when it was the old one's", () => {
    const { choices, offs: added } = registrations([{ kind: "smartSource", d: acmeMode }]);
    offs = added;
    const quick = smartDraft(shelf({ mode: "quick_play" }), choices);
    const acme = withRecipe(quick, "acme.mode", choices);
    expect([acme.sort, acme.smartParams]).toEqual(["source_order", { minutes: 20, count: 5 }]);
    const sorted = withRecipe({ ...quick, sort: "playtime" }, "acme.mode", choices);
    expect(sorted.sort).toBe("playtime");
  });

  it("saves only the parameters that differ from the defaults, and the saved ones once nothing registers the recipe", () => {
    const { choices, offs: added } = registrations([{ kind: "smartSource", d: acmeMode }]);
    const ctx = (keys: string[]) => ({
      manual: false,
      highlightPickerOpen: false,
      hiddenPickerOpen: false,
      paramKeys: keys,
    });
    const stored = shelf({ smartParams: { minutes: 30, count: 5 } });
    const draft = smartDraft(stored, choices);
    expect(
      smartPatch(draft, stored, ctx(choices.recipeParams("acme.mode")), choices).smartParams,
    ).toEqual({
      minutes: 30,
    });
    for (const off of added) off();
    const gone = smartDraft(stored, choices);
    const keys = choices.recipeParams("acme.mode", stored.smartParams as Record<string, number>);
    expect(smartPatch(gone, stored, ctx(keys), choices).smartParams).toEqual({
      minutes: 30,
      count: 5,
    });
  });

  it("leaves out of a save what holds its default", () => {
    const { choices } = registrations();
    const stored = shelf({ mode: "daily_pick", title: "Daily" });
    const patch = smartPatch(
      { ...smartDraft(stored, choices), title: " " },
      stored,
      {
        manual: false,
        highlightPickerOpen: false,
        hiddenPickerOpen: false,
        paramKeys: [],
      },
      choices,
    );
    expect(patch).toMatchObject({ title: "Daily", sort: "random", mode: "daily_pick" });
    for (const key of [
      "randomHoldHours",
      "refreshIntervalMinutes",
      "visibleHours",
      "visibleDaysOfWeek",
      "compositeModes",
      "smartParams",
      "manualOrder",
    ])
      expect(patch[key]).toBeUndefined();
  });

  it("saves the random hold under a random order unless it is 24 hours", () => {
    const { choices } = registrations();
    const stored = shelf({ mode: "daily_pick", randomHoldHours: 3 });
    const draft = smartDraft(stored, choices);
    expect(draft.randomHoldHours).toBe(6);
    const saveCtx = {
      manual: false,
      highlightPickerOpen: false,
      hiddenPickerOpen: false,
      paramKeys: [],
    };
    expect(smartPatch(draft, stored, saveCtx, choices).randomHoldHours).toBe(6);
    expect(
      smartPatch({ ...draft, sort: "recent" }, stored, saveCtx, choices).randomHoldHours,
    ).toBeUndefined();
  });

  it("saves a smart filter as the save would, and applies one back with its day ranges", () => {
    const { choices } = registrations();
    const draft = {
      ...smartDraft(shelf({ mode: "quick_play" }), choices),
      smartParams: { maxPlaytimeMinutes: 60, minDeckLevel: 2 },
      visibleHoursEnabled: true,
      dayOverrides: { "5": [{ start: 20, end: 23 }] },
      visibleDaysOfWeek: [5, 1],
    };
    const payload = smartFilterPayload(draft, choices.recipeParams("quick_play"), choices);
    expect(payload).toMatchObject({
      mode: "quick_play",
      smartParams: { maxPlaytimeMinutes: 60 },
      sort: "recent",
      limit: 20,
      visibleHours: [
        { start: 9, end: 17 },
        { start: 20, end: 23, days: [5] },
      ],
      visibleDaysOfWeek: [1, 5],
    });
    const other = smartDraft(shelf({ mode: "daily_pick" }), choices);
    const applied = withSmartFilter(other, payload, choices);
    expect([
      applied.mode,
      applied.smartParams,
      applied.allowDayOverrides,
      applied.dayOverrides,
    ]).toEqual([
      "quick_play",
      { maxPlaytimeMinutes: 60, minDeckLevel: 2 },
      true,
      { "5": [{ start: 20, end: 23 }] },
    ]);
  });
});
