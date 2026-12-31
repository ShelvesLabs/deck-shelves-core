// The condition editor's rules against the 3.4.2 editor's: each type's starting options and
// completeness, the types a list offers, a row moved to another type, and the generated rows of
// a plugin's fields.
import { describe, expect, it } from "vitest";
import type { Condition, FieldCondition } from "../../src/conditions";
import {
  asList,
  boundsOf,
  type ConditionField,
  conditionOf,
  dayOf,
  FILTER_TYPES,
  fieldComplete,
  fieldCondition,
  holdsOnly,
  innerConditions,
  isFilled,
  JOINED_TYPES,
  languageNotes,
  officialOffered,
  rowType,
  secondsOf,
  shownValue,
  splitList,
  TYPE_TEXTS,
  windowMinutes,
  windowChoices,
  windowUnit,
  withBounds,
  withInner,
  withType,
} from "../../src/editor/conditions";
import { activate } from "../../src/activation";
import { editorChoices } from "../../src/editor/choices";
import { OFFICIAL_FILTER_TYPES } from "../../src/providers/definitions";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { registrations } from "./support";

// The official types as the core registers them, with a plugin's type and field beside them.
const core = activate({
  host: fakeHost(),
  environment: manualEnvironment(Date.parse("2026-10-15T15:00:00Z")),
  library: fakeLibrary([]),
});
core.runtime.global.api.registerDataProvider({
  id: "acme",
  displayName: "Acme",
  fields: [
    {
      id: "acme.score",
      scope: "game",
      type: "number",
      displayName: "Score",
      uses: ["filter"],
      dependsOnAccount: false,
    },
  ],
  resolve: async () => ({ cells: {}, complete: true }),
  aliases: [
    {
      filterType: "acme.short",
      condition: { field: "acme.score", operator: "lessThan", value: 10 },
    },
    {
      filterType: "acme.atLeast",
      condition: { field: "acme.score", operator: "greaterThanOrEqual", value: { option: "min" } },
      options: [
        { name: "min", label: "Min", type: "number", min: 0, max: 10, step: 1, default: 1 },
      ],
    },
  ],
});
// The place says the client is in Brazilian Portuguese.
const choices = editorChoices(core.registry, () => "pt-BR");
const isComplete = (c: Condition) => isFilled(c) && choices.rowFindings(c).length === 0;
const filter = (type: string, options: Record<string, unknown> = {}): Condition => ({
  filter: type,
  options,
});

// The 3.4.2 editor's starting options, each as the migration to conditions stores it.
const STARTS: Record<string, Record<string, unknown>> = {
  hidden: { mode: "exclude" },
  deckCompatibility: { levels: ["verified", "playable"] },
  deviceCompatibility: { levels: ["verified", "playable"] },
  steamosCompatibility: { levels: ["verified", "playable"] },
  machineCompatibility: { levels: ["verified", "playable"] },
  frameCompatibility: { levels: ["verified", "playable"] },
  vrSupport: { levels: ["only", "supported"] },
  reviewScore: { op: ">=", value: 75, source: "metacritic" },
  releaseDate: { op: "after", ts: 0 },
  purchaseDate: { op: "after", ts: 0 },
  storeCategory: { ids: [], mode: "any" },
  playedWithinDays: { days: 30 },
  recentlyActive: { minMinutes: 1 },
  neglected: { days: 30 },
  nameIncludes: { text: "" },
  nameRegex: { pattern: "" },
  friendsPlayedRecently: { days: 14 },
  collection: { collectionId: "" },
  developer: { developers: [] },
  publisher: { publishers: [] },
  appIdList: { appIds: [] },
  controllerSupport: { min: 1 },
  remotePlayLocation: { mode: "remote-only" },
  libraryLocation: { libraryIds: [] },
  shortcutType: { kinds: ["game"] },
  appStatus: { groups: ["downloading", "queued"] },
  discount: { minDiscount: 10, maxDiscount: 100 },
  genres: { genres: [] },
  categories: { categories: [] },
  franchise: { franchise: "" },
  multiplayerType: { kind: "any" },
  playedOnce: { maxMinutes: 60 },
  installedSizeRange: { minMB: 0 },
  customTags: { tags: [] },
  parserCategories: { tags: [] },
  storeTag: { tags: [], mode: "any" },
  friends: { min: 1 },
  achievements: { min: 1 },
  achievementPercentRange: { min: 0, max: 100 },
  gameLanguage: { language: "current", subtitles: true, audio: true, match: "any" },
  weightedFilter: { conditions: [], weights: [], threshold: 1 },
  priorityFilter: { conditions: [] },
  exclusionGroup: { conditions: [] },
};

