// The reference's online cases through the core: what each asks the Engine and what comes back.
import type { Request } from "@santojon/resolver";
import { describe, expect, it, vi } from "vitest";
import { activate } from "../../src/activation";
import { createOnline, onlineOn } from "../../src/online/online";
import { referenceLibrary } from "../../src/reference";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc, Stored } from "../../src/settings/values";
import { CLOCK, storedCase } from "../support/cases";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { recordedFile, recordedText } from "../support/recorded";
import { fixture } from "../support/reference";
import { settled } from "../support/settle";
import { library as world, type World } from "../support/snapshot";
import { fakeStore, type StoreWorld } from "../support/store";

// Every request the Engine gets.
const asked = vi.hoisted(() => [] as unknown[]);

vi.mock("@santojon/resolver", async (original) => {
  const engine = await original<typeof import("@santojon/resolver")>();
  const resolve: typeof engine.resolve = (request, ...rest) => {
    asked.push(request);
    return engine.resolve(request, ...rest);
  };
  const resolveGradually: typeof engine.resolveGradually = (request, ...rest) => {
    asked.push(request);
    return engine.resolveGradually(request, ...rest);
  };
  return { ...engine, resolve, resolveGradually };
});

interface OnlineCase {
  id: string;
  source: Stored;
  sort?: string;
  limit: number;
  settings?: Doc;
  down?: boolean;
  friends?: World["friends"];
}

const inputs = fixture<{ world: StoreWorld & { wishlist: number[] }; cases: OnlineCase[] }>(
  "inputs/online.json",
);

const priceOf = (original: number, final: number) => ({
  final,
  initial: original,
  discount: Math.round(((original - final) / original) * 100),
});

// The store prices a game its search lists as the search does.
function searchPriced(store: StoreWorld): StoreWorld["apps"] {
  const items = Object.values(store.searches ?? {}).flat();
  const apps = items.flatMap((i) =>
    i.original ? [[i.id, priceOf(i.original, i.final ?? 0)] as const] : [],
  );
  return { ...Object.fromEntries(apps), ...store.apps };
}

function start(c: OnlineCase) {
  const env = manualEnvironment(CLOCK);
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
  return { env, core };
}

async function resolved(c: OnlineCase) {
  const { env, core } = start(c);
  const { list, entry } = storedCase({ ...c, shelfId: c.id });
  asked.length = 0;
  const result = await settled(
    env,
    list === "smartShelves"
      ? core.shelves.resolveSmartShelf(entry)
      : core.shelves.resolveShelf(entry),
  );
  const requests = (asked as Request[]).map((r) => ({
    source: r.source,
    limit: r.limit,
    sort: r.sort,
  }));
  await core.teardown();
  return { id: c.id, requests, state: result.state, ids: result.ids };
}

describe("the reference's online cases, as recorded", () => {
  it("asks the Engine the same and gets the same for each", async () => {
    const records = [];
    for (const c of inputs.cases) records.push(await resolved(c));
    await expect(recordedText(records)).toMatchFileSnapshot(recordedFile("online"));
  });
});
