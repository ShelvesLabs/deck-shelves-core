// No second path: a plugin's provider that gives the official fields' values under its own ids,
// with the official aliases on them, filters, sorts and judges rules exactly as the official ids
// do.
import type { DataProviderDescriptor, FilterAlias, RuleAlias, SortAlias } from "@deck-shelves/api";
import type { Condition, Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { conditionOf } from "../../src/editor/conditions";
import {
  OFFICIAL_ALIASES,
  OFFICIAL_FILTER_TYPES,
  OFFICIAL_SORT_KEYS,
  ORDERS,
} from "../../src/providers/definitions";
import { DEVICE_FIELDS } from "../../src/providers/device";
import { GAME_FIELDS } from "../../src/providers/game";
import { OFFICIAL_RULE_KINDS, RULE_ALIASES } from "../../src/providers/rules";
import { migrate } from "../../src/settings/model";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { fixture } from "../support/reference";
import { liveRules } from "../support/rules";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

interface RuleTree {
  rules?: { kind: string }[];
}

const OFFICIAL_TYPES = new Set(OFFICIAL_FILTER_TYPES);
const DEFINED_SORTS = OFFICIAL_SORT_KEYS.filter((k) => !(ORDERS as readonly string[]).includes(k));

const renamed = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replaceAll('"game.', '"mirror.')) as T;

function mirrorOf(game: DataProviderDescriptor): DataProviderDescriptor {
  return {
    id: "mirror",
    displayName: "Mirror",
    fields: GAME_FIELDS.map((f) => ({ ...f, id: f.id.replace("game.", "mirror.") })),
    aliases: OFFICIAL_ALIASES.map((a) =>
      "filterType" in a
        ? { ...renamed<FilterAlias>(a), filterType: `mirror.${a.filterType}` }
        : { ...renamed<SortAlias>(a), sortKey: `mirror.${a.sortKey}` },
    ),
    async resolve(query, signal) {
      const fields = query.fields.map((f) => f.replace("mirror.", "game."));
      const answer = await game.resolve({ ...query, fields }, signal);
      return renamed(answer);
    },
  };
}

// The same tree with every official filter type, at any depth, under the mirror's id.
function mirrored(c: Condition): Condition {
  if ("match" in c) return { ...c, conditions: c.conditions.map(mirrored) };
  if (!("filter" in c) || !OFFICIAL_TYPES.has(c.filter)) return c;
  const nested = c.options?.conditions;
  const options = Array.isArray(nested)
    ? { ...c.options, conditions: nested.map((x: Condition) => mirrored(x)) }
    : c.options;
  return { ...c, filter: `mirror.${c.filter}`, ...(options ? { options } : {}) };
}

// Three flags per app, the third not known for every fifth id.
const flags = (id: string): (boolean | undefined)[] => {
  const n = Number(id);
  return [n % 2 === 0, n % 3 === 0, n % 5 === 0 ? undefined : n % 5 === 1];
};
const FLAGS = ["acme.a", "acme.b", "acme.c"];

const cell = (value: boolean | undefined) =>
  value === undefined ? { known: false as const } : { known: true as const, value };

const twoOfThree: DataProviderDescriptor = {
  id: "acme",
  displayName: "Acme",
  fields: FLAGS.map((id) => ({
    id,
    scope: "game",
    type: "boolean",
    displayName: id,
    uses: ["filter"],
    dependsOnAccount: false,
  })),
  aliases: [
    {
      filterType: "acme.twoOfThree",
      condition: {
        match: "count",
        atLeast: 2,
        conditions: FLAGS.map((field) => ({ field, operator: "equals", value: true })),
      },
    },
  ],
  async resolve(query) {
    const row = (id: string) => Object.fromEntries(flags(id).map((v, i) => [FLAGS[i], cell(v)]));
    return { cells: Object.fromEntries(query.entities.map((id) => [id, row(id)])), complete: true };
  },
};

// Players online per app, from 0 to 6.
const players = (id: string) => Number(id) % 7;

