// The 3.4.2 reference cases run on the Engine, over the world's snapshot, with each stored form read
// by the core's own migration and each filter type and sort key through the official aliases.
import { describe, expect, it } from "vitest";
import {
  absentIn,
  type Cell,
  type Condition,
  expandCondition,
  passing,
  placeManually,
  type Request,
  resolve,
  sortIds,
  type Snapshot,
  type Sort,
} from "@santojon/resolver";
import { NAME_SORT } from "../../src/providers/definitions";
import { migrate } from "../../src/settings/model";
import { ROLES } from "../../src/shelves/gather";
import { fixture } from "../support/reference";
import { FIELDS, OFFICIAL, REFERENCE_CLOCK, referenceSnapshot } from "../support/snapshot";
import { engineRequest } from "../support/sources";
import type { Doc, Stored } from "../../src/settings/values";

type Shelf = Parameters<typeof engineRequest>[0];

interface FilterCase {
  id: string;
  group: unknown;
  records?: Doc;
}
interface FilterResult {
  id: string;
  matched?: number[];
  unavailable?: string;
}
interface SortCase {
  id: string;
  sort: string | string[];
  reverse?: boolean | boolean[];
  shelfId?: string;
  ids?: number[];
}
interface SortResult {
  id: string;
  order: number[];
  unavailable?: string;
  read?: { sort: Sort["keys"]; reverse?: Sort["reverse"] };
}
interface ManualCase {
  id: string;
  ids: number[];
  manualOrder?: number[];
  hiddenAppIds?: number[];
}
interface SourceCase {
  id: string;
  source?: Stored;
  limit: number;
  sort?: string | string[];
  reverse?: boolean | boolean[];
  options?: { dedupeByName?: boolean; hiddenAppIds?: number[] };
  shelfId?: string;
  shelf?: Doc;
}
interface SourceResult {
  id: string;
  ids?: number[];
  reportedTotal?: number;
  unavailable?: string;
}

// The status groups come from the client's status table, which the game provider translates;
// these cases run through the whole core in test/shelves/reference.test.ts.
const NO_FIELD = new Set([
  "status-queued",
  "status-not-installed",
  "status-installed-idle",
  "app_status",
]);

// Option values no editor writes, which 3.5 reads by their stored value: a level outside the
// scale, a collection id with spaces around it, a bound stored as text, a controller level outside
// the table and a time that is not a number.
// Where 3.5 passes other apps: a price filter never passes a game without a price, a new game is
// read from its purchase or its arrival only, and a name pattern that does not compile passes none.
const PASSES_OTHERS = new Set([
  "discount-without-prices",
  "price-without-prices",
  "isNew",
  "name-regex-invalid",
]);

const STORED_AS_GIVEN = new Set([
  "deck-level-outside-scale",
  "collection-id-with-spaces",
  "playtime-text-bound",
  "controller-min-outside",
  "release-ts-text",
]);

function asCondition(group: unknown): Condition | undefined {
  const doc = migrate({ schemaVersion: 2, savedFilters: [{ id: "f", name: "F", group }] }) as Doc;
  return (doc.savedFilters as { condition?: Condition }[])[0]?.condition;
}

const request = (source: Request["source"], extra: Partial<Request> = {}): Request => ({
  source,
  limit: 1000,
  viewId: "case",
  seed: 1,
  clock: REFERENCE_CLOCK,
  definitions: OFFICIAL,
  nameSort: NAME_SORT,
  ...extra,
});

