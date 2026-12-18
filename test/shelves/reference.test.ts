// The 3.4.2 reference through the whole core: the world as the place lists it, the official
// providers and a plugin's registered through the public calls, the broker's snapshot and the
// Engine. The cases the Engine alone left out run here: smart shelves, the client's tabs and the
// status groups.
import {
  type Condition,
  expandCondition,
  passing,
  type Snapshot,
  sortIds,
} from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { DeviceReadings } from "../../src/ports";
import { definitionsOf } from "../../src/shelves/aliases";
import { migrate } from "../../src/settings/model";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { fixture } from "../support/reference";
import { library, type World } from "../support/snapshot";
import { settled } from "../support/settle";
import type { Stored } from "../../src/settings/values";

interface ChildFilter {
  mode?: string;
  items: unknown[];
}

interface Source extends Stored {
  type?: string;
  sources?: Source[];
  childFilter?: ChildFilter;
}

interface SourceCase {
  id: string;
  source: Source;
  limit?: number;
  sort?: string | string[];
  reverse?: boolean | boolean[];
  options?: { hiddenAppIds?: number[]; dedupeByName?: boolean };
  shelfId?: string;
  battery?: { level: number; state: string };
  shelf?: Stored;
}

interface SourceResult {
  id: string;
  ids: number[];
  unavailable?: boolean;
}

interface SortCase {
  id: string;
  sort: string;
  reverse?: boolean | boolean[];
  ids?: number[];
}

const CLOCK = Date.parse("2026-10-15T15:00:00Z");

// The client's installed tabs, which in 3.5 also hold the installed demos and betas.
const INSTALLED_TABS = ["tab-installed", "tab-path", "tab-sorted"];

// Where 3.5 orders or picks otherwise than the release; each case's own result is proven below.
const CORRECTED = [
  ...INSTALLED_TABS,
  "tab-great_on_deck",
  "filter-empty",
  "filter-group",
  "filter-own-sort-manual-shelf",
  "collection-reverse-no-sort",
  "composite-child-filter",
  "composite-child-filter-same",
  "composite-union-pinned-history-manual",
  "composite-manual-placed",
  "filter-manual-shelf",
  "tab-all-sorted-duplicates",
];

// The resolver's corrections, each in the parity notes; the retired modes are read as their
// replacements, where the release refused them.
const DIFFERENT = new Set([
  // A random sample of a pool; the release drew it from Math.random.
  "smart-random_pick",
  "tab-recent",
  "smart-long_session_night",
  "smart-never_touched_classics",
  "smart-monthly_spotlight",
  "smart-seasonal_rotation",
  ...CORRECTED,
]);

function start(readings: DeviceReadings = {}) {
  const env = Object.assign(manualEnvironment(CLOCK), {
    device: { read: () => readings, subscribe: () => () => {} },
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    seed: () => 1,
    ...worldSources(),
  });
  // The world's other plugin, as it registers in 3.5.
  const ext = library().external as World["external"] & { smart: Record<string, number[]> };
  const plugin = core.runtime.global.api;
  for (const [id, apps] of Object.entries(ext.sources))
    plugin.registerShelfSource({ id, resolve: (limit) => apps.slice(0, limit) });
  for (const [id, apps] of Object.entries(ext.smart))
    plugin.registerSmartShelfSource({ id, resolve: (limit) => apps.slice(0, limit) });
  return { env, core };
}

const shelfOf = (c: Partial<SourceCase>): Stored =>
  (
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
      }) as Stored
    ).shelves as Stored[]
  )[0];

const smartOf = (c: SourceCase): Stored => {
  const { type: _type, ...source } = c.source;
  return (
    (
      migrate({
        schemaVersion: 2,
        smartShelves: [
          {
            id: c.shelfId ?? "case",
            title: "Case",
            limit: c.limit,
            sort: c.sort,
            sortReverse: c.reverse,
            ...source,
          },
        ],
      }) as Stored
    ).smartShelves as Stored[]
  )[0];
};

const byId = (a: number, b: number) => a - b;