const club: DataProviderDescriptor = {
  id: "club",
  displayName: "Club",
  fields: [
    {
      id: "club.playersOnline",
      scope: "game",
      type: "number",
      displayName: "Players online",
      uses: ["filter", "sort"],
      dependsOnAccount: false,
    },
  ],
  aliases: [
    {
      filterType: "club.playingNow",
      displayName: "Playing now at least",
      condition: {
        field: "club.playersOnline",
        operator: "greaterThanOrEqual",
        value: { option: "min" },
      },
      options: [
        { name: "min", label: "At least", type: "number", min: 0, max: 100, step: 1, default: 1 },
      ],
    },
  ],
  async resolve(query) {
    const row = (id: string) => ({
      "club.playersOnline": { known: true as const, value: players(id) },
    });
    return { cells: Object.fromEntries(query.entities.map((id) => [id, row(id)])), complete: true };
  },
};

function typesIn(c: Condition, out = new Set<string>()): Set<string> {
  if ("match" in c) for (const x of c.conditions) typesIn(x, out);
  else if ("filter" in c) {
    out.add(c.filter);
    for (const x of (c.options?.conditions as Condition[] | undefined) ?? []) typesIn(x, out);
  }
  return out;
}

function start() {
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
  core.runtime.global.api.registerDataProvider(mirrorOf(game));
  const shelf = (source: Doc, sort?: string, reverse?: boolean) =>
    settled(
      env,
      core.shelves.resolveShelf({
        id: "case",
        title: "Case",
        limit: 1000,
        sort,
        sortReverse: reverse,
        source,
      }),
    );
  return { core, shelf };
}

const same = (r: Result) => ({ ids: r.ids, state: r.state, total: r.total, revision: r.revision });