const INCOMPLETE_AT_START = [
  "nameIncludes",
  "nameRegex",
  "developer",
  "publisher",
  "appIdList",
  "collection",
  "group",
  "weightedFilter",
  "priorityFilter",
  "exclusionGroup",
  "releaseDate",
  "purchaseDate",
  "genres",
  "categories",
  "franchise",
  "customTags",
  "parserCategories",
  "storeTag",
  "storeCategory",
];

describe("the official types", () => {
  it("are the reference's 55 in its order and the game language, each named and defined by the core", () => {
    expect(FILTER_TYPES).toHaveLength(56);
    expect(FILTER_TYPES.at(-1)).toBe("gameLanguage");
    for (const type of FILTER_TYPES) {
      expect(TYPE_TEXTS[type]).toBeDefined();
      if (type !== "group") expect(OFFICIAL_FILTER_TYPES).toContain(type);
    }
  });

  it("start with the reference's options, a group as an empty one joined by all", () => {
    for (const type of FILTER_TYPES) {
      const made = conditionOf(type);
      if (type === "group") expect(made).toEqual({ match: "all", conditions: [] });
      else expect(made).toEqual({ filter: type, options: STARTS[type] ?? {} });
    }
  });

  it("are complete at the start except where the reference waits for a value", () => {
    const incomplete = FILTER_TYPES.filter((type) => !isComplete(conditionOf(type)));
    expect([...incomplete].sort()).toEqual([...INCOMPLETE_AT_START].sort());
  });

  it("count as complete once the value is there", () => {
    const done: [string, Record<string, unknown>][] = [
      ["nameIncludes", { text: "z" }],
      ["nameRegex", { pattern: "^a" }],
      ["collection", { collectionId: "c1" }],
      ["releaseDate", { op: "unknown" }],
      ["purchaseDate", { op: "after", ts: 1 }],
      ["franchise", { franchise: " Zelda " }],
      ["storeCategory", { ids: [2] }],
      ["weightedFilter", { conditions: [filter("installed")] }],
    ];
    for (const [type, options] of done) expect(isComplete(filter(type, options))).toBe(true);
    expect(isComplete(filter("nameRegex", { pattern: "(" }))).toBe(false);
    expect(isComplete(filter("franchise", { franchise: "  " }))).toBe(false);
    expect(isComplete(filter("reviewScore", { value: 101 }))).toBe(false);
    expect(isComplete({ match: "any", conditions: [filter("installed")] })).toBe(true);
  });

  it("read a game language row in the client's language, and not with none known, an unnamed one or no kind", () => {
    const row = conditionOf("gameLanguage");
    expect(isComplete(row)).toBe(true);
    expect(editorChoices(core.registry).rowFindings(row)).not.toEqual([]);
    expect(editorChoices(core.registry, () => "xx").rowFindings(row)).not.toEqual([]);
    expect(isComplete(filter("gameLanguage", { language: "ja", audio: true }))).toBe(true);
    expect(isComplete(filter("gameLanguage", { language: "xx", audio: true }))).toBe(false);
    expect(isComplete(filter("gameLanguage", { language: "ja" }))).toBe(false);
    expect(isComplete(filter("gameLanguage", { language: "ja", audio: false }))).toBe(false);
    expect(isComplete(filter("gameLanguage", { audio: true }))).toBe(false);
  });

  it("are never complete when no alias holds the type, and a plugin's are when one does", () => {
    expect(choices.rowFindings(filter("acme.gone")).map((d) => d.code)).toEqual([
      "filter.undefined",
    ]);
    expect(isComplete(filter("acme.short"))).toBe(true);
  });

  it("read a plugin's declared options as a shelf does, and not outside their shape", () => {
    expect(isComplete(conditionOf("acme.atLeast"))).toBe(true);
    expect(isComplete(filter("acme.atLeast", { min: 4 }))).toBe(true);
    expect(choices.rowFindings(filter("acme.atLeast", { min: 11 })).map((d) => d.code)).toEqual([
      "filter.unreadable",
    ]);
  });

  it("leave a group's row as it is when a condition inside does not read, and a composite's not", () => {
    const bad = filter("nameRegex", { pattern: "(" });
    expect(isComplete({ match: "any", conditions: [bad] })).toBe(true);
    const weighted = filter("weightedFilter", { conditions: [bad], weights: [1], threshold: 1 });
    expect(choices.rowFindings(weighted).map((d) => d.code)).toEqual(["pattern.invalid"]);
    const reversed = { field: "acme.score", operator: "between", value: [9, 2] } as FieldCondition;
    expect(choices.rowFindings(reversed).map((d) => d.code)).toEqual(["range.reversed"]);
  });
});

