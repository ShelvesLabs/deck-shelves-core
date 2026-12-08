// The 3.4.2 reference's online cases through the core: the wishlist and store sources over the same
// invented store, with the same settings, child filters and owned-games options; and the friends
// recipe over friends' activity that names games outside the library.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { createOnline, onlineOn } from "../../src/online/online";
import { referenceLibrary } from "../../src/reference";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc, Stored } from "../../src/settings/values";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fixture } from "../support/reference";
import { settled } from "../support/settle";
import { library as world, type World } from "../support/snapshot";
import { fakeStore, type StoreWorld } from "../support/store";

interface OnlineCase {
  id: string;
  source: Stored;
  sort?: string;
  limit: number;
  settings?: Doc;
  down?: boolean;
  friends?: World["friends"];
}

interface Inputs {
  world: StoreWorld & { wishlist: number[] };
  cases: OnlineCase[];
}

const inputs = fixture<Inputs>("inputs/online.json");

// The invented store answers a price request for a game its search prices as the search does. The
// release never asked one for those games, so the store gives none of their details.
function searchPriced(world: StoreWorld): StoreWorld["apps"] {
  const items = Object.values(world.searches ?? {}).flat();
  const apps = items.flatMap((i) =>
    i.original ? [[i.id, priceOf(i.original, i.final ?? 0)] as const] : [],
  );
  return { ...Object.fromEntries(apps), ...world.apps };
}

const priceOf = (original: number, final: number) => ({
  final,
  initial: original,
  discount: Math.round(((original - final) / original) * 100),
});
const results = fixture<{ id: string; ids: number[] }[]>("results/online.json");

const shelfOf = (c: OnlineCase): Stored =>
  (
    migrate({
      schemaVersion: 2,
      shelves: [{ id: c.id, title: "Case", limit: c.limit, sort: c.sort, source: c.source }],
    }) as Stored
  ).shelves?.[0] ?? {};

// A smart source is a smart shelf, as the release resolves one.
const smartOf = (c: OnlineCase): Stored => {
  const { type: _type, ...source } = c.source;
  const doc = {
    schemaVersion: 2,
    smartShelves: [{ id: c.id, title: "Case", limit: c.limit, ...source }],
  };
  return (migrate(doc) as Stored).smartShelves?.[0] ?? {};
};

async function resolveCase(c: OnlineCase) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const doc = { ...migrate(defaultSettings()), onlineFeaturesEnabled: true, ...c.settings } as Doc;
  const network = fakeStore({
    ...inputs.world,
    apps: searchPriced(inputs.world),
    wishlist: c.down ? "offline" : inputs.world.wishlist,
  });
  if (c.down) network.fail("https://", "offline");
  const online = createOnline({
    network,
    storage: memoryStorage(),
    environment: env,
    document: () => doc,
  });
  const place = world();
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: referenceLibrary({ ...place, friends: c.friends ?? place.friends }),
    document: { current: () => doc as never, subscribe: () => () => {} },
    onlineData: online,
    online: () => onlineOn(doc),
  });
  const smart = c.source.type === "smart";
  return settled(
    env,
    smart ? core.shelves.resolveSmartShelf(smartOf(c)) : core.shelves.resolveShelf(shelfOf(c)),
  );
}

const expectedOf = (c: OnlineCase) =>
  results.find((r) => r.id === c.id)?.ids.slice(0, c.limit) ?? [];

describe("the 3.4.2 reference's online cases through the core", () => {
  it("gives each case's first limit ids", async () => {
    const differ: string[] = [];
    for (const c of inputs.cases) {
      const { ids } = await resolveCase(c);
      if (JSON.stringify(ids) !== JSON.stringify(expectedOf(c))) differ.push(c.id);
    }
    expect(differ).toEqual([]);
  });

  it("reports offline where the reference gave nothing with the network down", async () => {
    for (const c of inputs.cases.filter((x) => x.down)) {
      expect(await resolveCase(c)).toMatchObject({ ids: [], state: "offline" });
    }
  });
});