describe("the 3.4.2 reference on the Engine", () => {
  const snapshot: Snapshot = referenceSnapshot();

  it("passes the apps each filter case matched, and refuses the ones the release refused", () => {
    const inputs = fixture<{ cases: FilterCase[] }>("inputs/filters.json").cases;
    const results = new Map(
      fixture<FilterResult[]>("results/filters.json").map((r) => [r.id, r] as const),
    );
    let compared = 0;
    const wrong: string[] = [];
    for (const { id, group, records } of inputs) {
      if (NO_FIELD.has(id) || STORED_AS_GIVEN.has(id) || PASSES_OTHERS.has(id)) continue;
      const world = records ? referenceSnapshot([], records) : snapshot;
      const theirs = results.get(id) as FilterResult;
      const condition = asCondition(group);
      const absent = absentIn(request({ kind: "filter", condition }), snapshot);
      if (theirs.unavailable || id.startsWith("external-")) {
        expect(absent.length, id).toBeGreaterThan(0);
        continue;
      }
      if (absent.length) {
        wrong.push(`${id}: ${absent.join(", ")}`);
        continue;
      }
      const read = condition && expandCondition(condition, OFFICIAL, REFERENCE_CLOCK);
      const ours = passing(read, world.items, world, REFERENCE_CLOCK);
      const expected = [...(theirs.matched ?? [])].sort((a, b) => a - b);
      if (JSON.stringify([...ours].sort((a, b) => a - b)) !== JSON.stringify(expected)) {
        wrong.push(`${id}: ${JSON.stringify(ours)} vs ${JSON.stringify(theirs.matched)}`);
      }
      compared += 1;
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(90);
  });

  it("passes no game without a price, and reads a new game from its purchase or arrival", () => {
    const inputs = new Map(
      fixture<{ cases: FilterCase[] }>("inputs/filters.json").cases.map((c) => [c.id, c] as const),
    );
    const run = (id: string) => {
      const c = inputs.get(id) as FilterCase;
      const world = c.records ? referenceSnapshot([], c.records) : snapshot;
      const condition = asCondition(c.group);
      const read = condition && expandCondition(condition, OFFICIAL, REFERENCE_CLOCK);
      return { world, ids: passing(read, world.items, world, REFERENCE_CLOCK) };
    };
    expect(run("discount-without-prices").ids).toEqual([]);
    expect(run("price-without-prices").ids).toEqual([]);
    const fortnight = REFERENCE_CLOCK.now - 14 * 86_400_000;
    const added = snapshot.items.filter((id) => {
      const cell = snapshot.cells.get("game.added")?.get(id);
      return cell?.state === "known" && Number(cell.value) > fortnight;
    });
    expect(run("isNew").ids).toEqual(added);
    expect(added.length).toBeGreaterThan(0);
  });

  it("passes no game on a name pattern that does not compile, negated or not", () => {
    const broken = fixture<{ cases: FilterCase[] }>("inputs/filters.json").cases.find(
      (c) => c.id === "name-regex-invalid",
    );
    const condition = asCondition(broken?.group) as Condition;
    const games = (asked: Condition) =>
      passing(
        expandCondition(asked, OFFICIAL, REFERENCE_CLOCK),
        snapshot.items,
        snapshot,
        REFERENCE_CLOCK,
      );
    expect(games(condition)).toEqual([]);
    expect(games({ match: "all", conditions: [condition], negate: true })).toEqual([]);
  });

  it("compares the store's tags without case, marks or punctuation, the hyphen kept", () => {
    const tags: Snapshot = {
      items: [1, 2, 3, 4, 5, 6],
      fields: { "game.storeTags": { kind: "set" } },
      cells: new Map([
        [
          "game.storeTags",
          new Map([
            [1, { state: "known", value: ["Rogue-lite"] }],
            [2, { state: "known", value: ["Roguelite"] }],
            [3, { state: "known", value: ["4255", "Shoot 'Em Up"] }],
            [4, { state: "known", value: ["19", "Ação"] }],
            [5, { state: "known", value: ["9", "Стратегия"] }],
            [6, { state: "known", value: ["1664", "Головоломка"] }],
          ]),
        ],
      ]),
    };
    const tagged = (value: string) =>
      passing(
        expandCondition(
          { filter: "storeTag", options: { tags: [value], mode: "any" } },
          OFFICIAL,
          REFERENCE_CLOCK,
        ),
        tags.items,
        tags,
        REFERENCE_CLOCK,
      );
    expect([tagged("ROGUE-LITE"), tagged("roguelite"), tagged("rogue lite")]).toEqual([
      [1],
      [2],
      [],
    ]);
    expect([tagged("shoot em up"), tagged("ACAO"), tagged("4255")]).toEqual([[3], [4], [3]]);
    expect([tagged("стратегия"), tagged("ГОЛОВОЛОМКА!")]).toEqual([[5], [6]]);
  });

  it("reads the options no editor writes by their stored value", () => {
    const cases = new Map(
      fixture<{ cases: { id: string; group: unknown }[] }>("inputs/filters.json").cases.map(
        (c) => [c.id, c.group] as const,
      ),
    );
    const run = (id: string) => {
      const condition = asCondition(cases.get(id));
      const absent = absentIn(request({ kind: "filter", condition }), snapshot);
      if (absent.length) return "orphan";
      const read = condition && expandCondition(condition, OFFICIAL, REFERENCE_CLOCK);
      return passing(read, snapshot.items, snapshot, REFERENCE_CLOCK);
    };
    const longer = snapshot.items.filter((id) => {
      const cell = snapshot.cells.get("game.playtime")?.get(id);
      return cell?.state === "known" && Number(cell.value) >= 20 * 60;
    });
    expect(run("deck-level-outside-scale")).toEqual([]);
    expect(run("collection-id-with-spaces")).toEqual([]);
    expect(run("playtime-text-bound")).toEqual(longer);
    expect(longer.length).toBeGreaterThan(0);
    expect(run("controller-min-outside")).toBe("orphan");
    expect(run("release-ts-text")).toBe("orphan");
  });

  // The sorts ran without the online price map, as a shelf sorts with online features off.
  it("orders the apps as each sort case did, random ones by their members", () => {
    const offline = referenceSnapshot(["game.price", "game.discount"]);
    const inputs = fixture<{ cases: SortCase[] }>("inputs/sorts.json").cases;
    const results = new Map(
      fixture<{ sorts: SortResult[] }>("results/sorts.json").sorts.map((r) => [r.id, r] as const),
    );
    const wrong: string[] = [];
    for (const c of inputs) {
      const theirs = results.get(c.id) as SortResult;
      if (theirs.unavailable || String(c.sort).startsWith("ext.") || NO_FIELD.has(String(c.sort)))
        continue;
      const sort = theirs.read
        ? { keys: theirs.read.sort, reverse: theirs.read.reverse }
        : { keys: c.sort, reverse: c.reverse };
      const ids = c.ids ?? snapshot.items;
      const ours = sortIds(ids, sort, {
        snapshot: offline,
        definitions: OFFICIAL,
        nameSort: NAME_SORT,
        clock: REFERENCE_CLOCK,
        seed: 1,
        viewId: c.shelfId ?? "case",
      });
      const random = JSON.stringify(c.sort).includes("random");
      const [a, b] = random ? [[...ours].sort(), [...theirs.order].sort()] : [ours, theirs.order];
      if (JSON.stringify(a) !== JSON.stringify(b))
        wrong.push(`${c.id}: ${JSON.stringify(ours)} vs ${JSON.stringify(theirs.order)}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("the 3.4.2 manual orders on the Engine", () => {
  it("lays each manual order as the reference did", () => {
    const manual = fixture<{ manual: ManualCase[] }>("inputs/sorts.json").manual;
    const results = fixture<{ manual: SortResult[] }>("results/sorts.json").manual;
    for (const [i, c] of manual.entries()) {
      expect(placeManually(c.ids, c.manualOrder, new Set(c.hiddenAppIds ?? [])), c.id).toEqual(
        results[i]?.order,
      );
    }
  });
});

// The cases 3.5 orders or picks otherwise (proven through the whole core in
// test/shelves/reference.test.ts), and the recent tab, which the release reads as a filter sorted
// by recent play when settings load.
const CORRECTED = new Set([
  "tab-recent",
  "filter-empty",
  "filter-group",
  "filter-own-sort-manual-shelf",
  "collection-reverse-no-sort",
  "composite-child-filter-same",
  "composite-union-pinned-history-manual",
  "composite-manual-placed",
  "filter-manual-shelf",
]);

describe("the 3.4.2 reference sources on the Engine", () => {
  it("gives each case's first limit ids, its total and its refusal", () => {
    const snapshot = referenceSnapshot(["game.price", "game.discount"]);
    const inputs = fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases;
    const results = new Map(
      fixture<SourceResult[]>("results/sources.json").map((r) => [r.id, r] as const),
    );
    const wrong: string[] = [];
    let compared = 0;
    for (const c of inputs) {
      if (CORRECTED.has(c.id)) continue;
      const shelf = (
        (
          migrate({
            schemaVersion: 2,
            shelves: [
              {
                id: c.shelfId ?? "case",
                title: "Case",
                limit: c.limit,
                sort: c.sort,
                sortReverse: c.reverse,
                hiddenAppIds: c.options?.hiddenAppIds,
                dedupeByExactName: c.options?.dedupeByName,
                source: c.source,
                ...c.shelf,
              },
            ],
          }) as Doc
        ).shelves as Shelf[]
      )[0] as Shelf;
      const req = engineRequest(shelf, {
        seed: 1,
        clock: REFERENCE_CLOCK,
        definitions: OFFICIAL,
        nameSort: NAME_SORT,
      });
      if (!req) continue;
      const theirs = results.get(c.id) as SourceResult;
      const ours = resolve(req, snapshot);
      compared += 1;
      if (theirs.unavailable) {
        if (ours.state !== "absent") wrong.push(`${c.id}: ${ours.state}, not absent`);
        continue;
      }
      const random = JSON.stringify(c.sort ?? "").includes("random");
      const want = (theirs.ids ?? []).slice(0, c.limit);
      const [a, b] = random ? [[...ours.ids].sort(), [...want].sort()] : [ours.ids, want];
      if (JSON.stringify(a) !== JSON.stringify(b))
        wrong.push(`${c.id}: ${JSON.stringify(ours.ids)} vs ${JSON.stringify(want)}`);
      // A filter source always tells its total; a composite only when no child was cut.
      const told = theirs.reportedTotal !== undefined && theirs.reportedTotal !== 0;
      if (told && c.source?.type !== "composite" && ours.total !== theirs.reportedTotal) {
        wrong.push(`${c.id}: total ${ours.total} vs ${theirs.reportedTotal}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(50);
  });
});

describe("what the reference library holds no game for", () => {
  const known = (value: string | boolean): Cell => ({ state: "known", value });
  const column = (values: readonly (string | boolean)[]) =>
    new Map(values.map((value, i) => [i + 1, known(value)] as const));
  const typed = (...fields: string[]) =>
    Object.fromEntries(
      fields.map((field) => [field, FIELDS[field]] as const),
    ) as Snapshot["fields"];

  it("keeps a shortcut named in another script, once per name and launcher", () => {
    const names = ["Лунный свет", "ЛУННЫЙ СВЕТ!", "月光", "?!", "Лунный свет"];
    const shortcuts: Snapshot = {
      items: [1, 2, 3, 4, 5],
      fields: typed("game.name", "game.nonSteam", "game.launcher"),
      cells: new Map([
        ["game.name", column(names)],
        ["game.nonSteam", column([true, true, true, true, false])],
        ["game.launcher", column(names.map(() => "emulators"))],
      ]),
      roles: ROLES,
    };
    expect(resolve(request({ kind: "filter" }), shortcuts).ids).toEqual([1, 3, 5]);
  });

  it("orders a compatibility level outside the scale after every game, in a reversed chain too", () => {
    const levels: Snapshot = {
      items: [1, 2, 3, 4],
      fields: typed("game.deckCompatibility"),
      cells: new Map([
        [
          "game.deckCompatibility",
          new Map([
            [1, known("playable")],
            [2, known("excellent")],
            [3, { state: "unknown" }],
            [4, known("verified")],
          ]),
        ],
      ]),
    };
    const sorted = (sort: Sort) =>
      sortIds(levels.items, sort, {
        snapshot: levels,
        definitions: OFFICIAL,
        clock: REFERENCE_CLOCK,
        seed: 1,
        viewId: "case",
      });
    expect(sorted({ keys: "deck_compat" })).toEqual([4, 1, 3, 2]);
    expect(sorted({ keys: ["deck_compat", "alphabetical"], reverse: [true, false] })).toEqual([
      3, 1, 4, 2,
    ]);
  });
});
