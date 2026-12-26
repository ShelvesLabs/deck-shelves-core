// A plugin reads what a shelf shows now, a page at a time, without making it resolve.
import type { PublicShelfResult } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import {
  collection,
  external,
  games,
  listed,
  shelf,
  shownWorld,
  smartShelf,
} from "../support/shown";

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

describe("the result read", () => {
  const DOC = {
    shelves: [
      shelf("first", collection()),
      shelf("hidden", collection(), { hidden: true }),
      shelf("off", collection(), { enabled: false }),
      shelf("theirs", external("two.picks")),
    ],
    smartShelves: [smartShelf("first", "one.short")],
  };

  async function reading(doc = {}) {
    const t = shownWorld({ ...DOC, ...doc });
    const one = t.mount("one", (api) => {
      api.registerSmartShelfSource({ id: "one.short", resolve: () => [3] });
    });
    t.mount("two", (api) => {
      api.registerShelfSource({ id: "two.picks", resolve: () => [4] });
    });
    t.show("first");
    await t.settle();
    return { ...t, read: one.api.getShelfResult, cancel: one.cancel };
  }

  it("answers what a shelf on show holds, the shelf's where a smart shelf shares its id", async () => {
    const t = await reading();
    expect(t.read("first")).toEqual({
      shelfId: "first",
      revision: t.core.live.current("first")?.revision,
      state: "ready",
      stale: false,
      view: "shown",
      ids: [1, 2],
      offset: 0,
      count: 2,
      total: 2,
      limit: 10,
      complete: true,
    });
  });

  it("answers none for a shelf nothing shows or an id the document lacks, and resolves nothing", async () => {
    const t = await reading();
    const read = ["hidden", "off", "theirs", "nobody"].map((id) => t.read(id));
    await t.settle();
    expect(read).toEqual([null, null, null, null]);
    expect(t.calls).toEqual(["first"]);
  });

  it("answers for a shelf whatever its switches and whoever registered its source", async () => {
    const t = await reading();
    const shown = ["hidden", "off", "theirs"];
    for (const id of shown) t.show(id);
    await t.settle();
    expect(shown.map((id) => t.read(id)?.ids)).toEqual([[1, 2], [1, 2], [4]]);
  });

  it("answers through the global's own API too, and none through a canceled plugin's", async () => {
    const t = await reading();
    expect(t.global.getShelfResult("first")?.ids).toEqual([1, 2]);
    t.cancel();
    expect(t.read("first")).toBeNull();
  });

  it("answers none while the user has the plugin's integration off", async () => {
    const t = await reading({ integrationsEnabled: { one: false } });
    expect(t.read("first")).toBeNull();
    t.change({ integrationsEnabled: {} });
    expect(t.read("first")?.ids).toEqual([1, 2]);
  });

  it("answers none at a change of account, then the new account's result", async () => {
    const t = await reading();
    t.switchAccount("b");
    expect(t.read("first")).toBeNull();
    t.collect([3]);
    await t.settle();
    expect(t.read("first")?.ids).toEqual([3]);
  });

  it("answers the smart shelf's once the shelf leaves its id, and none once the profile lacks both", async () => {
    const t = await reading();
    t.change({ shelves: [shelf("other", collection())] });
    await t.settle();
    expect(t.read("first")?.ids).toEqual([3]);
    t.change({ smartShelves: [] });
    await t.settle();
    expect(t.read("first")).toBeNull();
  });

  it("names neither the account nor the profile", async () => {
    const t = await reading({
      activeProfileName: "Couch",
      profiles: [{ id: "p1", name: "Couch" }],
    });
    const text = JSON.stringify(t.read("first"));
    expect(text).not.toMatch(/Couch|p1|"a"/);
  });
});

