// What a shelf's snapshot gathers: only the fields its request reads, and nothing at all when the
// snapshot would be too large to read at once.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import { recipeReads } from "../../src/providers/recipes";
import { definitionsOf } from "../../src/shelves/aliases";
import { gatheredFields } from "../../src/shelves/resolve";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment, recordingLog } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const ROLES = ["game.name", "game.hidden", "game.nonSteam", "game.launcher"];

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

describe("what a shelf's snapshot gathers", () => {
  it("is what its conditions and sorts read, the name and the Engine's roles", () => {
    const { core } = start(appsOf(3));
    const definitions = definitionsOf(core.registry);
    const fields = gatheredFields(installed.source as Stored, ["recent"], definitions);
    expect([...fields].sort()).toEqual(
      [...ROLES, "game.installed", "game.lastPlayed", "game.sortName"].sort(),
    );
  });

  it("holds what the resolver adds for the client's tabs and the online sources", () => {
    const { core } = start(appsOf(3));
    const definitions = definitionsOf(core.registry);
    const tab = gatheredFields({ type: "tab", tab: "favorites" }, [], definitions);
    expect([...tab]).toEqual(expect.arrayContaining(["game.favorite", "game.kind"]));
    const wishlist = gatheredFields(
      { type: "composite", sources: [{ type: "wishlist" }] },
      [],
      definitions,
    );
    expect([...wishlist]).toContain("game.inLibrary");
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
    const t = start(appsOf(70_000));
    const result = await settled(t.env, t.core.shelves.resolveShelf(installed));
    expect(result.state).toBe("error");
    expect(t.cellsAsked()).toBe(0);
    expect(t.core.stopped.list()).toEqual(["installed"]);
    expect(t.log.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "a shelf was not resolved: its snapshot would be too large",
        fields: { shelf: "installed", cells: 420_000, most: 400_000 },
      }),
    );
  });
});