describe("a game language row's note", () => {
  const known = { available: true, onlineFeaturesOn: true, pending: 0, unanswered: 0 };
  const kinds = { interface: true, subtitles: true, audio: true };
  const some = filter("gameLanguage", { language: "current", ...kinds, match: "any" });
  const two = conditionOf("gameLanguage");
  const not = (c: Condition): Condition => ({ ...c, negate: true });

  it("says nothing when the three kinds are asked with at least one, negated or offline too", () => {
    expect(languageNotes(some, known)).toEqual([]);
    expect(languageNotes(not(some), { ...known, onlineFeaturesOn: false, pending: 3 })).toEqual([]);
    expect(languageNotes(filter("gameLanguage", { language: "ja", ...kinds }), known)).toEqual([]);
  });

  it("says what the store still owes otherwise: all offline, the games being asked online", () => {
    expect(languageNotes(two, { ...known, onlineFeaturesOn: false, pending: 3 })).toEqual([
      "offline",
    ]);
    expect(languageNotes(two, { ...known, pending: 40 })).toEqual(["asking"]);
    expect(languageNotes(two, known)).toEqual([]);
    const every = filter("gameLanguage", { language: "ja", ...kinds, match: "all" });
    expect(languageNotes(every, { ...known, pending: 1 })).toEqual(["asking"]);
  });

  it("says the store gave no answer once nothing is being asked, and never offline", () => {
    expect(languageNotes(two, { ...known, unanswered: 12 })).toEqual(["unanswered"]);
    expect(languageNotes(two, { ...known, pending: 3, unanswered: 12 })).toEqual(["asking"]);
    expect(languageNotes(two, { ...known, onlineFeaturesOn: false, unanswered: 12 })).toEqual([
      "offline",
    ]);
    expect(languageNotes(some, { ...known, unanswered: 12 })).toEqual([]);
    expect(languageNotes(not(two), { ...known, unanswered: 1 })).toEqual(["unanswered", "negated"]);
  });

  it("adds, in a negated row, that a game nothing is known of is left out", () => {
    expect(languageNotes(not(two), known)).toEqual(["negated"]);
    expect(languageNotes(not(two), { ...known, pending: 2 })).toEqual(["asking", "negated"]);
    expect(languageNotes(not(two), { ...known, onlineFeaturesOn: false })).toEqual([
      "offline",
      "negated",
    ]);
  });

  it("says only that the type is unavailable where the place gives no languages", () => {
    const state = { ...known, available: false, onlineFeaturesOn: false };
    expect(languageNotes(not(two), state)).toEqual(["unavailable"]);
    expect(languageNotes(some, state)).toEqual(["unavailable"]);
  });
});

describe("the types a list offers", () => {
  const offline = { allowOnlineFilters: false, onlineFeaturesOn: false };

  it("offer the game language with the online features off or on, and on a joined result", () => {
    expect(officialOffered(undefined, offline)).toContain("gameLanguage");
    const gates = { allowOnlineFilters: true, onlineFeaturesOn: true };
    expect(officialOffered(undefined, { ...gates, only: JOINED_TYPES })).toContain("gameLanguage");
    expect(choices.readsJoined({ match: "all", conditions: [conditionOf("gameLanguage")] })).toBe(
      true,
    );
  });

  it("follow both online gates and keep the row's own type", () => {
    const local = officialOffered("installed", offline);
    expect(local).not.toContain("discount");
    expect(local).not.toContain("genres");
    expect(officialOffered("genres", offline)).toContain("genres");
    const online = officialOffered("installed", {
      allowOnlineFilters: true,
      onlineFeaturesOn: true,
    });
    expect(online).toEqual(
      expect.arrayContaining(["discount", "priceRange", "genres", "reviewScore"]),
    );
    expect(officialOffered(undefined, { ...offline, onlineFeaturesOn: true })).not.toContain(
      "discount",
    );
  });

  it("are only the listed ones in a limited list", () => {
    const only = ["multiplayerType", "categories", "genres", "vrSupport", "discount", "priceRange"];
    expect(
      officialOffered(undefined, { allowOnlineFilters: true, onlineFeaturesOn: true, only }).sort(),
    ).toEqual([...only].sort());
  });
});