describe("one path for the official ids and a plugin's aliases", () => {
  it("filters alike through every official type and the mirror's, with the reference's options", async () => {
    const { core, shelf } = start();
    const cases: Condition[] = fixture<{ cases: { group: unknown }[] }>(
      "inputs/filters.json",
    ).cases.flatMap(({ group }) => {
      const doc = migrate({
        schemaVersion: 2,
        savedFilters: [{ id: "f", name: "F", group }],
      }) as Doc;
      const condition = (doc.savedFilters as Doc[])[0]?.condition as Condition | undefined;
      return condition ? [condition] : [];
    });
    const covered = new Set<string>();
    for (const c of cases) for (const type of typesIn(c)) covered.add(type);
    // A type the reference does not use runs with its defaults.
    for (const type of OFFICIAL_FILTER_TYPES) if (!covered.has(type)) cases.push({ filter: type });
    for (const condition of cases) {
      const official = await shelf({ type: "filter", filter: { condition } });
      const mirror = await shelf({ type: "filter", filter: { condition: mirrored(condition) } });
      expect(same(mirror), JSON.stringify(condition)).toEqual(same(official));
    }
    const run = new Set(cases.flatMap((c) => [...typesIn(c)]));
    expect(OFFICIAL_FILTER_TYPES.filter((t) => !run.has(t))).toEqual([]);
    await core.teardown();
  });

  it("sorts alike by every official key and the mirror's, alone, reversed and in a chain", async () => {
    const { core, shelf } = start();
    // The whole library, by the filter's own sort.
    const library = (sort: unknown, sortReverse: unknown) => ({
      type: "filter",
      filter: { sort, sortReverse },
    });
    for (const key of DEFINED_SORTS) {
      for (const reverse of [false, true]) {
        const official = await shelf(library(key, reverse));
        const mirror = await shelf(library(`mirror.${key}`, reverse));
        expect(same(mirror), `${key} ${reverse}`).toEqual(same(official));
        expect(official.state, key).toBe("ready");
      }
      const chain = await shelf(library([key, "alphabetical"], [true, false]));
      const mirrorChain = await shelf(
        library([`mirror.${key}`, "mirror.alphabetical"], [true, false]),
      );
      expect(same(mirrorChain), key).toEqual(same(chain));
    }
    await core.teardown();
  });

  it("keeps the apps that pass at least two of a plugin's three conditions, as any pair would", async () => {
    const { core, shelf } = start();
    core.runtime.global.api.registerDataProvider(twoOfThree);
    const holds = (field: string) => ({ field, operator: "equals", value: true });
    const both = (x: string, y: string) => ({ match: "all", conditions: [holds(x), holds(y)] });
    const [a, b, c] = FLAGS as [string, string, string];
    const counted = await shelf({
      type: "filter",
      filter: { condition: { filter: "acme.twoOfThree" } },
    });
    const pairs = await shelf({
      type: "filter",
      filter: { condition: { match: "any", conditions: [both(a, b), both(a, c), both(b, c)] } },
    });
    expect(same(counted)).toEqual(same(pairs));
    expect(counted.ids.length).toBeGreaterThan(0);
    await core.teardown();
  });

  it("reads a plugin's at-least option as the condition on its field, from a new row", async () => {
    const { core, shelf } = start();
    core.runtime.global.api.registerDataProvider(club);
    const filtered = (condition: Condition) => shelf({ type: "filter", filter: { condition } });
    const atLeast = (value: number) =>
      filtered({ field: "club.playersOnline", operator: "greaterThanOrEqual", value });
    const row = conditionOf("club.playingNow");
    const set = (min: number) => ({
      ...row,
      options: { ...(row as { options: Doc }).options, min },
    });
    expect(same(await filtered(row))).toEqual(same(await atLeast(1)));
    const five = await filtered(set(5));
    expect(same(five)).toEqual(same(await atLeast(5)));
    expect(five.ids.length).toBeGreaterThan(0);
    // Past the option's maximum the type cannot be read, as one nothing defines.
    expect(same(await filtered(set(500)))).toEqual(same(await filtered({ filter: "club.gone" })));
    await core.teardown();
  });

  it("judges every official rule kind and the mirror's alike, as a shelf's rules and a trigger", async () => {
    const inputs = fixture<{
      now: string;
      cases: { readings?: Doc; at?: string[]; trees?: { tree: RuleTree }[] }[];
    }>("inputs/rules.json");
    const readings = {
      batteryLevel: 15,
      discharging: true,
      externalDisplay: true,
      screenWidth: 3440,
      screenHeight: 1440,
      mountedLibraries: ["a"],
      mountedLibraryCategories: ["external"],
      kind: "deck",
      performanceRead: true,
      cpuPercent: 85,
      framesPerSecond: 31.25,
      bluetoothConnected: ["AA:BB:CC:DD:EE:01"],
      storageFreePercent: 12,
    };
    // Kinds the reference does not have.
    const newer = [
      { tree: { mode: "any", rules: [{ kind: "docked" }] } },
      {
        tree: {
          mode: "all",
          rules: [
            { kind: "lowStorage", below: 20 },
            { kind: "docked", not: true },
          ],
        },
      },
    ];
    const live = await liveRules(readings, { now: Date.parse(inputs.now) });
    const device = live.core.registry.find<DataProviderDescriptor>(
      "dataProvider",
      "device",
    )?.descriptor;
    if (!device) throw new Error("no device provider");
    live.core.runtime.global.api.registerDataProvider({
      id: "mirror",
      displayName: "Mirror",
      fields: DEVICE_FIELDS.map((f) => ({ ...f, id: f.id.replace("device.", "mirror.") })),
      aliases: RULE_ALIASES.map((a) => ({
        ...JSON.parse(JSON.stringify(a).replaceAll('"device.', '"mirror.')),
        ruleKind: `mirror.${a.ruleKind}`,
      })) as RuleAlias[],
      async resolve(query, signal) {
        const fields = query.fields.map((f) => f.replace("mirror.", "device."));
        const answer = await device.resolve({ ...query, fields }, signal);
        return JSON.parse(JSON.stringify(answer).replaceAll('"device.', '"mirror.'));
      },
    });
    await live.env.advance(0);
    const mirrored = (tree: RuleTree): RuleTree => ({
      ...tree,
      rules: (tree.rules ?? []).map((r) =>
        OFFICIAL_RULE_KINDS.includes(r.kind) ? { ...r, kind: `mirror.${r.kind}` } : r,
      ),
    });
    const covered = new Set<string>();
    for (const c of [...inputs.cases, { trees: newer }])
      for (const { tree } of c.trees ?? []) {
        for (const r of tree.rules ?? []) covered.add(r.kind);
        for (const at of (c.at ?? [inputs.now]).map((t) => Date.parse(t))) {
          const same = (t: RuleTree) => ({
            holds: live.rules.holds(t, at),
            triggers: live.rules.triggers(t, at),
            next: live.rules.nextChange(t, at),
          });
          expect(same(mirrored(tree)), JSON.stringify(tree)).toEqual(same(tree));
        }
      }
    expect(OFFICIAL_RULE_KINDS.filter((k) => !covered.has(k))).toEqual([]);
    await live.core.teardown();
  });
});
