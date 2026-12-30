import { describe, expect, it } from "vitest";
import type { LibraryList } from "../../src/ports";
import { steamCollections } from "../../src/steam-collections/collections";
import { LINKS_KEY, linkOf, linksOf } from "../../src/steam-collections/links";
import { memoryStorage } from "../support/fakes";
import { fakeLibrary } from "../support/library";
import { fakeSteamCollections } from "../support/steam-collections";

function world(lists: LibraryList[] = [], stored: Record<string, unknown> = {}) {
  const fake = fakeSteamCollections(lists, true);
  const storage = memoryStorage(stored);
  const state = { account: "acc-1" as string | undefined, now: 1_000 };
  const feature = steamCollections({
    port: fake.port,
    storage,
    library: fakeLibrary([], { collections: fake.lists }),
    account: () => state.account,
    now: () => state.now,
  });
  const record = (account = "acc-1") => linksOf(storage.entries.get(LINKS_KEY), account);
  return { fake, storage, state, feature, record };
}

const games = (list: LibraryList | undefined) => list?.appIds;

describe("creating a collection from a shelf", () => {
  it("asks the place once with every game and links the shelf by the answered id", async () => {
    const w = world();
    const ids = Array.from({ length: 500 }, (_, i) => i + 1);
    const outcome = await w.feature.create("s1", "Cozy", { games: ids, scope: "all" });
    expect(outcome).toEqual({ ok: true, left: 0 });
    expect(w.fake.calls).toEqual([["create", "Cozy", ids]]);
    const id = w.fake.lists[0]?.id as string;
    expect(w.record()).toEqual({
      s1: { id, kind: "static", scope: "all", written: ids, at: 1_000 },
    });
    expect(w.feature.links()?.s1?.id).toBe(id);
  });

  it("keeps out of the link the games the place left as they were", async () => {
    const w = world();
    w.fake.refuse([2, 3]);
    const outcome = await w.feature.create("s1", "Cozy", { games: [1, 2, 3, 4], scope: "shown" });
    expect(outcome).toEqual({ ok: true, left: 2 });
    expect(w.record().s1).toMatchObject({ scope: "shown", written: [1, 4] });
  });

  it("says when the link could not be kept, which lasts until the next start", async () => {
    const w = world();
    w.storage.write = async () => {
      throw new Error("full");
    };
    const outcome = await w.feature.create("s1", "Cozy", { games: [1], scope: "all" });
    expect(outcome).toEqual({ ok: true, left: 0, unkept: true });
    expect(w.feature.links()?.s1).toBeDefined();
    expect(w.record()).toEqual({});
  });

  it("reads no link for a shelf whose id is the name of an object's own member", async () => {
    const w = world();
    await w.feature.load();
    for (const id of ["constructor", "toString"]) {
      expect(await w.feature.rename(id, "Other")).toEqual({ ok: false, reason: "not-found" });
      expect(linkOf(w.feature.links(), id)).toBeUndefined();
    }
    expect(w.fake.calls).toEqual([]);
  });

  it("links nothing when the place refuses, and tells when the name is there anyway", async () => {
    const w = world([{ id: "c1", name: "cozy", appIds: [] }]);
    expect(await w.feature.create("s1", "Cozy", { games: [1], scope: "all" })).toEqual({
      ok: false,
      reason: "name-taken",
    });
    w.fake.next({ ok: false, reason: "failed" });
    expect(await w.feature.create("s1", "Other", { games: [1], scope: "all" })).toEqual({
      ok: false,
      reason: "failed",
    });
    w.fake.next({ ok: false, reason: "failed" }, true);
    expect(await w.feature.create("s1", "Late", { games: [1], scope: "all" })).toEqual({
      ok: false,
      reason: "failed",
      named: true,
    });
    expect(w.record()).toEqual({});
    expect(w.storage.calls.filter((c) => c.startsWith("write"))).toEqual([]);
  });

  it("counts a member that throws as a change Steam did not confirm", async () => {
    const w = world();
    w.fake.port.create = () => Promise.reject(new Error("gone"));
    expect(await w.feature.create("s1", "Cozy", { games: [1], scope: "all" })).toEqual({
      ok: false,
      reason: "failed",
    });
    w.fake.port.rename = () => {
      throw new Error("gone");
    };
    await w.storage.write(LINKS_KEY, { "acc-1": { s1: { id: "c1", written: [] } } });
    expect(await w.feature.rename("s1", "New")).toEqual({ ok: false, reason: "failed" });
  });

  it("changes nothing while the account is unknown", async () => {
    const w = world();
    w.state.account = undefined;
    expect(await w.feature.create("s1", "Cozy", { games: [1], scope: "all" })).toEqual({
      ok: false,
      reason: "account-changed",
    });
    await w.feature.unlink("s1");
    expect(w.fake.calls).toEqual([]);
    expect(w.storage.calls.filter((c) => c.startsWith("write"))).toEqual([]);
  });

  it("makes a dynamic collection of the filter and keeps it in the link", async () => {
    const w = world();
    const filter = { features: { all: ["deck-verified"] }, tags: { any: [19, 21] } } as const;
    expect(w.feature.makesDynamic()).toBe(true);
    expect(await w.feature.createDynamic("s1", "Verified", filter)).toEqual({ ok: true, left: 0 });
    expect(w.fake.calls).toEqual([["createDynamic", "Verified", filter]]);
    expect(w.record().s1).toMatchObject({ kind: "dynamic", written: [], filter });
    expect(w.fake.lists[0]).toMatchObject({ name: "Verified", dynamic: true });
  });

  it("changes nothing of a dynamic collection: Steam fills, renames and deletes it", async () => {
    const w = world();
    await w.feature.createDynamic("s1", "Verified", { features: { all: ["deck-verified"] } });
    w.fake.calls.length = 0;
    for (const change of [
      () => w.feature.rename("s1", "Other"),
      () => w.feature.update("s1", { add: [1], remove: [], held: [], scope: "all" }),
      () => w.feature.delete("s1"),
    ])
      expect(await change()).toEqual({ ok: false, reason: "dynamic" });
    expect(w.fake.calls).toEqual([]);
    expect(w.record().s1?.kind).toBe("dynamic");
    await w.feature.unlink("s1");
    expect(w.record()).toEqual({});
    expect(w.fake.lists).toHaveLength(1);
  });

  it("refuses a dynamic collection where the place makes none or checked none", async () => {
    const fake = fakeSteamCollections();
    const feature = steamCollections({
      port: fake.port,
      storage: memoryStorage(),
      account: () => "acc-1",
      now: () => 0,
    });
    expect(feature.makesDynamic()).toBe(false);
    expect(
      await feature.createDynamic("s1", "Verified", { features: { all: ["deck-verified"] } }),
    ).toEqual({ ok: false, reason: "not-offered" });
    expect(fake.calls).toEqual([]);
    const w = world();
    w.fake.offer({ confirmedDynamic: undefined });
    expect(w.feature.makesDynamic()).toBe(false);
    w.fake.offer({ confirmedDynamic: true, createDynamic: false });
    expect(w.feature.makesDynamic()).toBe(false);
  });
});

