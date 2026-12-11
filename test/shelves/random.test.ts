// A random order holds for its shelf's time, across restarts, and starts from the order the
// earlier line drew; a recipe's random pick comes from the activation's seed.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { earlierSetName } from "../../src/earlier-line/draws";
import type { EarlierRecordsPort, StoragePort } from "../../src/ports";
import { DRAWS_KEY } from "../../src/shelves/draws";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { settled } from "../support/settle";

const CLOCK = Date.parse("2026-10-15T15:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Shelf = Record<string, unknown>;

const shuffled = {
  id: "mix",
  title: "Mix",
  limit: 100,
  sort: "random",
  source: { type: "tab", tab: "all" },
};

function start(o: {
  at: number;
  storage?: StoragePort;
  earlierRecords?: EarlierRecordsPort;
  seed?: () => number;
}) {
  const env = manualEnvironment(o.at);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    storage: o.storage,
    earlierRecords: o.earlierRecords,
    seed: o.seed,
    ...worldSources(),
  });
  const order = async (shelf: Shelf = shuffled) =>
    (await settled(env, core.shelves.resolveShelf(shelf))).ids;
  return { env, core, order };
}

// Resolves the shelf in a new activation at `at`, over the same stored records.
async function orderAt(at: number, storage: StoragePort, shelf: Shelf = shuffled) {
  const { env, core, order } = start({ at, storage });
  const ids = await order(shelf);
  await env.advance(0);
  await core.teardown();
  return ids;
}

// The shelf shows the order without the same-name shortcuts it leaves out.
const shownOf = (order: readonly number[], ids: readonly number[]) =>
  order.filter((id) => ids.includes(id));

const earlierPort = (records: Record<string, unknown>): EarlierRecordsPort => ({
  read: async (name) => (name in records ? JSON.stringify(records[name]) : undefined),
});

describe("random orders", () => {
  it("hold for 24 hours unset, across restarts, and draw again after", async () => {
    const storage = memoryStorage();
    const first = await orderAt(CLOCK, storage);
    expect(first).not.toEqual([...first].sort((a, b) => a - b));
    expect(await orderAt(CLOCK + 23 * HOUR, storage)).toEqual(first);
    expect(await orderAt(CLOCK + 25 * HOUR, storage)).not.toEqual(first);
  });

  it("hold for the shelf's own time", async () => {
    const storage = memoryStorage();
    const six = { ...shuffled, randomHoldHours: 6 };
    const first = await orderAt(CLOCK, storage, six);
    expect(await orderAt(CLOCK + 5 * HOUR, storage, six)).toEqual(first);
    expect(await orderAt(CLOCK + 7 * HOUR, storage, six)).not.toEqual(first);
  });

  it("draw again at each start with a hold of 0", async () => {
    const storage = memoryStorage();
    const each = { ...shuffled, randomHoldHours: 0 };
    const first = await orderAt(CLOCK, storage, each);
    expect(await orderAt(CLOCK + HOUR, storage, each)).not.toEqual(first);
    expect(storage.entries.get(DRAWS_KEY)).toBeUndefined();
  });

  it("draw again when the shelf's draw is dropped", async () => {
    const { env, core, order } = start({ at: CLOCK, storage: memoryStorage() });
    const first = await order();
    core.live.refresh("mix");
    expect(await order()).toEqual(first);
    core.draws.drop("mix");
    expect(await order()).not.toEqual(first);
    await env.advance(0);
    await core.teardown();
  });

  it("never keep a draft's draw, and draw nothing for a shelf with no random order", async () => {
    const storage = memoryStorage();
    const { env, core } = start({ at: CLOCK, storage });
    const draft = { ...shuffled, id: "mix-preview" };
    await settled(env, core.shelves.resolveShelf(draft, { draft: true }));
    await settled(env, core.shelves.resolveShelf({ ...shuffled, id: "named", sort: "recent" }));
    await settled(env, core.shelves.resolveShelf(shuffled));
    await env.advance(0);
    await core.teardown();
    expect(storage.entries.get(DRAWS_KEY)).toEqual([["mix", CLOCK, expect.any(Number)]]);
  });

  it("keep the 200 most recent draws", async () => {
    const storage = memoryStorage();
    const { env, core, order } = start({ at: CLOCK, storage });
    for (let i = 0; i <= 200; i++) {
      await order({ ...shuffled, id: `s${i}`, limit: 1 });
      await env.advance(1);
    }
    await core.teardown();
    const kept = storage.entries.get(DRAWS_KEY) as [string][];
    expect(kept).toHaveLength(200);
    expect(kept.map(([id]) => id)).not.toContain("s0");
  });

  it("let a drop made before the stored draws are read win", async () => {
    const storage = memoryStorage();
    const first = await orderAt(CLOCK, storage);
    const { env, core, order } = start({ at: CLOCK + HOUR, storage });
    core.draws.drop("mix");
    expect(await order()).not.toEqual(first);
    await env.advance(0);
    await core.teardown();
  });

  it("repeat in every activation when the activation's seed is fixed", async () => {
    const at = async (time: number) => {
      const { env, core, order } = start({ at: time, seed: () => 1 });
      const ids = await order();
      await core.teardown();
      await env.advance(0);
      return ids;
    };
    expect(await at(CLOCK + 2 * DAY)).toEqual(await at(CLOCK));
  });

  it("keep a recipe's pick in the activation", async () => {
    const { env, core } = start({ at: CLOCK });
    const pick = { id: "pick", title: "Pick", limit: 10, mode: "random_pick" };
    const first = await settled(env, core.shelves.resolveSmartShelf(pick));
    core.live.refresh("pick");
    const drawn = await settled(env, core.shelves.resolveSmartShelf(pick));
    expect(drawn.ids).toEqual(first.ids);
    await core.teardown();
  });
});

