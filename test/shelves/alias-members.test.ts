// A plugin's aliases with the optional members: a stored option trimmed, read only as a number or
// without the members its table does not name, an answer for options that cannot be read, and the
// source kinds a sort key orders.
import type {
  AliasCondition,
  AliasOption,
  DataProviderDescriptor,
  FilterAlias,
  SortAlias,
} from "@deck-shelves/api";
import type { Condition, Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { GAME_FIELDS } from "../../src/providers/game";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const KINDS = { game: "game", tool: "tool", software: "software", shortcut: "shortcut" };

const renamed = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replaceAll('"game.', '"mirror.')) as T;

// The game provider's values under the plugin's own field ids.
function mirrorOf(
  game: DataProviderDescriptor,
  aliases: (FilterAlias | SortAlias)[],
): DataProviderDescriptor {
  return {
    id: "mirror",
    displayName: "Mirror",
    fields: GAME_FIELDS.map((f) => ({ ...f, id: f.id.replace("game.", "mirror.") })),
    aliases,
    async resolve(query, signal) {
      const fields = query.fields.map((f) => f.replace("mirror.", "game."));
      return renamed(await game.resolve({ ...query, fields }, signal));
    },
  };
}

function start(aliases: (FilterAlias | SortAlias)[]) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    seed: () => 1,
    ...worldSources(),
  });
  const game = core.registry.find<DataProviderDescriptor>("dataProvider", "game")?.descriptor;
  if (!game) throw new Error("no game provider");
  core.runtime.global.api.registerDataProvider(mirrorOf(game, aliases));
  const shelf = (source: Doc, sort?: unknown) =>
    settled(
      env,
      core.shelves.resolveShelf({ id: "case", title: "Case", limit: 1000, sort, source }),
    ).then((r: Result) => r.ids);
  const filtered = (condition: Condition) => shelf({ type: "filter", filter: { condition } });
  return { core, shelf, filtered };
}

const kinds = (value: AliasOption): FilterAlias => ({
  filterType: "mirror.kinds",
  condition: {
    field: "mirror.kind",
    operator: "isAnyOf",
    value,
    ifUnknown: false,
  } as AliasCondition,
});
const minHours = (value: AliasOption): FilterAlias => ({
  filterType: "mirror.minHours",
  condition: {
    field: "mirror.playtime",
    operator: "greaterThanOrEqual",
    value,
    unknownAs: 0,
  } as AliasCondition,
});
const official = (kinds: string[]) => ({ filter: "shortcutType", options: { kinds } });
const ALL: Condition = { match: "all", conditions: [] };