describe("keeping a linked collection", () => {
  async function linked(appIds: number[] = [1, 2, 3]) {
    const w = world();
    await w.feature.create("s1", "Cozy", { games: appIds, scope: "all" });
    w.fake.calls.length = 0;
    w.state.now = 2_000;
    const id = w.fake.lists[0]?.id as string;
    return { ...w, id };
  }

  it("puts games in, then takes games out, and writes what it holds from here", async () => {
    const w = await linked();
    const asked = { add: [4, 5], remove: [1], held: [1, 2, 3], scope: "all" as const };
    expect(await w.feature.update("s1", asked)).toEqual({ ok: true, left: 0 });
    expect(w.fake.calls).toEqual([
      ["add", w.id, [4, 5]],
      ["remove", w.id, [1]],
    ]);
    expect(games(w.fake.lists[0])).toEqual([2, 3, 4, 5]);
    expect(w.record().s1).toMatchObject({ written: [2, 3, 4, 5], at: 2_000 });
  });

  it("asks only for what changes", async () => {
    const w = await linked();
    await w.feature.update("s1", { add: [], remove: [3], held: [1, 2, 3], scope: "shown" });
    expect(w.fake.calls).toEqual([["remove", w.id, [3]]]);
    expect(w.record().s1).toMatchObject({ scope: "shown", written: [1, 2] });
  });

  it("stops before taking games out when putting games in was refused", async () => {
    const w = await linked();
    w.fake.next({ ok: false, reason: "not-ready" });
    const asked = { add: [4], remove: [1], held: [1, 2, 3], scope: "all" as const };
    expect(await w.feature.update("s1", asked)).toEqual({ ok: false, reason: "not-ready" });
    expect(w.fake.calls).toEqual([["add", w.id, [4]]]);
    expect(w.record().s1).toMatchObject({ written: [1, 2, 3], at: 1_000 });
  });

  it("keeps what went in when taking games out was refused", async () => {
    const w = await linked();
    w.fake.refuse([5]);
    const asked = { add: [4, 5], remove: [1], held: [1, 2, 3], scope: "all" as const };
    await w.feature.update("s1", { ...asked, remove: [] });
    expect(w.record().s1).toMatchObject({ written: [1, 2, 3, 4] });
    w.fake.next({ ok: true, result: "done", id: w.id }, true);
    w.fake.next({ ok: false, reason: "failed" });
    expect(await w.feature.update("s1", { ...asked, add: [6], held: [1, 2, 3, 4] })).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(w.record().s1).toMatchObject({ written: [1, 2, 3, 4, 6] });
  });

  it("forgets the games put in before that Steam no longer holds", async () => {
    const w = await linked();
    await w.feature.update("s1", { add: [9], remove: [], held: [1, 77], scope: "all" });
    expect(w.record().s1?.written).toEqual([1, 9]);
  });

  it("renames by the collection's id and keeps the link as it was", async () => {
    const w = await linked();
    const before = w.record().s1;
    expect(await w.feature.rename("s1", "Cosy")).toEqual({ ok: true, left: 0 });
    expect(w.fake.calls).toEqual([["rename", w.id, "Cosy"]]);
    expect(w.fake.lists[0]?.name).toBe("Cosy");
    expect(w.record().s1).toEqual(before);
  });

  it("unlinks without asking the place anything", async () => {
    const w = await linked();
    await w.feature.unlink("s1");
    expect(w.fake.calls).toEqual([]);
    expect(w.record()).toEqual({});
    expect(w.fake.lists).toHaveLength(1);
    expect(w.feature.links()).toEqual({});
  });

  it("deletes the collection and the link, or neither", async () => {
    const w = await linked();
    w.fake.next({ ok: false, reason: "not-editable" });
    expect(await w.feature.delete("s1")).toEqual({ ok: false, reason: "not-editable" });
    expect(w.record().s1?.id).toBe(w.id);
    expect(await w.feature.delete("s1")).toEqual({ ok: true, left: 0 });
    expect(w.fake.lists).toEqual([]);
    expect(w.record()).toEqual({});
  });

  it("changes no collection for a shelf without a link", async () => {
    const w = await linked();
    const asked = { add: [1], remove: [], held: [], scope: "all" as const };
    for (const change of [
      () => w.feature.update("s2", asked),
      () => w.feature.rename("s2", "x"),
      () => w.feature.delete("s2"),
    ])
      expect(await change()).toEqual({ ok: false, reason: "not-found" });
    expect(w.fake.calls).toEqual([]);
  });

  it("tells its listeners at each answer, refused or not, until they stop listening", async () => {
    const w = await linked();
    let heard = 0;
    const stop = w.feature.subscribe(() => {
      heard += 1;
    });
    await w.feature.rename("s1", "Cosy");
    expect(heard).toBe(1);
    w.fake.next({ ok: false, reason: "failed" });
    await w.feature.delete("s1");
    expect(heard).toBe(2);
    stop();
    await w.feature.rename("s1", "Snug");
    expect(heard).toBe(2);
  });
});