describe("a result", () => {
  const WIDE = 150;
  const DOC = {
    shelves: [
      shelf("thirty", collection("thirty"), { limit: 20 }),
      shelf("twelve", collection("twelve"), { limit: 20 }),
      shelf("five", external("acme.five"), { limit: 20 }),
      shelf("twenty", external("acme.all"), { limit: 20 }),
      shelf("wide", collection("wide"), { limit: WIDE }),
      shelf("slow", external("acme.slow")),
    ],
    smartShelves: [smartShelf("nobody", "nobody.short")],
  };

  async function held() {
    const t = shownWorld(DOC, {
      apps: games(WIDE),
      collections: [
        listed("thirty", upTo(30)),
        listed("twelve", upTo(12)),
        listed("wide", upTo(WIDE)),
      ],
    });
    let release = () => {};
    const acme = t.mount("acme", (api) => {
      api.registerShelfSource({ id: "acme.five", resolve: () => upTo(5) });
      api.registerShelfSource({ id: "acme.all", resolve: (limit) => upTo(limit) });
      api.registerShelfSource({
        id: "acme.slow",
        resolve: () => new Promise<number[]>((resolve) => (release = () => resolve([2, 1]))),
      });
    });
    for (const { id } of [...DOC.shelves, ...DOC.smartShelves]) t.show(id);
    await t.settle();
    const read = acme.api.getShelfResult;
    const brief = (id: string) => {
      const { count, total, limit, complete } = read(id) as PublicShelfResult;
      return { count, total, limit, complete };
    };
    return { ...t, acme, read, brief, release: () => release() };
  }

  it("holds the row's games in order, with their count, total and limit", async () => {
    const t = await held();
    expect(t.read("thirty")?.ids).toEqual(t.core.live.current("thirty")?.ids);
    expect(t.brief("thirty")).toEqual({ count: 20, total: 30, limit: 20, complete: false });
    expect(t.brief("twelve")).toEqual({ count: 12, total: 12, limit: 20, complete: true });
  });

  it("is complete with no total only when the games are fewer than the limit", async () => {
    const t = await held();
    expect(t.brief("five")).toEqual({ count: 5, total: undefined, limit: 20, complete: true });
    expect(t.brief("twenty")).toEqual({ count: 20, total: undefined, limit: 20, complete: false });
    expect(t.read("five")).not.toHaveProperty("total");
  });

  it("says a shelf on a recipe nobody registered is absent", async () => {
    const t = await held();
    expect(t.read("nobody")).toMatchObject({ state: "absent", ids: [], count: 0 });
  });

  it("is the earlier one, marked stale, while the shelf resolves again", async () => {
    const t = await held();
    expect(t.read("slow")).toBeNull();
    t.release();
    await t.settle();
    const first = t.read("slow");
    t.acme.api.refreshShelfSource("acme.slow");
    await t.settle();
    expect(t.read("slow")).toEqual({ ...first, stale: true });
    t.release();
    await t.settle();
    expect(t.read("slow")).toEqual({ ...first, ids: [2, 1], stale: false });
  });

  it("gives the page asked for, the first with up to 100 games when none is", async () => {
    const t = await held();
    const page = (offset?: number, size?: number) => t.read("wide", { offset, size });
    expect(t.read("wide")).toMatchObject({ ids: upTo(100), offset: 0, count: WIDE });
    expect(page(5, 10)).toMatchObject({ ids: upTo(15).slice(5), offset: 5 });
    expect(page(140)?.ids).toEqual(upTo(WIDE).slice(140));
    expect(page(WIDE + 40)).toMatchObject({ ids: [], offset: WIDE + 40, count: WIDE });
  });

  it("reads an offset or a size out of range as the nearest one in it", async () => {
    const t = await held();
    const page = (offset?: number, size?: number) => t.read("wide", { offset, size });
    expect(page(undefined, 500)?.ids).toHaveLength(100);
    expect(page(-1, 2)).toMatchObject({ ids: [1, 2], offset: 0 });
    expect(page(3, 0)?.ids).toEqual([4]);
    expect(page(2.9, 1.9)).toMatchObject({ ids: [3], offset: 2 });
    expect(page(Number.NaN, Number.NaN)?.ids).toHaveLength(100);
  });

  it("is a copy: changing one changes no later read and nothing a row shows", async () => {
    const t = await held();
    const first = t.read("twelve") as PublicShelfResult;
    (first.ids as number[]).length = 0;
    first.count = 0;
    expect(t.brief("twelve").count).toBe(12);
    expect(t.read("twelve")?.ids).toEqual(upTo(12));
    expect(t.core.live.current("twelve")?.ids).toEqual(upTo(12));
  });
});