describe("a row moved to another type", () => {
  it("starts from the new type's options and keeps the negation", () => {
    const named: Condition = { filter: "nameIncludes", options: { text: "zelda" }, negate: true };
    expect(withType(named, "favorites")).toEqual({
      filter: "favorites",
      options: {},
      negate: true,
    });
  });

  it("keeps the conditions inside between grouping types, each weighing 1", () => {
    const inner = [filter("installed"), filter("favorites")];
    const grouped: Condition = { match: "any", conditions: inner };
    const weighted = withType(grouped, "weightedFilter");
    expect(weighted).toEqual({
      filter: "weightedFilter",
      options: { conditions: inner, weights: [1, 1], threshold: 1 },
    });
    expect(withType(weighted, "priorityFilter")).toEqual({
      filter: "priorityFilter",
      options: { conditions: inner },
    });
    expect(withType(weighted, "group")).toEqual({ match: "all", conditions: inner });
    expect(withType(grouped, "installed")).toEqual({ filter: "installed", options: {} });
  });

  it("answers the same condition for its own type", () => {
    const named = filter("nameIncludes", { text: "zelda" });
    expect(withType(named, "nameIncludes")).toBe(named);
  });
});

describe("a composite's conditions", () => {
  const two = [filter("installed"), filter("favorites")];
  const weighted: Condition = {
    filter: "weightedFilter",
    options: { conditions: two, weights: [2, 3], threshold: 4 },
  };

  it("keep each weight beside its condition as the list changes", () => {
    const weightsOf = (c: Condition) =>
      (c as unknown as { options: { weights: number[] } }).options.weights;
    const added = withInner(weighted, [...two, filter("nonSteam")], { kind: "add" });
    expect(weightsOf(added)).toEqual([2, 3, 1]);
    const removed = withInner(weighted, [two[1] as Condition], { kind: "remove", index: 0 });
    expect(weightsOf(removed)).toEqual([3]);
    const replaced = withInner(weighted, [two[0] as Condition, filter("hidden")], {
      kind: "replace",
      index: 1,
    });
    expect((replaced as unknown as { options: Record<string, unknown> }).options).toEqual({
      conditions: [two[0], filter("hidden")],
      weights: [2, 3],
      threshold: 4,
    });
    expect(innerConditions(replaced)).toHaveLength(2);
  });

  it("are a group's own list, with its way", () => {
    expect(withInner({ match: "any", conditions: [] }, two)).toEqual({
      match: "any",
      conditions: two,
    });
  });
});

describe("a tree as a list", () => {
  it("is a plain group itself, and anything else the only condition under all", () => {
    expect(asList(undefined)).toEqual({ match: "all", conditions: [] });
    const group = { match: "any", conditions: [filter("installed")] } as const;
    expect(asList(group)).toBe(group);
    const field: Condition = { field: "acme.score", operator: "equals", value: true };
    expect(asList(field)).toEqual({ match: "all", conditions: [field] });
    const negated: Condition = { match: "all", conditions: [], negate: true };
    expect(asList(negated)).toEqual({ match: "all", conditions: [negated] });
  });

  it("takes a weighted or a count group as one condition, never as a list of its own", () => {
    const members = [filter("installed"), filter("favorites")];
    for (const group of [
      { match: "count", conditions: members, atMost: 1 },
      { match: "weighted", conditions: members, threshold: 2 },
    ] as Condition[]) {
      expect(asList(group)).toEqual({ match: "all", conditions: [group] });
      expect(innerConditions(group)).toEqual([]);
      expect(rowType(group)).toEqual({ kind: "other" });
    }
  });

  it("holds only the listed types at any depth, grouping ones by what they hold", () => {
    const only = ["genres"];
    expect(holdsOnly({ match: "all", conditions: [filter("genres")] }, only)).toBe(true);
    expect(
      holdsOnly(
        {
          match: "all",
          conditions: [
            { filter: "weightedFilter", options: { conditions: [filter("installed")] } },
          ],
        },
        only,
      ),
    ).toBe(false);
    expect(holdsOnly({ field: "acme.x", operator: "isKnown" }, only)).toBe(false);
    expect(holdsOnly(undefined, only)).toBe(true);
  });
});

