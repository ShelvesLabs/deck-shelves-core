// A built-in provider and a plugin's provider that answer alike give the same result, through the
// same path.
import type { DataProviderDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", playtimeMinutes: 30 },
  { appId: 2, name: "Birch Hollow", playtimeMinutes: 300 },
  { appId: 3, name: "Copper Tide", playtimeMinutes: 0 },
  { appId: 4, name: "Dawn Relay", playtimeMinutes: 90 },
];
const PINNED = [4, 2, 1];

function start() {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: fakeLibrary(APPS),
    journal: { records: [], next: 1 },
    lists: (id) => (id === "pinned_games" ? PINNED : undefined),
  });
  const plugin = core.runtime.global.api;
  plugin.registerShelfSource({ id: "acme.pinned", resolve: () => [...PINNED] });
  const playtime: DataProviderDescriptor = {
    id: "acme",
    displayName: "Acme",
    fields: [
      {
        id: "acme.playtime",
        scope: "game",
        type: "duration",
        unit: "minutes",
        displayName: "Played",
        uses: ["filter", "sort"],
        dependsOnAccount: false,
      },
    ],
    async resolve(query) {
      const minutes = new Map(APPS.map((a) => [String(a.appId), a.playtimeMinutes ?? 0]));
      const cells = Object.fromEntries(
        query.entities.map((e) => [
          e,
          {
            "acme.playtime": minutes.has(e)
              ? { known: true as const, value: minutes.get(e) as number }
              : { known: false as const },
          },
        ]),
      );
      return { cells, complete: true };
    },
  };
  plugin.registerDataProvider(playtime);
  const resolve = (shelf: Record<string, unknown>) =>
    settled(env, core.shelves.resolveShelf(shelf));
  return { core, env, resolve };
}

const shelf = (source: Stored, more = {}) => ({ id: "s", title: "S", limit: 10, source, ...more });
const same = (r: { ids: readonly number[]; state: string; total?: number; revision: string }) => ({
  ids: r.ids,
  state: r.state,
  total: r.total,
  revision: r.revision,
});

describe("built-in and plugin providers", () => {
  it("give the same result for a built-in list and a plugin's source answering alike", async () => {
    const { resolve, core } = start();
    for (const sort of [undefined, "alphabetical", "playtime"]) {
      const builtin = await resolve(shelf({ type: "builtin", sourceId: "pinned_games" }, { sort }));
      const external = await resolve(
        shelf({ type: "external", sourceId: "acme.pinned" }, { sort }),
      );
      expect(same(external)).toEqual(same(builtin));
    }
    await core.teardown();
  });

  it("give the same result for an official field and the same field from a plugin", async () => {
    const { resolve, core } = start();
    const on = (field: string) =>
      resolve(
        shelf(
          {
            type: "filter",
            filter: {
              condition: { field, operator: "greaterThan", value: 20 },
              sort: field,
              sortReverse: true,
            },
          },
          {},
        ),
      );
    const official = await on("game.playtime");
    const plugin = await on("acme.playtime");
    expect(official.ids).toEqual([2, 4, 1]);
    expect(same(plugin)).toEqual(same(official));
    await core.teardown();
  });

  it("discards a source's answer that settles after its registration ended", async () => {
    const { core, env } = start();
    let answer: (ids: number[]) => void = () => {};
    const stop = core.runtime.global.api.registerShelfSource({
      id: "acme.slow",
      resolve: () => new Promise<number[]>((r) => (answer = r)),
    });
    const pending = core.shelves.resolveShelf(shelf({ type: "external", sourceId: "acme.slow" }));
    await env.advance(0);
    stop();
    answer([1, 2]);
    const result = await settled(env, pending);
    expect(result.ids).toEqual([]);
    expect(result.state).toBe("absent");
    await core.teardown();
  });
});