describe("the links on this device", () => {
  const stored = {
    [LINKS_KEY]: {
      "acc-1": { s1: { id: "c1", kind: "static", scope: "all", written: [1, 2], at: 5 } },
      "acc-2": {
        s1: { id: "c9", kind: "dynamic", filter: { tags: { any: [19] } }, at: 6 },
        s2: { id: "c8", kind: "dynamic", filter: { tags: [19] }, at: 6 },
      },
    },
  };

  it("gives each account its own and keeps the other's when one is written", async () => {
    const w = world([{ id: "c1", name: "Cozy", appIds: [1, 2] }], stored);
    expect(w.feature.links()).toBeUndefined();
    let heard = 0;
    w.feature.subscribe(() => {
      heard += 1;
    });
    await w.feature.load();
    expect(heard).toBe(1);
    expect(w.feature.links()?.s1?.id).toBe("c1");
    w.state.account = "acc-2";
    expect(w.feature.links()).toBeUndefined();
    await w.feature.load();
    expect(w.feature.links()?.s1).toEqual({
      id: "c9",
      kind: "dynamic",
      scope: "all",
      written: [],
      at: 6,
      filter: { tags: { any: [19] } },
    });
    expect(w.feature.links()?.s2).toEqual({
      id: "c8",
      kind: "dynamic",
      scope: "all",
      written: [],
      at: 6,
    });
    await w.feature.unlink("s1");
    expect(Object.keys(w.record("acc-2"))).toEqual(["s2"]);
    expect(w.record("acc-1").s1?.id).toBe("c1");
  });

  it("reads nothing from a record that is not one", () => {
    expect(linksOf(undefined, "a")).toEqual({});
    expect(linksOf("text", "a")).toEqual({});
    expect(linksOf({ a: [1] }, "a")).toEqual({});
    const odd = { a: { s1: { id: "" }, s2: 3, s3: { id: "c", written: [1, "x", 2.5] } } };
    expect(linksOf(odd, "a")).toEqual({
      s3: { id: "c", kind: "static", scope: "all", written: [1], at: 0 },
    });
  });

  it("answers what the place offers, and nothing when it cannot tell", () => {
    const w = world();
    expect(w.feature.report()).toMatchObject({ confirmed: true, create: true });
    w.fake.port.report = () => {
      throw new Error("no store");
    };
    expect(w.feature.report()).toBeUndefined();
  });
});
