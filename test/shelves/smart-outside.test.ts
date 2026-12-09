// A recipe's games from outside the library reach a smart shelf only while its condition is empty.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const HIDDEN_OUT = {
  match: "all",
  conditions: [{ filter: "hidden", options: { mode: "exclude" } }],
};

function start() {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const library = fakeLibrary([
    { appId: 1, name: "Amber Coast", hidden: false },
    { appId: 2, name: "Birch Hollow", hidden: false },
  ]);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    journal: { records: [], next: 1 },
  });
  core.runtime.global.api.registerSmartShelfSource({
    id: "acme.mixed",
    displayName: "Mixed",
    resolve: () => [1, 90, 2, 91],
  });
  const ids = async (id: string, condition?: object) => {
    const smart = { id, title: id, limit: 10, mode: "acme.mixed", condition };
    return (await settled(env, core.shelves.resolveSmartShelf(smart))).ids;
  };
  return { core, ids };
}

describe("a recipe's games outside the library", () => {
  it("stay only on a smart shelf whose condition is empty or absent", async () => {
    const { core, ids } = start();
    expect(await ids("narrowed", HIDDEN_OUT)).toEqual([1, 2]);
    expect(await ids("empty", { match: "all", conditions: [] })).toEqual([1, 90, 2, 91]);
    expect(await ids("none")).toEqual([1, 90, 2, 91]);
    await core.teardown();
  });

  it("stay under a group without conditions that its bounds pass, and one whose conditions are no list", async () => {
    const { core, ids } = start();
    const weighted = (threshold: number, negate = false) => ({
      match: "weighted",
      conditions: [],
      threshold,
      negate,
    });
    expect(await ids("restrictive", weighted(1))).toEqual([]);
    expect(await ids("open", weighted(0))).toEqual([1, 90, 2, 91]);
    expect(await ids("negated", weighted(1, true))).toEqual([1, 90, 2, 91]);
    expect(await ids("least", { match: "count", conditions: [], atLeast: 1 })).toEqual([]);
    expect(await ids("most", { match: "count", conditions: [], atMost: 0 })).toEqual([
      1, 90, 2, 91,
    ]);
    await expect(ids("malformed", { match: "all" })).resolves.toEqual([1, 90, 2, 91]);
    await core.teardown();
  });
});