describe("a closed row's value", () => {
  it("names text, lists and collections, and nothing else", () => {
    const none = () => undefined;
    expect(shownValue(filter("developer", { developers: ["Valve", "Nintendo"] }), none)).toBe(
      "Valve, Nintendo",
    );
    expect(
      shownValue(filter("collection", { collectionId: "c1" }), (id) =>
        id === "c1" ? "RPGs" : undefined,
      ),
    ).toBe("RPGs");
    expect(shownValue(filter("playedWithinDays", { days: 30 }), none)).toBe("");
    expect(rowType({ match: "any", conditions: [] })).toEqual({ kind: "type", id: "group" });
  });

  it("reads days and lists as the reference did", () => {
    expect(dayOf(0)).toBe("");
    expect(dayOf(secondsOf("2024-03-05"))).toBe("2024-03-05");
    expect(secondsOf("not a day")).toBe(0);
    expect(splitList(" a, ,b ,")).toEqual(["a", "b"]);
  });
});

describe("the friends filter's window", () => {
  it("reads stored days as minutes, anything but a number as 14 days", () => {
    expect(windowMinutes(0.25)).toBe(360);
    expect(windowMinutes(9)).toBe(12_960);
    expect(windowMinutes(0)).toBe(0);
    expect([undefined, "9", -1, Number.NaN].map(windowMinutes)).toEqual(Array(4).fill(20_160));
  });

  it("offers a quarter of an hour to 30 days, with a stored window among them", () => {
    expect(windowChoices(20_160)).toEqual([15, 60, 360, 1440, 4320, 10_080, 20_160, 43_200]);
    expect(windowChoices(12_960)).toEqual([
      15, 60, 360, 1440, 4320, 10_080, 12_960, 20_160, 43_200,
    ]);
  });

  it("shows a window in the largest unit that counts it whole", () => {
    expect([15, 60, 360, 1440, 12_960, 2160, 432, 0].map(windowUnit)).toEqual([
      { unit: "minutes", value: 15 },
      { unit: "hours", value: 1 },
      { unit: "hours", value: 6 },
      { unit: "days", value: 1 },
      { unit: "days", value: 9 },
      { unit: "hours", value: 36 },
      { unit: "minutes", value: 432 },
      { unit: "minutes", value: 0 },
    ]);
  });
});

describe("a plugin's field condition", () => {
  const field = (type: string, more: Partial<ConditionField> = {}): ConditionField => ({
    id: `acme.${type}`,
    name: type,
    type,
    ...more,
  });

  it("starts as its type's generated row", () => {
    expect(fieldCondition(field("boolean"))).toEqual({
      field: "acme.boolean",
      operator: "equals",
      value: true,
    });
    expect(fieldCondition(field("duration"), true)).toEqual({
      field: "acme.duration",
      operator: "greaterThanOrEqual",
      negate: true,
    });
    expect(fieldCondition(field("enum", { values: ["a"] })).operator).toBe("isAnyOf");
    expect(fieldCondition(field("string"))).toMatchObject({ operator: "contains", value: "" });
    expect(fieldCondition(field("date")).operator).toBe("after");
    expect(fieldCondition(field("set")).operator).toBe("hasAnyOf");
  });

  it("writes the operator its bounds call for", () => {
    const start = fieldCondition(field("number"));
    const both = withBounds(start, 2, 9);
    expect(both).toEqual({ field: "acme.number", operator: "between", value: [2, 9] });
    expect(boundsOf(both)).toEqual({ min: 2, max: 9 });
    expect(withBounds(both, undefined, 9)).toMatchObject({ operator: "lessThanOrEqual", value: 9 });
    expect(withBounds(both, 2, undefined)).toMatchObject({
      operator: "greaterThanOrEqual",
      value: 2,
    });
    expect(withBounds(both, undefined, undefined)).toEqual({
      field: "acme.number",
      operator: "greaterThanOrEqual",
    });
  });

  it("is complete by its type, and never on a field no provider holds", () => {
    const of = (c: Partial<FieldCondition>, f: ConditionField) =>
      fieldComplete({ field: f.id, operator: "equals", ...c } as FieldCondition, f);
    expect(of({ value: false }, field("boolean"))).toBe(true);
    expect(of({ operator: "greaterThanOrEqual" }, field("number"))).toBe(false);
    expect(of({ operator: "greaterThanOrEqual", value: 1 }, field("number"))).toBe(true);
    expect(of({ value: "" }, field("string"))).toBe(false);
    expect(of({ operator: "isUnknown" }, field("date"))).toBe(true);
    expect(of({ operator: "after", value: "2024-01" }, field("date"))).toBe(false);
    expect(of({ value: ["x"] }, field("set"))).toBe(true);
    expect(of({}, field("string", { editor: () => null }))).toBe(true);
    expect(fieldComplete({ field: "gone.x", operator: "isKnown" }, undefined)).toBe(false);
  });
});

