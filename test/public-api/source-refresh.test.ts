// A plugin refreshes the sources it registered, and only those.
import { describe, expect, it } from "vitest";
import { collection, external, shelf, shownWorld, smartShelf, union } from "../support/shown";

const SHELVES = {
  shelves: [
    shelf("plain", external("one.picks")),
    shelf("nested", union(collection(), union(external("one.picks")))),
    shelf("theirs", external("two.picks")),
  ],
  smartShelves: [smartShelf("smart", "daily_pick", { compositeModes: ["one.picks"] })],
};
const ON_SHOW = ["plain", "nested", "smart", "theirs"];

// The first plugin has a source and a recipe under one id, the second a source of its own.
async function twoPlugins(doc = {}) {
  const cued: string[] = [];
  const t = shownWorld({ ...SHELVES, ...doc }, { refreshShelf: (id) => cued.push(id) });
  let asked = 0;
  const one = t.mount("one", (api) => {
    api.registerShelfSource({ id: "one.picks", resolve: () => [1, 2] });
    api.registerSmartShelfSource({
      id: "one.picks",
      resolve() {
        asked += 1;
        return [3];
      },
    });
  });
  const two = t.mount("two", (api) => {
    api.registerShelfSource({ id: "two.picks", resolve: () => [4] });
  });
  for (const id of ON_SHOW) t.show(id);
  await t.settle();
  t.calls.length = 0;
  return { ...t, one, two, cued, asked: () => asked };
}

describe("the source refresh", () => {
  it("resolves once each shelf on show that names the plugin's source, with no cue of a manual refresh", async () => {
    const t = await twoPlugins();
    for (let i = 0; i < 3; i++) t.one.api.refreshShelfSource("one.picks");
    await t.settle();
    expect([...t.calls].sort()).toEqual(["nested", "plain", "smart"]);
    expect(t.cued).toEqual([]);
  });

  it("asks the recipe again, where any other change reuses its kept answer", async () => {
    const t = await twoPlugins();
    t.collect([1, 2, 3]);
    await t.settle();
    expect(t.asked()).toBe(1);
    t.one.api.refreshShelfSource("one.picks");
    await t.settle();
    expect(t.asked()).toBe(2);
  });

  it("does nothing for another plugin's source, an id nobody registered or the global's own API", async () => {
    const t = await twoPlugins();
    t.one.api.refreshShelfSource("two.picks");
    t.one.api.refreshShelfSource("nobody.picks");
    t.global.refreshShelfSource("one.picks");
    await t.settle();
    expect(t.calls).toEqual([]);
    expect(t.asked()).toBe(1);
  });

  it("does nothing once the plugin is canceled", async () => {
    const t = await twoPlugins();
    t.one.cancel();
    await t.settle();
    t.calls.length = 0;
    t.one.api.refreshShelfSource("one.picks");
    await t.settle();
    expect(t.calls).toEqual([]);
  });

  it("reaches a source only while its registration stands, a context-aware one included", async () => {
    const t = shownWorld({ shelves: [shelf("near", external("three.near"))] });
    let release = () => {};
    const three = t.mount("three", (api) => {
      release = api.registerContextAwareShelfSource({ id: "three.near", resolve: () => [2] });
    });
    t.show("near");
    await t.settle();
    three.api.refreshShelfSource("three.near");
    await t.settle();
    expect(t.count("near")).toBe(2);
    release();
    await t.settle();
    t.calls.length = 0;
    three.api.refreshShelfSource("three.near");
    await t.settle();
    expect(t.calls).toEqual([]);
  });

  it("reaches only the kind each plugin registered under an id two of them share", async () => {
    const t = shownWorld({
      shelves: [
        shelf("listed", external("shared")),
        shelf("cooked", { type: "smart", mode: "shared" }),
      ],
    });
    const lister = t.mount("lister", (api) => {
      api.registerShelfSource({ id: "shared", resolve: () => [1] });
    });
    const cook = t.mount("cook", (api) => {
      api.registerSmartShelfSource({ id: "shared", resolve: () => [2] });
    });
    for (const id of ["listed", "cooked"]) t.show(id);
    await t.settle();
    t.calls.length = 0;
    lister.api.refreshShelfSource("shared");
    await t.settle();
    expect(t.calls).toEqual(["listed"]);
    cook.api.refreshShelfSource("shared");
    await t.settle();
    expect(t.calls).toEqual(["listed", "cooked"]);
  });

  it("does nothing while the user has the plugin's integration off", async () => {
    const t = await twoPlugins({ integrationsEnabled: { one: false } });
    t.one.api.refreshShelfSource("one.picks");
    await t.settle();
    expect(t.calls).toEqual([]);
    t.change({ integrationsEnabled: { one: true } });
    await t.settle();
    t.calls.length = 0;
    t.one.api.refreshShelfSource("one.picks");
    await t.settle();
    expect([...t.calls].sort()).toEqual(["nested", "plain", "smart"]);
  });

  it("stops a shelf it resolves more than 20 times in 10 s", async () => {
    const t = shownWorld({ shelves: [shelf("plain", external("one.picks"))] });
    const one = t.mount("one", (api) => {
      api.registerShelfSource({ id: "one.picks", resolve: () => [1, 2] });
    });
    t.show("plain");
    await t.settle();
    for (let i = 0; i < 25; i++) {
      one.api.refreshShelfSource("one.picks");
      await t.settle();
    }
    expect(t.count("plain")).toBe(20);
    expect(t.core.stopped.list()).toEqual(["plain"]);
  });
});