describe("the earlier line's random orders", () => {
  // The apps the "all" tab passes, the first of the same-name shortcuts only, and an order of them
  // the earlier line could have drawn.
  function earlierOrder() {
    const shortcuts = new Set<string>();
    const firstOfName = (app: { kind?: string; name: string }) => {
      if (app.kind !== "shortcut") return true;
      const first = !shortcuts.has(app.name);
      shortcuts.add(app.name);
      return first;
    };
    const apps = worldLibrary()
      .apps()
      .filter((app) => !app.hidden && firstOfName(app))
      .map((app) => app.appId);
    const drawn = [...apps].reverse();
    return { apps, drawn, name: `ds-random-mix-${earlierSetName(apps)}` };
  }

  it("keep the earlier order across restarts until its hold ends", async () => {
    const { drawn, name } = earlierOrder();
    const storage = memoryStorage();
    const earlierRecords = earlierPort({ [name]: { ts: CLOCK - 3 * HOUR, order: drawn } });
    const { env, core, order } = start({ at: CLOCK, storage, earlierRecords });
    const ids = await order();
    expect(ids.length).toBeGreaterThan(drawn.length - 3);
    expect(ids).toEqual(shownOf(drawn, ids));
    await env.advance(0);
    await core.teardown();
    expect(await orderAt(CLOCK + 20 * HOUR, storage)).toEqual(ids);
    expect(await orderAt(CLOCK + 22 * HOUR, storage)).not.toEqual(ids);
  });

  it("draw anew when the earlier order is too old, for other apps or not looked for", async () => {
    const { apps, drawn, name } = earlierOrder();
    const cases: [Record<string, unknown>, Shelf][] = [
      [{ [name]: { ts: CLOCK - 25 * HOUR, order: drawn } }, shuffled],
      [{ [name]: { ts: CLOCK - HOUR, order: drawn.slice(1) } }, shuffled],
      [{ [name]: { ts: CLOCK - HOUR, order: drawn } }, { ...shuffled, randomHoldHours: 0 }],
      [
        { [`ds-random-mix-${earlierSetName(apps.slice(1))}`]: { ts: CLOCK, order: drawn } },
        shuffled,
      ],
    ];
    for (const [records, shelf] of cases) {
      const { env, core, order } = start({ at: CLOCK, earlierRecords: earlierPort(records) });
      const ids = await order(shelf);
      expect(ids).not.toEqual(shownOf(drawn, ids));
      await core.teardown();
      await env.advance(0);
    }
  });

  it("put an app that came later after the earlier order", async () => {
    const { drawn } = earlierOrder();
    const storage = memoryStorage({
      [DRAWS_KEY]: [["mix", CLOCK - HOUR, 7, drawn.slice(1)]],
    });
    const ids = await orderAt(CLOCK, storage);
    expect(ids).toEqual(shownOf([...drawn.slice(1), drawn[0]], ids));
    expect(ids.at(-1)).toBe(drawn[0]);
  });

  it("name a set of apps as the earlier line did", () => {
    expect(earlierSetName([])).toBe("1505");
    expect(earlierSetName([3, 1, 2])).toBe("b86b76b");
    expect(earlierSetName([70000])).toBe(earlierSetName([70000 & 0xffff]));
  });
});