describe("the 3.4.2 reference through the core", () => {
  it("gives each source case's first limit ids, smart shelves and the client's tabs included", async () => {
    const inputs = fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases;
    const results = new Map(
      fixture<SourceResult[]>("results/sources.json").map((r) => [r.id, r] as const),
    );
    const wrong: string[] = [];
    for (const c of inputs) {
      if (DIFFERENT.has(c.id)) continue;
      const battery = c.battery
        ? { batteryLevel: c.battery.level * 100, charging: c.battery.state !== "discharging" }
        : {};
      const { env, core } = start(battery);
      const smart = c.source.type === "smart";
      const ours = await settled(
        env,
        smart ? core.shelves.resolveSmartShelf(smartOf(c)) : core.shelves.resolveShelf(shelfOf(c)),
      );
      const theirs = results.get(c.id) as SourceResult;
      if (theirs.unavailable) {
        if (ours.state !== "absent") wrong.push(`${c.id}: ${ours.state}, not absent`);
      } else {
        const random = JSON.stringify(c).includes("random");
        const want = theirs.ids.slice(0, c.limit);
        const [a, b] = random ? [[...ours.ids].sort(byId), [...want].sort(byId)] : [ours.ids, want];
        if (JSON.stringify(a) !== JSON.stringify(b))
          wrong.push(`${c.id}: ${JSON.stringify(ours.ids)} vs ${JSON.stringify(want)}`);
      }
      await core.teardown();
    }
    expect(wrong).toEqual([]);
  });

  it("gives each corrected case what the same shelf stated plainly gives", async () => {
    const cases = new Map(
      fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases.map((c) => [c.id, c] as const),
    );
    const { env, core } = start();
    const ids = async (c: SourceCase) =>
      (await settled(env, core.shelves.resolveShelf(shelfOf(c)))).ids;
    const of = (id: string) => cases.get(id) as SourceCase;
    const filter = (c: SourceCase, more: Stored) => ({
      ...c,
      source: { ...c.source, filter: { ...c.source.filter, ...more } },
    });

    // An empty filter is the whole library by name, as one sorted by name.
    const empty = await ids(of("filter-empty"));
    const sortOnly = fixture<SourceResult[]>("results/sources.json").find(
      (r) => r.id === "filter-sort-only",
    );
    expect([...empty].sort(byId)).toEqual([...(sortOnly?.ids ?? [])].sort(byId));
    expect(empty).toEqual(await ids(filter(of("filter-empty"), { sort: "alphabetical" })));

    // The shelf's sort orders a filter without one of its own.
    const group = of("filter-group");
    const { sort: _s, reverse: _r, ...plain } = group;
    expect(await ids(group)).toEqual(
      await ids(filter(plain, { sort: group.sort, sortReverse: group.reverse })),
    );

    // A manual shelf stays manual under a filter's own sort, on the base by name.
    const manual = of("filter-own-sort-manual-shelf");
    const favorites = await ids(
      filter({ ...manual, sort: undefined, shelf: {} }, { sort: "alphabetical" }),
    );
    expect(await ids(manual)).toEqual([...favorites, 1019]);

    // A reverse with no sort keeps the source's own order.
    const reversed = of("collection-reverse-no-sort");
    expect(await ids(reversed)).toEqual(await ids({ ...reversed, reverse: undefined }));

    // A composite's child filter holds on every child, with the child's own.
    for (const id of ["composite-child-filter", "composite-child-filter-same"]) {
      const c = of(id);
      const { childFilter, ...rest } = c.source;
      const joined = (rest.sources ?? []).map((child) => ({
        ...child,
        childFilter: {
          mode: "and",
          items: [...(child.childFilter?.items ?? []), ...(childFilter?.items ?? [])],
        },
      }));
      expect(await ids(c), id).toEqual(await ids({ ...c, source: { ...rest, sources: joined } }));
    }

    // A manual composite without a base keeps its combined order, the manual order on top.
    const union = of("composite-union-pinned-history-manual");
    const combined = await ids({ ...union, sort: undefined });
    expect(await ids(union)).toEqual(combined);
    // A game placed by hand that the source does not give comes after, once the library holds it.
    const held = new Set(library().apps.map((app) => app.appId));
    const placed = of("composite-manual-placed");
    const manualOrder = placed.shelf?.manualOrder ?? [];
    const first = manualOrder.filter((id) => combined.includes(id));
    expect(await ids(placed)).toEqual([
      ...first,
      ...combined.filter((id) => !first.includes(id)),
      ...manualOrder.filter((id) => !combined.includes(id) && held.has(id)),
    ]);
    const release = fixture<SourceResult[]>("results/sources.json").find(
      (r) => r.id === "filter-manual-shelf",
    );
    expect(await ids(of("filter-manual-shelf"))).toEqual(
      (release?.ids ?? []).filter((id) => held.has(id)),
    );

    // A built-in tab keeps the first of its same-name shortcuts in the shelf's sort.
    const tab = of("tab-all-sorted-duplicates");
    const least = await ids({ ...tab, limit: 1000 });
    const most = await ids({ ...tab, limit: 1000, reverse: false });
    expect([least.includes(3100000001), least.includes(3100000002)]).toEqual([false, true]);
    expect([most.includes(3100000001), most.includes(3100000002)]).toEqual([true, false]);
    await core.teardown();
  });

  it("adds the installed demos and betas to the release's installed tabs", async () => {
    const cases = fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases;
    const results = fixture<SourceResult[]>("results/sources.json");
    const added = library()
      .apps.filter((a) => a.installed && (a.kind === "demo" || a.kind === "beta"))
      .map((a) => a.appId);
    const { env, core } = start();
    for (const id of INSTALLED_TABS) {
      const c = cases.find((x) => x.id === id) as SourceCase;
      const release = results.find((r) => r.id === id)?.ids ?? [];
      const ours = (await settled(env, core.shelves.resolveShelf(shelfOf(c)))).ids;
      expect(
        ours.filter((app) => !added.includes(app)),
        id,
      ).toEqual(release);
      expect([...ours].sort(byId), id).toEqual([...release, ...added].sort(byId));
    }
    await core.teardown();
  });

  it("gives Great on Deck the verified games, demos, betas and shortcuts by name", async () => {
    const c = fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases.find(
      (x) => x.id === "tab-great_on_deck",
    ) as SourceCase;
    const rated = new Set(["game", "demo", "beta", "shortcut"]);
    const verified = library()
      .apps.filter((a) => a.deckCompatibility === "verified" && rated.has(a.kind ?? "game"))
      .filter((a) => !a.hidden)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => a.appId);
    const { env, core } = start();
    expect((await settled(env, core.shelves.resolveShelf(shelfOf(c)))).ids).toEqual(verified);
    await core.teardown();
  });

  it("draws a random pick from the release's pool, the same one for the same seed and shelf", async () => {
    const { env, core } = start();
    const c = fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases.find(
      (x) => x.id === "smart-random_pick",
    ) as SourceCase;
    const first = await settled(env, core.shelves.resolveSmartShelf(smartOf(c)));
    const again = await settled(env, core.shelves.resolveSmartShelf(smartOf(c)));
    const games = new Set(
      library()
        .apps.filter((a) => a.kind === "shortcut" || a.kind === "game")
        .map((a) => a.appId),
    );
    expect(first.ids).toHaveLength(10);
    expect(first.ids.every((id) => games.has(id))).toBe(true);
    expect(again.ids).toEqual(first.ids);
    await core.teardown();
  });

  it("passes the status groups and sorts by the display status as the release did", async () => {
    const { env, core } = start();
    const filters = fixture<{ cases: { id: string; group: unknown }[] }>(
      "inputs/filters.json",
    ).cases.filter((c) => c.id.startsWith("status-"));
    const results = new Map(
      fixture<{ id: string; matched: number[] }[]>("results/filters.json").map(
        (r) => [r.id, r] as const,
      ),
    );
    const apps = library().apps.map((a) => a.appId);
    const snapshot = await settled(env, gatherAll(core, apps));
    const definitions = definitionsOf(core.registry);
    const clock = { now: CLOCK, offsetMinutes: 0 };
    for (const c of filters) {
      const condition = (
        shelfOf({ source: { type: "filter", filter: { filterGroup: c.group } } }).source as Source
      ).filter?.condition as Condition;
      const ours = passing(expandCondition(condition, definitions, clock), apps, snapshot, clock);
      expect([...ours].sort(byId), c.id).toEqual(
        [...(results.get(c.id)?.matched ?? [])].sort(byId),
      );
    }
    const sorts = fixture<{ cases: SortCase[] }>("inputs/sorts.json").cases.filter(
      (c) => c.sort === "app_status",
    );
    const orders = new Map(
      fixture<{ sorts: { id: string; order: number[] }[] }>("results/sorts.json").sorts.map(
        (r) => [r.id, r.order] as const,
      ),
    );
    for (const c of sorts) {
      const ours = sortIds(
        c.ids ?? apps,
        { keys: c.sort, reverse: c.reverse },
        { snapshot, definitions, clock, seed: 1, viewId: "case" },
      );
      expect(ours, c.id).toEqual(orders.get(c.id));
    }
    await core.teardown();
  });
});

// The broker's snapshot of the whole library, as the resolver gathers it.
async function gatherAll(core: ReturnType<typeof activate>, apps: number[]): Promise<Snapshot> {
  const fields = [...core.broker.fields().entries()];
  const game = fields.filter(([, f]) => f.descriptor.scope === "game").map(([id]) => id);
  const snap = await core.broker.snapshot({
    scope: "game",
    entities: apps.map(String),
    fields: game,
  });
  return {
    items: apps,
    fields: Object.fromEntries(fields.map(([id, f]) => [id, f.type])),
    cells: new Map(
      [...snap.cells].map(([f, row]) => [f, new Map([...row].map(([e, c]) => [Number(e), c]))]),
    ),
  };
}
