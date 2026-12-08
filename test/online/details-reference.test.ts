// The 3.4.2 reference's store details cases through the core: shelves sorted by the store's scores
// or on the system's compatibility, short descriptions and screenshots, over the same invented store.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { createOnline } from "../../src/online/online";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc, Stored } from "../../src/settings/values";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary } from "../support/library";
import { fixture } from "../support/reference";
import { settled } from "../support/settle";
import { fakeStore, type StoreWorld } from "../support/store";

interface DetailsCase {
  id: string;
  source: Stored;
  sort?: string;
  limit: number;
  settings?: Doc;
}

interface Inputs {
  world: StoreWorld;
  cases: DetailsCase[];
  descriptions: number[];
  screenshots: number[];
}

interface Results {
  cases: { id: string; ids: number[] }[];
  descriptions: { appId: number; text: string | null }[];
  screenshots: Record<string, string[]>;
}

const inputs = fixture<Inputs>("inputs/online-details.json");
const results = fixture<Results>("results/online-details.json");

const shelfOf = (c: DetailsCase): Stored =>
  (
    migrate({
      schemaVersion: 2,
      shelves: [{ id: c.id, title: "Case", limit: c.limit, sort: c.sort, source: c.source }],
    }) as Stored
  ).shelves?.[0] ?? {};

function start(settings: Doc = {}) {
  const env = {
    ...manualEnvironment(Date.parse("2026-10-15T15:00:00Z")),
    system: "steamos" as const,
  };
  const doc = { ...migrate(defaultSettings()), onlineFeaturesEnabled: true, ...settings } as Doc;
  const library = worldLibrary();
  const online = createOnline({
    network: fakeStore(inputs.world),
    storage: memoryStorage(),
    library,
    environment: env,
    document: () => doc,
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    document: { current: () => doc as never, subscribe: () => () => {} },
    onlineData: online,
  });
  return { env, online, core };
}

const expectedOf = (c: DetailsCase) =>
  results.cases.find((r) => r.id === c.id)?.ids.slice(0, c.limit) ?? [];

describe("the 3.4.2 reference's store details cases through the core", () => {
  it("gives each case's first limit ids", async () => {
    const differ: string[] = [];
    for (const c of inputs.cases) {
      const p = start(c.settings);
      const { ids } = await settled(p.env, p.core.shelves.resolveShelf(shelfOf(c)));
      if (JSON.stringify(ids) !== JSON.stringify(expectedOf(c))) differ.push(c.id);
    }
    expect(differ).toEqual([]);
  });

  it("gives the same short descriptions and screenshots", async () => {
    const p = start();
    const texts = [];
    for (const appId of inputs.descriptions)
      texts.push({ appId, text: (await p.online.shortDescription(appId)) ?? null });
    expect(texts).toEqual(results.descriptions);
    const shots = await p.online.screenshots(inputs.screenshots);
    expect(Object.fromEntries([...shots].map(([id, list]) => [String(id), list]))).toEqual(
      results.screenshots,
    );
  });
});