describe("the plugins' types and fields", () => {
  const provider = {
    id: "acme",
    displayName: "Acme",
    fields: [
      { id: "acme.score", displayName: "Score", scope: "game", type: "number", uses: ["filter"] },
      {
        id: "acme.time",
        displayName: "Time",
        scope: "game",
        type: "duration",
        unit: "minutes",
        uses: ["filter"],
      },
      { id: "acme.sorted", displayName: "Sorted", scope: "game", type: "number", uses: ["sort"] },
      { id: "acme.dock", displayName: "Dock", scope: "device", type: "boolean", uses: ["filter"] },
    ],
    aliases: [
      {
        filterType: "acme.short",
        condition: { field: "acme.time", operator: "lessThan", value: 60 },
      },
      {
        filterType: "acme.joined",
        condition: { field: "acme.score", operator: "isKnown" },
        joined: true,
      },
    ],
  };

  it("offers the core's own fields beside the official types, with no provider, before the plugins'", () => {
    const [first] = choices.conditionFields();
    expect(first).toEqual({ id: "history.playedYears", name: "Played years", type: "set" });
    const year = { field: "history.playedYears", operator: "hasAnyOf", value: ["2026"] };
    expect(fieldComplete(year, first)).toBe(true);
    expect(choices.rowFindings(year)).toEqual([]);
  });

  it("offers a plugin's filter types by id, its game fields for filters and for sorts", () => {
    const { choices } = registrations([{ kind: "dataProvider", d: provider }]);
    expect(choices.pluginFilters()).toEqual([
      { id: "acme.short", label: { name: "acme.short" } },
      { id: "acme.joined", label: { name: "acme.joined" } },
    ]);
    const acme = { id: "acme", name: "Acme" };
    expect(choices.conditionFields()).toEqual([
      { id: "acme.score", name: "Score", provider: acme, type: "number" },
      { id: "acme.time", name: "Time", provider: acme, type: "duration", unit: "min" },
    ]);
    expect(choices.pluginSorts()).toEqual([
      { id: "acme.sorted", label: { name: "Sorted" }, provider: acme },
    ]);
    expect(choices.knowsFilter("acme.short")).toBe(true);
    expect(choices.knowsFilter("acme.gone")).toBe(false);
  });

  it("marks an alias that is no longer listed, a type and a sort key alike", () => {
    const retired = {
      ...provider,
      aliases: [
        { ...provider.aliases[0], listed: false },
        { sortKey: "acme.order", parts: [{ field: "acme.score" }], listed: false },
        { sortKey: "acme.first", parts: [{ field: "acme.score" }] },
      ],
    };
    const { choices } = registrations([{ kind: "dataProvider", d: retired }]);
    expect(choices.pluginFilters()).toEqual([
      { id: "acme.short", label: { name: "acme.short" }, listed: false },
    ]);
    expect(choices.pluginSorts().slice(0, 2)).toEqual([
      { id: "acme.order", label: { name: "acme.order" }, listed: false },
      { id: "acme.first", label: { name: "acme.first" } },
    ]);
    expect(choices.knowsFilter("acme.short")).toBe(true);
  });

  it("reads a joined result through a composite's conditions", () => {
    const { choices } = registrations([{ kind: "dataProvider", d: provider }]);
    const inComposite = {
      match: "all",
      conditions: [{ filter: "priorityFilter", options: { conditions: [filter("acme.joined")] } }],
    };
    expect(choices.readsJoined(inComposite)).toBe(true);
    expect(choices.readsJoined({ match: "all", conditions: [filter("acme.short")] })).toBe(false);
  });
});
