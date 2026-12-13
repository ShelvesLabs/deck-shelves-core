// The game criteria's contract fixture through the whole core: the registry, the broker and the
// resolver, with the `game` provider over a world that gives the fixture's values.
import type { DataProviderDescriptor } from "@deck-shelves/api";
import { FIELDS } from "@open-gaming-tools/game-criteria";
import { CONTRACT } from "@open-gaming-tools/game-criteria/contract";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { Doc } from "../../src/settings/values";
import { contractWorld } from "../support/contract";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const FIELD_IDS = FIELDS.map((f) => f.id);
const byId = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);

function start() {
  const world = contractWorld(CONTRACT);
  const env = manualEnvironment(CONTRACT.clock.now);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: fakeLibrary(world.apps, { collections: world.collections, friends: world.friends }),
    journal: { records: [], next: 1 },
    seed: () => 1,
    prices: world.prices,
    ratingHere: world.ratingHere,
  });
  const shelf = async (source: Doc) => {
    const shelf = { id: "case", title: "Case", limit: 1000, source };
    return (await settled(env, core.shelves.resolveShelf(shelf))).ids;
  };
  return { core, shelf };
}

// The values the core's `game` provider gives each game, the unknown ones left out.
async function valuesOf(core: ReturnType<typeof start>["core"]) {
  const game = core.registry.find<DataProviderDescriptor>("dataProvider", "game")?.descriptor;
  const entities = CONTRACT.games.map((g) => String(g.id));
  const query = { scope: "game" as const, entities, fields: FIELD_IDS, account: null, revision: 0 };
  const answer = await game?.resolve(query, new AbortController().signal);
  return CONTRACT.games.map((g) => {
    const row = answer?.cells[String(g.id)] ?? {};
    const known = FIELD_IDS.flatMap((f) => {
      const cell = row[f];
      return cell?.known ? [[f, cell.value] as const] : [];
    });
    return { id: g.id, values: Object.fromEntries(known) };
  });
}

describe("the game criteria's contract fixture", () => {
  it("is what the core's game provider gives over its world", async () => {
    const { core } = start();
    expect(await valuesOf(core)).toEqual(CONTRACT.games);
    await core.teardown();
  });

  // A filter shelf lists its games by name; the fixture lists them in library order.
  it("passes each filter case's games on a shelf", async () => {
    const { core, shelf } = start();
    const wrong: string[] = [];
    for (const c of CONTRACT.filters) {
      const ids = await shelf({ type: "filter", filter: { condition: c.condition } });
      if (JSON.stringify(byId(ids)) !== JSON.stringify(byId(c.ids))) wrong.push(c.name);
    }
    expect(wrong).toEqual([]);
    await core.teardown();
  });

  it("orders a shelf of the whole library as each sort case does", async () => {
    const { core, shelf } = start();
    const wrong: string[] = [];
    for (const c of CONTRACT.sorts) {
      const filter = { sort: c.sort.keys, sortReverse: c.sort.reverse === true };
      const ids = await shelf({ type: "filter", filter });
      if (JSON.stringify(ids) !== JSON.stringify(c.ids)) wrong.push(c.name);
    }
    expect(wrong).toEqual([]);
    await core.teardown();
  });
});