describe("a plugin's alias members", () => {
  it("trims a stored text and each text of a stored list before reading it", async () => {
    const { core, filtered } = start([
      kinds({ option: "kinds", map: KINDS, trim: true }),
      { ...kinds({ option: "kinds", map: KINDS }), filterType: "mirror.untrimmed" },
    ]);
    const clean = await filtered(official(["game", "tool"]));
    const dirty = { kinds: [" game ", "tool\n"] };
    expect(await filtered({ filter: "mirror.kinds", options: dirty })).toEqual(clean);
    expect(await filtered({ filter: "mirror.kinds", options: { kinds: " tool " } })).toEqual(
      await filtered(official(["tool"])),
    );
    expect(clean.length).toBeGreaterThan(0);
    expect(await filtered({ filter: "mirror.untrimmed", options: dirty })).toEqual([]);
    await core.teardown();
  });

  it("reads numeric text as another kind than a number when only a stored number is one", async () => {
    const { core, filtered } = start([
      minHours({ option: "minHours", default: 10, times: 60, strictNumbers: true }),
      { ...minHours({ option: "minHours", default: 10, times: 60 }), filterType: "mirror.loose" },
      {
        ...minHours({ option: "minHours", times: 60, strictNumbers: true }),
        filterType: "mirror.bare",
      },
    ]);
    const hours = (minHours: unknown) =>
      filtered({ filter: "playtimeRange", options: { minHours } });
    const strict = (type: string, minHours: unknown) =>
      filtered({ filter: type, options: { minHours } });
    expect(await strict("mirror.minHours", "1")).toEqual(await hours(10));
    expect(await strict("mirror.minHours", 1)).toEqual(await hours(1));
    expect(await strict("mirror.loose", "1")).toEqual(await hours(1));
    expect(await hours(1)).not.toEqual(await hours(10));
    expect(await strict("mirror.bare", "1")).toEqual([]);
    expect(await strict("mirror.bare", 1)).toEqual(await hours(1));
    await core.teardown();
  });

  it("leaves out the members its table does not name, and none left is unreadable", async () => {
    const { core, filtered } = start([
      kinds({ option: "kinds", map: KINDS, dropUnmapped: true }),
      { ...kinds({ option: "kinds", map: KINDS }), filterType: "mirror.strict" },
    ]);
    const options = { kinds: ["game", "nonsense"] };
    expect(await filtered({ filter: "mirror.kinds", options })).toEqual(
      await filtered(official(["game"])),
    );
    expect(await filtered({ filter: "mirror.strict", options })).toEqual([]);
    expect(await filtered({ filter: "mirror.kinds", options: { kinds: ["nonsense"] } })).toEqual(
      [],
    );
    await core.teardown();
  });

  it("answers for a stored condition whose options cannot be read, before its negation", async () => {
    const picked = (ifUnreadable: boolean, filterType: string): FilterAlias => ({
      filterType,
      condition: { field: "mirror.appId", operator: "isAnyOf", value: { option: "appIds" } },
      ifUnreadable,
    });
    const { core, filtered } = start([
      picked(true, "mirror.passes"),
      picked(false, "mirror.fails"),
    ]);
    const everything = await filtered(ALL);
    expect(everything.length).toBeGreaterThan(0);
    expect(await filtered({ filter: "mirror.passes" })).toEqual(everything);
    expect(await filtered({ filter: "mirror.passes", negate: true })).toEqual([]);
    expect(await filtered({ filter: "mirror.fails" })).toEqual([]);
    expect(await filtered({ filter: "mirror.fails", negate: true })).toEqual(everything);
    const first = everything[0] as number;
    expect(await filtered({ filter: "mirror.passes", options: { appIds: [first] } })).toEqual([
      first,
    ]);
    await core.teardown();
  });

  it("orders by name on a source of a kind its sort key leaves out", async () => {
    const byPlaytime = (sortKey: string, sourceTypes?: SortAlias["sourceTypes"]): SortAlias => ({
      sortKey,
      parts: [{ field: "mirror.playtime", descending: true }],
      ...(sourceTypes ? { sourceTypes } : {}),
    });
    const { core, shelf } = start([
      byPlaytime("mirror.online", ["wishlist", "store"]),
      byPlaytime("mirror.filter", ["filter"]),
      byPlaytime("mirror.joined", ["composite"]),
      byPlaytime("mirror.any"),
    ]);
    const library = { type: "filter", filter: {} };
    const byName = await shelf(library, "alphabetical");
    const byKey = await shelf(library, "mirror.any");
    expect(byKey).not.toEqual(byName);
    expect(await shelf(library, "mirror.online")).toEqual(byName);
    expect(await shelf(library, ["mirror.online", "mirror.any"])).toEqual(byName);
    expect(await shelf(library, "mirror.filter")).toEqual(byKey);
    // A composite's entry orders as its own kind, the joined set as a composite.
    const entry = (sort: string) => ({
      type: "composite",
      combine: "union",
      sources: [{ type: "filter", filter: {}, sort, limit: 5 }],
    });
    expect(await shelf(entry("mirror.joined"))).toEqual(await shelf(entry("alphabetical")));
    expect(await shelf(entry("mirror.filter"))).toEqual(await shelf(entry("mirror.any")));
    expect(await shelf(entry("alphabetical"), "mirror.joined")).toEqual(
      await shelf(entry("alphabetical"), "mirror.any"),
    );
    await core.teardown();
  });

  it("gives what the official types give, with every member at once and inside an official group", async () => {
    const { core, filtered } = start([
      {
        ...kinds({
          option: "kinds",
          default: ["game"],
          map: KINDS,
          trim: true,
          dropUnmapped: true,
        }),
        ifUnreadable: false,
      },
      minHours({ option: "minHours", default: 0, times: 60, strictNumbers: true }),
    ]);
    const both = (a: Condition, b: Condition): Condition => ({
      filter: "priorityFilter",
      options: { conditions: [{ match: "all", conditions: [a, b] }] },
    });
    const plugin = both(
      { filter: "mirror.kinds", options: { kinds: [" tool", "game ", "nonsense"] } },
      { filter: "mirror.minHours", options: { minHours: 2 } },
    );
    const builtIn = both(official(["tool", "game"]), {
      filter: "playtimeRange",
      options: { minHours: 2 },
    });
    const expected = await filtered(builtIn);
    expect(expected.length).toBeGreaterThan(0);
    expect(await filtered(plugin)).toEqual(expected);
    const unreadable = both(
      { filter: "mirror.kinds", options: { kinds: ["nonsense"] } },
      { filter: "mirror.minHours", options: { minHours: "2" } },
    );
    expect(await filtered(unreadable)).toEqual([]);
    await core.teardown();
  });
});
