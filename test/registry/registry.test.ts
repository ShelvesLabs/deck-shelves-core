import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { dataProviderReason } from "../../src/broker/catalog";
import type { DataProviderDescriptor, FilterAlias, RuleAlias, SortAlias } from "@deck-shelves/api";
import { FIELDS, FILTERS, SORTS } from "@open-gaming-tools/game-criteria";
import {
  OFFICIAL_ALIASES,
  OFFICIAL_FILTER_TYPES,
  OFFICIAL_SORT_KEYS,
  ORDERS,
} from "../../src/providers/definitions";
import { GAME_FIELDS } from "../../src/providers/game";
import { OFFICIAL_RULE_KINDS } from "../../src/providers/rules";
import { OFFICIAL_LISTS, OFFICIAL_RECIPES, RECOMMENDED_SOURCE } from "../../src/registry/official";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";

const source = (id: string) => ({ id, resolve: () => [1] });
const provider = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  displayName: id,
  fields: [
    {
      id: `${id}.length`,
      scope: "game",
      type: "number",
      displayName: "L",
      uses: ["filter"],
      dependsOnAccount: false,
    },
  ],
  resolve: async () => ({ cells: {}, complete: true }),
  ...extra,
});

describe("the public registry", () => {
  it("refuses the core's ids and another owner's, and lets an owner replace its own", () => {
    const registry = createRegistry();
    registry.register("source", "core", source("pinned_games"));
    registry.register("source", "plugin-a", source("pinned_games"));
    registry.register("smartSource", "plugin-a", source("quick_play"));
    registry.register("orderProvider", "plugin-a", source("recent"));
    registry.register("contextSource", "plugin-b", source("pinned_games"));
    const first = registry.register("source", "plugin-a", source("ext.picks"));
    registry.register("contextSource", "plugin-b", source("ext.picks"));
    const second = { id: "ext.picks", resolve: () => [2] };
    registry.register("source", "plugin-a", second);
    expect(registry.list("source").map((d) => d.id)).toEqual(["pinned_games", "ext.picks"]);
    expect(registry.find("source", "ext.picks")?.descriptor).toBe(second);
    first();
    expect(registry.find("source", "ext.picks")?.descriptor).toBe(second);
    expect(registry.refusals().map((r) => `${r.kind} ${r.id} ${r.reason}`)).toEqual([
      "source pinned_games official",
      "smartSource quick_play official",
      "orderProvider recent official",
      "contextSource pinned_games official",
      "contextSource ext.picks taken",
    ]);
  });

  it("refuses a data provider whole for its id, its fields or its aliases", () => {
    const registry = createRegistry({ dataProvider: dataProviderReason });
    registry.register(
      "dataProvider",
      "a",
      provider("acme", {
        aliases: [
          {
            filterType: "ext.long",
            condition: { field: "acme.length", operator: "greaterThan", value: 10 },
          },
          { sortKey: "ext.length", parts: [{ field: "acme.length", descending: true }] },
        ],
      }),
    );
    const bad = [
      provider("ac.me"),
      provider("game"),
      { ...provider("b"), fields: [{ ...provider("b").fields[0], id: "c.length" }] },
      { ...provider("b"), fields: [provider("b").fields[0], provider("b").fields[0]] },
      { ...provider("b"), fields: [{ ...provider("b").fields[0], scope: "session" }] },
      { ...provider("b"), fields: [{ ...provider("b").fields[0], type: "enum" }] },
      { ...provider("b"), fields: [{ ...provider("b").fields[0], type: "duration" }] },
      { ...provider("b"), fields: [{ ...provider("b").fields[0], uses: ["shelf"] }] },
      { ...provider("b"), fields: [{ ...provider("b").fields[0], uses: undefined }] },
      provider("b", {
        aliases: [
          { filterType: "installed", condition: { field: "b.length", operator: "isKnown" } },
        ],
      }),
      provider("b", { aliases: [{ sortKey: "recent", parts: [{ field: "b.length" }] }] }),
      provider("b", {
        aliases: [{ ruleKind: "charging", condition: { field: "b.length", operator: "isKnown" } }],
      }),
      provider("b", {
        aliases: [
          { filterType: "ext.x", condition: { field: "acme.length", operator: "isKnown" } },
        ],
      }),
      provider("b", {
        aliases: [
          {
            filterType: "ext.y",
            condition: {
              option: "mode",
              otherwise: { field: "acme.length", operator: "isKnown" },
            },
          },
        ],
      }),
      provider("b", {
        aliases: [
          { filterType: "ext.long", condition: { field: "b.length", operator: "isKnown" } },
        ],
      }),
      provider("b", { aliases: [{ sortKey: "ext.length", parts: [{ field: "b.length" }] }] }),
      provider("b", { aliases: [{ filterType: "ext.z", condition: { call: () => true } }] }),
      provider("b", {
        aliases: [{ ruleKind: "ext.r", condition: { clock: "year", operator: "isAnyOf" } }],
      }),
      provider("b", {
        aliases: [
          {
            filterType: "ext.text",
            condition: { field: "b.length", operator: "matches", value: "a" },
          },
        ],
      }),
      provider("b", {
        aliases: [
          {
            filterType: "ext.between",
            condition: { field: "b.length", operator: "between", value: [1] },
          },
        ],
      }),
      provider("b", {
        aliases: [
          {
            filterType: "ext.options",
            condition: { field: "b.length", operator: "greaterThan", value: 1 },
            options: "max",
          },
        ],
      }),
    ];
    for (const d of bad) registry.register("dataProvider", "b", d);
    expect(registry.list("dataProvider").map((d) => d.id)).toEqual(["acme"]);
    expect(registry.refusals().map((r) => r.reason)).toEqual([
      "provider-id",
      "official",
      "field-id",
      "field-repeated",
      "field-scope",
      "field-enum-values",
      "field-duration-unit",
      "field-uses",
      "field-uses",
      "alias-official",
      "alias-official",
      "alias-official",
      "alias-field",
      "alias-field",
      "alias-taken",
      "alias-taken",
      "alias-invalid",
      "alias-invalid",
      "alias-invalid",
      "alias-invalid",
      "parameter-list",
    ]);
  });

  it("takes a field without a use, for the provider's own aliases", () => {
    const registry = createRegistry({ dataProvider: dataProviderReason });
    const quiet = {
      ...provider("b", { aliases: [{ sortKey: "ext.order", parts: [{ field: "b.length" }] }] }),
      fields: [{ ...provider("b").fields[0], uses: [] }],
    };
    registry.register("dataProvider", "b", quiet);
    expect(registry.refusals()).toEqual([]);
    expect(registry.find("dataProvider", "b")?.descriptor).toBe(quiet);
  });
});

