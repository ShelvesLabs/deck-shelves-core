// Shelves and smart shelves with the unlimited flag on: what they ask their sources, every game
// they show, and what a request made from one keeps to its limit.
import type { SmartShelfSourceDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { type Alert, requestOf } from "../../src/alerts/requests";
import { previewShelf } from "../../src/editor/preview";
import { rowRequest } from "../../src/recents/controller";
import type { Doc, Stored } from "../../src/settings/values";
import { canonicalShelf } from "../../src/shelves/canonical";
import { requestKey } from "../../src/shelves/reads";
import { memoryStorage } from "../support/fakes";
import { settled } from "../support/settle";
import {
  collection,
  external,
  games,
  listed,
  shelf,
  shownWorld,
  smartShelf,
  union,
} from "../support/shown";

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
const ON = { limit: 20, unlimited: true };

// 300 games in one collection, 30 of them in another, and a plugin's source that records what it is
// asked and gives as many.
function world(count = 300) {
  const collections = [listed("c1", upTo(count)), listed("few", upTo(30))];
  const t = shownWorld({}, { apps: games(count), collections });
  const asked: number[] = [];
  t.mount("acme", (api) => {
    const resolve = (limit: number) => {
      asked.push(limit);
      return upTo(Math.min(limit, count));
    };
    api.registerShelfSource({ id: "acme.all", resolve });
  });
  const resolve = (entry: Doc) => settled(t.env, t.core.shelves.resolveShelf(entry as Stored));
  return { ...t, asked, resolve };
}

describe("an unlimited shelf", () => {
  it("gives every game of its source, and the limit's with the flag off or dropped", async () => {
    const t = world();
    const ids = async (more: Doc) => (await t.resolve(shelf("s", collection(), more))).ids.length;
    expect(await ids(ON)).toBe(300);
    for (const unlimited of [undefined, false, "yes"])
      expect(await ids({ limit: 20, unlimited })).toBe(20);
    expect((await t.resolve(shelf("s", collection(), ON))).total).toBe(300);
  });

  it("asks a plugin's source within the same bounds and shows all it gave", async () => {
    const t = world(800);
    const all = await t.resolve(shelf("s", external("acme.all"), ON));
    const some = await t.resolve(shelf("s", external("acme.all"), { limit: 20 }));
    expect(t.asked).toEqual([600, 200]);
    expect([all.ids.length, some.ids.length]).toEqual([600, 20]);
  });

  it("keeps a composite child's own limit", async () => {
    const t = world();
    const few = { ...collection("few"), sort: "alphabetical", limit: 5 };
    const { ids } = await t.resolve(shelf("s", union(few, external("acme.all")), ON));
    expect(ids).toHaveLength(300);
    const cut = await t.resolve(
      shelf("s", { ...union(few), combine: "intersection" }, { ...ON, id: "i" }),
    );
    expect(cut.ids).toEqual([1, 2, 3, 4, 5]);
  });

  it("resolves again when the flag turns on or off, never when off replaces unset", () => {
    const key = (more: Doc) =>
      requestKey(canonicalShelf(shelf("s", collection(), more), "shelf"), false, "");
    expect(key({ unlimited: false })).toBe(key({}));
    expect(key({ unlimited: true })).not.toBe(key({}));
    expect(key({})).not.toContain("unlimited");
  });
});

describe("an unlimited smart shelf", () => {
  const MINUTES = 60_000;
  const recipe = (more: Doc = {}) => smartShelf("m", "acme.recipe", more);
  // Every other game of the library.
  const half = { field: "game.playtime", operator: "greaterThan", value: 1 };

  function smartWorld(entry: Doc, more: { storage?: ReturnType<typeof memoryStorage> } = {}) {
    const apps = games(800).map((app) => ({ ...app, playtimeMinutes: (app.appId % 2) * 100 }));
    const t = shownWorld({ smartShelves: [entry] }, { apps, ...more });
    const asked: number[] = [];
    t.global.registerSmartShelfSource({
      id: "acme.recipe",
      resolve(limit) {
        asked.push(limit);
        return upTo(300);
      },
    });
    t.show("m");
    const shown = async () => {
      await t.settle();
      return t.core.live.current("m")?.ids.length;
    };
    return { ...t, asked, shown };
  }

  it("asks its recipe for the same number with or without a condition, uncut", async () => {
    const plain = smartWorld(recipe(ON));
    expect(await plain.shown()).toBe(300);
    const narrowed = smartWorld(recipe({ ...ON, condition: half }));
    expect(await narrowed.shown()).toBe(150);
    expect([plain.asked, narrowed.asked]).toEqual([[500], [500]]);
    const limited = smartWorld(recipe({ limit: 20 }));
    expect(await limited.shown()).toBe(20);
    const both = smartWorld(recipe({ limit: 20, condition: half }));
    expect(await both.shown()).toBe(20);
    expect([limited.asked, both.asked]).toEqual([[20], [200]]);
  });

  it("asks each combined recipe for that number, and a recipe inside a composite too", async () => {
    const other = { ...recipe(ON), compositeModes: ["acme.recipe", "acme.other"] };
    const t = smartWorld(other);
    const asked: number[] = [];
    t.global.registerSmartShelfSource({
      id: "acme.other",
      resolve(limit) {
        asked.push(limit);
        return upTo(400).slice(200);
      },
    });
    expect(await t.shown()).toBe(400);
    expect(asked).toEqual([500]);
    const inside = union({ type: "smart", mode: "acme.recipe" }, collection("c1"));
    await settled(t.env, t.core.shelves.resolveShelf(shelf("s", inside, ON) as Stored));
    expect(t.asked).toEqual([500, 500]);
  });

  it("gives the whole library to the custom recipe's condition", async () => {
    const t = smartWorld(smartShelf("m", "custom", { ...ON, condition: half }));
    expect(await t.shown()).toBe(400);
    expect(t.core.live.current("m")).not.toHaveProperty("partial");
  });

  it("stays unlimited through every refresh, and draws a kept answer whole", async () => {
    const storage = memoryStorage();
    const entry = recipe({ ...ON, refreshIntervalMinutes: 10 });
    const t = smartWorld(entry, { storage });
    expect(await t.shown()).toBe(300);
    t.library.change();
    expect(await t.shown()).toBe(300);
    expect(t.asked).toEqual([500]);
    await t.env.advance(11 * MINUTES);
    t.library.change();
    expect(await t.shown()).toBe(300);
    t.core.live.refresh("m");
    expect(await t.shown()).toBe(300);
    t.core.live.refreshSource("smartSource", "acme.recipe");
    expect(await t.shown()).toBe(300);
    expect(t.asked).toEqual([500, 500, 500, 500]);
    await t.core.teardown();
    const again = smartWorld(entry, { storage });
    expect(await again.shown()).toBe(300);
    expect(again.asked).toEqual([]);
  });

  it("asks at once when a limited shelf with a kept answer turns unlimited", async () => {
    const t = smartWorld(recipe({ limit: 20 }));
    expect(await t.shown()).toBe(20);
    t.change({ smartShelves: [recipe(ON)] });
    expect(await t.shown()).toBe(300);
    expect(t.asked).toEqual([20, 500]);
  });

  it("asks a recipe that is never reused each time, for the same number", async () => {
    const t = smartWorld(smartShelf("m", "friends_playing", ON));
    const entry = t.core.registry.find<SmartShelfSourceDescriptor>(
      "smartSource",
      "friends_playing",
    );
    const asked: number[] = [];
    Object.assign(entry?.descriptor as object, {
      resolve(limit: number) {
        asked.push(limit);
        return upTo(300);
      },
    });
    for (let i = 0; i < 3; i++) {
      const before = asked.length;
      t.library.change();
      expect(await t.shown()).toBe(300);
      expect(asked.length).toBeGreaterThan(before);
    }
    expect(new Set(asked)).toEqual(new Set([500]));
  });
});

describe("a request made from an unlimited shelf", () => {
  const all = shelf("s", collection(), ON) as Stored;

  it("counts up to the preview's own number", async () => {
    const t = world(800);
    const { ids } = await t.resolve(previewShelf(all, 20, false));
    expect(ids).toHaveLength(500);
  });

  it("fills the client's recents row up to the limit", async () => {
    const t = world();
    expect((await t.resolve(rowRequest(all))).ids).toHaveLength(20);
  });

  it("checks an alert as the limited shelf does", () => {
    const alert = { id: "a", target: { kind: "shelf", id: "s" } } as Alert;
    const request = (one: Stored) => requestOf({ shelves: [one] }, alert);
    expect(request(all)).toEqual(request(shelf("s", collection(), { limit: 20 }) as Stored));
  });
});

describe("the result a plugin reads of an unlimited shelf", () => {
  async function read(source: Doc, count: number, more: Doc = ON) {
    const t = world(count);
    t.change({ shelves: [shelf("s", source, more)] });
    t.show("s");
    await t.settle();
    const api = t.global;
    return {
      first: api.getShelfResult("s"),
      page: (offset: number) => api.getShelfResult("s", { offset }),
    };
  }

  it("names no limit, and is read whole a page at a time", async () => {
    const { first, page } = await read(collection(), 230);
    expect(first).not.toHaveProperty("limit");
    expect(first).toMatchObject({ count: 230, total: 230, complete: true });
    expect([0, 100, 200].flatMap((offset) => page(offset)?.ids ?? [])).toEqual(upTo(230));
  });

  it("is complete without a total unless a source gave all it was asked for", async () => {
    expect((await read(external("acme.all"), 230)).first).toMatchObject({ complete: true });
    const cut = (await read(external("acme.all"), 800)).first;
    expect(cut).toMatchObject({ count: 600, complete: false });
    expect(cut).not.toHaveProperty("total");
  });
});
