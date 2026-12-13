import type { DataProviderDescriptor } from "@deck-shelves/api";
import type { ItemId } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { type ActivationOptions, activate } from "../../src/activation";
import { type Found, discoveries } from "../../src/discovery/discovery";
import { clockOf } from "../../src/providers/official";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { settled } from "../support/settle";

const session = (id: number) => (id * 7) % 90;
const battery = (id: number) => (id * 3) % 40;

const quickLayer: DataProviderDescriptor = {
  id: "quicklayer",
  displayName: "QuickLayer",
  fields: ["quicklayer.averageSession", "quicklayer.batteryPerHour"].map((id) => ({
    id,
    scope: "game",
    type: "number",
    displayName: id,
    uses: ["filter", "sort"],
    dependsOnAccount: false,
  })),
  async resolve(query) {
    const row = (id: string) => ({
      "quicklayer.averageSession": { known: true as const, value: session(Number(id)) },
      "quicklayer.batteryPerHour": { known: true as const, value: battery(Number(id)) },
    });
    return { cells: Object.fromEntries(query.entities.map((id) => [id, row(id)])), complete: true };
  },
};

function start(options: Partial<ActivationOptions> = {}) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const library = worldLibrary();
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    journal: { records: [], next: 1 },
    seed: () => 1,
    ...worldSources(),
    ...options,
  });
  const found = discoveries({
    resolver: core.shelves,
    gather: core.gather,
    apps: () => library.apps().map((a) => a.appId),
    clock: () => clockOf(env),
  });
  const resolve = () => settled(env, found.resolve());
  const reasons = (f: Found, ids: readonly ItemId[]) => settled(env, found.reasons(f, ids));
  return { core, found, resolve, reasons };
}

const ids = (all: readonly Found[]) => all.map((f) => f.discovery.id);
const byId = (all: readonly Found[], id: string) => all.find((f) => f.discovery.id === id);

function held(all: readonly Found[], id: string): [Found, ItemId] {
  const found = byId(all, id);
  const first = found?.ids[0];
  if (!found || first === undefined) throw new Error(`no ${id} games`);
  return [found, first];
}

describe("the discoveries", () => {
  it("come in the catalog's order, each with games and no game leading two of them", async () => {
    const { core, found, resolve } = start();
    const all = await resolve();
    const order = found.catalog.map((d) => d.id);
    expect(ids(all)).toEqual(order.filter((id) => ids(all).includes(id)));
    expect(all.length).toBeGreaterThan(0);
    const heads = all.flatMap((f) => f.ids.slice(0, 3));
    expect(new Set(heads).size).toBe(heads.length);
    for (const f of all) expect(f.ids.length, f.discovery.id).toBeGreaterThan(0);
    await core.teardown();
  });

  it("leave out those whose provider is absent, and hold them once it registers", async () => {
    const { core, resolve } = start();
    expect(ids(await resolve())).not.toContain("short");
    expect(ids(await resolve())).not.toContain("battery");
    core.runtime.global.api.registerDataProvider(quickLayer);
    const all = await resolve();
    const short = byId(all, "short");
    const lasting = byId(all, "battery");
    expect(short?.ids.length).toBeGreaterThan(0);
    expect(lasting?.ids.length).toBeGreaterThan(0);
    const sessions = (short?.ids ?? []).map(session);
    expect(sessions.every((m) => m <= 30)).toBe(true);
    expect((lasting?.ids ?? []).map(battery).every((p) => p <= 20)).toBe(true);
    await core.teardown();
  });

  it("hold the games run without a network only once the history knows of one", async () => {
    const without = start();
    expect(ids(await without.resolve())).not.toContain("offline");
    await without.core.teardown();
    const first = worldLibrary().apps()[0]?.appId ?? 0;
    const known = start({
      playedOffline: { has: (id) => id === first, subscribe: () => () => {} },
    });
    const offline = byId(await known.resolve(), "offline");
    expect(offline?.ids).toContain(first);
    await known.core.teardown();
  });

  it("give each game its reason from the fields the discovery reads", async () => {
    const { core, resolve, reasons } = start();
    core.runtime.global.api.registerDataProvider(quickLayer);
    const all = await resolve();
    const [recent, played] = held(all, "continue");
    const said = await reasons(recent, [played]);
    expect(said.get(played)?.[0]).toMatchObject({ key: "discovery_reason_played" });
    const [short, first] = held(all, "short");
    expect((await reasons(short, [first])).get(first)).toEqual([
      { key: "discovery_reason_session", values: { minutes: session(first) } },
    ]);
    await core.teardown();
  });
});