describe("the official providers", () => {
  it("register through the public calls at the start, the filter types and sort keys as aliases of game", async () => {
    const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary([]),
      journal: { records: [], next: 1 },
    });
    const owners = new Set(core.registry.owned("core").map((e) => e.kind));
    expect(owners).toEqual(
      new Set([
        "dataProvider",
        "source",
        "smartSource",
        "statisticsProvider",
        "historyProvider",
        "searchProvider",
        "exportHandler",
        "importHandler",
        "importType",
      ]),
    );
    expect(core.registry.list("searchProvider").map((d) => d.id)).toEqual([
      "deck-shelves.shelves",
      "deck-shelves.rows",
      "deck-shelves.saved-filters",
    ]);
    expect(core.registry.list("source").map((d) => d.id)).toEqual([
      ...OFFICIAL_LISTS,
      RECOMMENDED_SOURCE,
    ]);
    expect(core.registry.list("smartSource").map((d) => d.id)).toEqual(OFFICIAL_RECIPES);
    expect(core.registry.list("dataProvider").map((d) => d.id)).toEqual([
      "game",
      "device",
      "history",
    ]);
    expect(core.registry.list("statisticsProvider").map((d) => d.id)).toEqual([
      "deck-shelves.library",
      "deck-shelves.shelf-stats",
    ]);
    expect(OFFICIAL_RECIPES).toHaveLength(34);
    expect(OFFICIAL_FILTER_TYPES).toHaveLength(57);
    expect(OFFICIAL_SORT_KEYS).toHaveLength(24);
    expect(OFFICIAL_FILTER_TYPES).not.toContain("merge");
    const game = core.registry.find<DataProviderDescriptor>("dataProvider", "game")?.descriptor;
    const idOf = (a: FilterAlias | SortAlias | RuleAlias) =>
      "filterType" in a ? a.filterType : "sortKey" in a ? a.sortKey : a.ruleKind;
    expect((game?.aliases ?? []).map(idOf)).toEqual([
      ...OFFICIAL_FILTER_TYPES,
      ...OFFICIAL_SORT_KEYS.filter((k) => !ORDERS.includes(k as never)),
    ]);
    const device = core.registry.find<DataProviderDescriptor>("dataProvider", "device")?.descriptor;
    expect((device?.aliases ?? []).map(idOf)).toEqual(OFFICIAL_RULE_KINDS);
    expect(OFFICIAL_RULE_KINDS).toHaveLength(25);
    await core.teardown();
    expect(core.registry.owned("core")).toEqual([]);
  });

  it("take the game criteria as they are, beside the core's own filter types", () => {
    const conditions = new Map(
      OFFICIAL_ALIASES.flatMap((a) => ("filterType" in a ? [[a.filterType, a.condition]] : [])),
    );
    const parts = new Map(
      OFFICIAL_ALIASES.flatMap((a) => ("sortKey" in a ? [[a.sortKey, a.parts]] : [])),
    );
    expect(OFFICIAL_FILTER_TYPES.filter((id) => !(id in FILTERS))).toEqual([
      "customTags",
      "weightedFilter",
      "priorityFilter",
      "exclusionGroup",
    ]);
    expect(OFFICIAL_SORT_KEYS.filter((key) => !(key in SORTS))).toEqual([...ORDERS]);
    expect(Object.keys(FILTERS).filter((id) => !OFFICIAL_FILTER_TYPES.includes(id))).toEqual([]);
    expect(Object.keys(SORTS).filter((key) => !OFFICIAL_SORT_KEYS.includes(key))).toEqual([]);
    expect(Object.entries(FILTERS).filter(([id, d]) => conditions.get(id) !== d.condition)).toEqual(
      [],
    );
    expect(Object.entries(SORTS).filter(([key, d]) => parts.get(key) !== d.parts)).toEqual([]);
    const common = new Set(FIELDS.map((f) => f.id));
    expect(GAME_FIELDS.filter((f) => !common.has(f.id)).map((f) => f.id)).toEqual([
      "game.playedOffline",
      "game.pricesKnown",
      "game.customTags",
    ]);
    expect(GAME_FIELDS.filter((f) => common.has(f.id)).map((f) => f.id)).toEqual([...common]);
  });

  it("declare every official field with its type and uses, the account ones marked", () => {
    const core = activate({
      host: fakeHost(),
      environment: manualEnvironment(),
      library: fakeLibrary([]),
      journal: { records: [], next: 1 },
    });
    const fields = core.broker.fields();
    const of = (id: string) => fields.get(id)?.descriptor;
    expect(fields.size).toBe(93);
    expect(of("game.name")?.uses).toEqual(["filter"]);
    expect(of("game.inLibrary")).toMatchObject({ type: "boolean", uses: ["filter"] });
    expect(of("game.sortName")?.uses).toEqual(["sort"]);
    expect(of("game.displayStatus")?.uses).toEqual(["sort"]);
    expect(of("game.friendsTrend")?.uses).toEqual(["sort"]);
    expect(of("game.appId")).toMatchObject({ type: "number", uses: ["filter", "sort"] });
    expect(of("game.playtime")).toMatchObject({ type: "duration", unit: "minutes" });
    expect(of("game.kind")).toMatchObject({ type: "enum" });
    expect(of("game.storage")).toMatchObject({
      type: "enum",
      values: ["internal", "external", "network"],
    });
    expect(of("game.streamed")).toMatchObject({ type: "boolean", uses: ["filter", "sort"] });
    expect(of("game.audioLanguages")).toMatchObject({ type: "set", uses: ["filter"] });
    expect(of("game.audioLanguagesComplete")).toMatchObject({ type: "boolean", uses: ["filter"] });
    expect(of("history.playedYears")).toMatchObject({ type: "set", uses: ["filter"] });
    expect(of("device.batteryLevel")).toMatchObject({ type: "percentage", uses: ["filter"] });
    const account = [...fields.values()]
      .filter((f) => f.descriptor.dependsOnAccount)
      .map((f) => f.descriptor.id);
    expect(account.sort()).toEqual(
      [
        "game.customTags",
        "game.discount",
        "game.friendOwners",
        "game.friendsLastPlayed",
        "game.friendsOwning",
        "game.friendsPlayedRecently",
        "game.friendsPlayingNow",
        "game.friendsTrend",
        "game.originalPrice",
        "game.playedOffline",
        "game.price",
        "game.pricesKnown",
        "history.playedYears",
      ].sort(),
    );
    void core.teardown();
  });
});
