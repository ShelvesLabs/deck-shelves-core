// What a shelf's snapshot gathers: only the fields its request reads, and nothing at all when the
// snapshot would be too large to read at once.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import { recipeReads } from "../../src/providers/recipes";
import { definitionsOf } from "../../src/shelves/aliases";
import { NAME_SORT } from "../../src/providers/definitions";
import { gatherer } from "../../src/shelves/gather";
import { gatheredFields, shelfDependencies } from "../../src/shelves/resolve";
import { schemaOf } from "../../src/shelves/schema";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment, recordingLog } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

// The roles same-name shortcuts of one launcher are told apart by.
const ROLES = ["game.name", "game.nonSteam", "game.launcher"];

const appsOf = (count: number): LibraryApp[] =>
  Array.from({ length: count }, (_, i) => ({
    appId: i + 1,
    name: `Game ${i + 1}`,
    installed: i % 2 === 0,
    lastPlayed: i * 1_000,
  }));

function start(apps: LibraryApp[]) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const log = recordingLog();
  const core = activate({ host: fakeHost(), environment: env, library: fakeLibrary(apps), log });
  const cellsAsked = () => core.broker.diagnostics().find((d) => d.id === "game")?.cellsAsked;
  return { env, core, log, cellsAsked };
}

const installed: Stored = {
  id: "installed",
  enabled: true,
  limit: 10,
  sort: "alphabetical",
  source: { type: "filter", filter: { condition: { filter: "installed" } } },
};

function gathered(core: ReturnType<typeof start>["core"], shelf: Stored): string[] {
  const definitions = definitionsOf(core.registry);
  const read = shelfDependencies(shelf, shelf.source, definitions, schemaOf(core.registry));
  const byName = definitions.sorts?.[NAME_SORT.keys]?.parts.flatMap((p) =>
    "field" in p ? [p.field] : [],
  );
  return [...gatheredFields(read, shelf.source, byName ?? [])].sort();
}

describe("what a shelf's snapshot gathers", () => {
  it("is what its request reads: conditions, sorts, the name order and the roles its rules read", () => {
    const { core } = start(appsOf(3));
    expect(gathered(core, { ...installed, sort: "recent" })).toEqual(
      [...ROLES, "game.installed", "game.lastPlayed", "game.sortName"].sort(),
    );
    const hidden = {
      id: "h",
      source: { type: "collection", collectionId: "c" },
      sort: "alphabetical",
    };
    expect(gathered(core, hidden)).toContain("game.hidden");
  });

  it("holds what the resolver adds for the client's tabs and the online sources", () => {
    const { core } = start(appsOf(3));
    const tab = (id: string) => gathered(core, { id: "t", source: { type: "tab", tab: id } });
    expect(tab("favorites")).toContain("game.favorite");
    expect(tab("favorites")).not.toContain("game.statusGroups");
    expect(tab("ready_to_play")).toEqual(
      expect.arrayContaining(["game.installedElsewhere", "game.statusGroups", "game.kind"]),
    );
    const wishlist = gathered(core, {
      id: "w",
      source: { type: "composite", sources: [{ type: "wishlist" }] },
    });
    expect(wishlist).toContain("game.inLibrary");
  });

  it("holds each game cell under its app's number, and a device cell asked for under every app", async () => {
    const known = (value: unknown) => ({ state: "known", value }) as const;
    const field = (type: string, scope: string) => ({ type, descriptor: { scope } });
    const broker = {
      fields: () =>
        new Map([
          ["game.name", field("string", "game")],
          ["device.docked", field("boolean", "device")],
          ["device.charging", field("boolean", "device")],
        ]),
      snapshot: async (query: { scope: string }) => ({
        completeness: "complete",
        cells:
          query.scope === "game"
            ? new Map([
                [
                  "game.name",
                  new Map([
                    ["20", known("B")],
                    ["10", known("A")],
                  ]),
                ],
              ])
            : new Map([
                ["device.docked", new Map([["local", known(true)]])],
                ["device.charging", new Map()],
              ]),
      }),
    };
    const gather = gatherer(broker as never, () => [10, 20, 30]);
    const got = await gather([20, 10], undefined, new Set(["game.name", "device.docked"]));
    const cells = [...got.snapshot.cells].map(([id, row]) => [id, [...row]]);
    expect(cells).toEqual([
      [
        "game.name",
        [
          [20, known("B")],
          [10, known("A")],
        ],
      ],
      [
        "device.docked",
        [
          [20, known(true)],
          [10, known(true)],
        ],
      ],
    ]);
    expect([...got.device]).toEqual([
      ["device.docked", known(true)],
      ["device.charging", { state: "unknown" }],
    ]);
    expect(got.snapshot.items).toEqual([10, 20, 30]);
    expect(got.snapshot.loading).toBe(false);
  });

  it("leaves out a sort key no field or definition holds", () => {
    const { core } = start(appsOf(3));
    expect(gathered(core, { ...installed, sort: "acme.order" })).not.toContain("acme.order");
  });

  it("asks the game provider only for those fields", async () => {
    const t = start(appsOf(40));
    const result = await settled(t.env, t.core.shelves.resolveShelf(installed));
    expect(result.ids).toHaveLength(10);
    expect(t.cellsAsked()).toBe(40 * (ROLES.length + 2));
  });

  it("of a recipe is what the recipe reads", async () => {
    const t = start(appsOf(40));
    const smart = { id: "recent", enabled: true, limit: 5, mode: "recently_played" };
    await settled(t.env, t.core.shelves.resolveSmartShelf(smart));
    const reads = new Set([...recipeReads("recently_played"), ...ROLES, "game.sortName"]);
    expect(t.cellsAsked()).toBe(40 * reads.size);
  });

  it("is nothing past 400,000 cells: the shelf fails and stops until its refresh", async () => {
    const t = start(appsOf(90_000));
    const result = await settled(t.env, t.core.shelves.resolveShelf(installed));
    expect(result.state).toBe("error");
    expect(t.cellsAsked()).toBe(0);
    expect(t.core.stopped.list()).toEqual(["installed"]);
    expect(t.log.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "a shelf was not resolved: its snapshot would be too large",
        fields: { shelf: "installed", cells: 450_000, most: 400_000 },
      }),
    );
  });
});
