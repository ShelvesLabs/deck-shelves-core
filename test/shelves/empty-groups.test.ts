// A group stored without conditions passes every app, negated or not, wherever a shelf keeps it.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import { passEmptyGroups } from "../../src/shelves/empty-groups";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", installed: true },
  { appId: 2, name: "Birch Hollow", installed: false },
  { appId: 3, name: "Copper Tide", installed: true },
];
const INSTALLED = { filter: "installed" };
const empty = (match: string, negate = false) => ({ match, conditions: [], negate });
const EMPTIES = [empty("all"), empty("all", true), empty("any"), empty("any", true)];

function start() {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: fakeLibrary(APPS, { collections: [{ id: "c1", name: "Club", appIds: [3, 2] }] }),
    journal: { records: [], next: 1 },
  });
  core.runtime.global.api.registerSmartShelfSource({
    id: "acme.two",
    displayName: "Two",
    resolve: () => [2, 3],
  });
  const ids = async (source: Stored) => {
    const shelf = { id: "s", title: "S", limit: 10, sort: "alphabetical", source };
    return (await settled(env, core.shelves.resolveShelf(shelf))).ids;
  };
  const filtered = (condition: object) => ids({ type: "filter", filter: { condition } });
  return { core, env, ids, filtered };
}

describe("a group stored without conditions", () => {
  it("passes every app as a filter's whole condition, negated or not", async () => {
    const { core, filtered } = start();
    for (const group of EMPTIES)
      expect(await filtered(group), JSON.stringify(group)).toEqual([1, 2, 3]);
    await core.teardown();
  });

  it("passes inside another group, so an any group passes with it and an all group reads the rest", async () => {
    const { core, filtered } = start();
    for (const group of EMPTIES) {
      expect(await filtered({ match: "any", conditions: [INSTALLED, group] })).toEqual([1, 2, 3]);
      expect(await filtered({ match: "all", conditions: [INSTALLED, group] })).toEqual([1, 3]);
    }
    await core.teardown();
  });

  it("passes among the conditions a composite type keeps", async () => {
    const { core, filtered } = start();
    const kept = (filter: string, group: object) => ({ filter, options: { conditions: [group] } });
    for (const group of EMPTIES) {
      expect(await filtered(kept("priorityFilter", group))).toEqual([1, 2, 3]);
      expect(await filtered(kept("exclusionGroup", group))).toEqual([]);
    }
    await core.teardown();
  });

  it("passes as the child filter of a collection and as a smart shelf's condition", async () => {
    const { core, env, ids } = start();
    for (const group of EMPTIES) {
      const collection = { type: "collection", collectionId: "c1", childFilter: group };
      expect(await ids(collection)).toEqual([2, 3]);
      const smart = { id: "m", title: "M", limit: 10, mode: "acme.two", condition: group };
      expect((await settled(env, core.shelves.resolveSmartShelf(smart))).ids).toEqual([2, 3]);
    }
    await core.teardown();
  });

  it("leaves a count group to its bounds, negated or not", async () => {
    const { core, filtered } = start();
    const least = { match: "count", conditions: [], atLeast: 1 };
    expect(passEmptyGroups(least)).toEqual(least);
    expect(await filtered(least)).toEqual([]);
    expect(await filtered({ ...least, negate: true })).toEqual([1, 2, 3]);
    const none = { match: "count", conditions: [], atMost: 0, negate: true };
    expect(await filtered(none)).toEqual([]);
    expect(await filtered({ match: "any", conditions: [INSTALLED, none] })).toEqual([1, 3]);
    await core.teardown();
  });

  it("reads only the conditions a composite type keeps, never a plugin type's own option", () => {
    const records = [{ id: "a" }, { match: "any", conditions: [] }];
    const plugin = { filter: "acme.picks", options: { conditions: records } };
    expect(passEmptyGroups(plugin)).toBe(plugin);
    const priority = { filter: "priorityFilter", options: { conditions: [empty("any", true)] } };
    expect(passEmptyGroups(priority)).toEqual({
      filter: "priorityFilter",
      options: { conditions: [{ match: "all", conditions: [] }] },
    });
  });

  it("leaves a weighted group to its threshold, and a tree deeper than any reading as stored", () => {
    const weighted = { match: "weighted", conditions: [], threshold: 0 };
    expect(passEmptyGroups(weighted)).toEqual(weighted);
    let deep: object = empty("any");
    for (let i = 0; i < 40; i += 1) deep = { match: "all", conditions: [deep] };
    expect(JSON.stringify(passEmptyGroups(deep))).toBe(JSON.stringify(deep));
  });
});
