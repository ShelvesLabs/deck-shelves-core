// A plugin reads what a shelf shows now, a page at a time, without making it resolve, and follows
// it, which keeps it resolved.
import type { DeckShelvesPublicAPI, PublicShelfResult } from "@deck-shelves/api";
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

  it("answers what a shelf on show holds, the shelf's when a smart one shares the id", async () => {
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

  it("answers none for a shelf nothing shows or an unknown id, and resolves nothing", async () => {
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

  it("answers and follows with Deck Shelves' Home turned off", async () => {
    const t = shownWorld({ ...DOC, enabled: false });
    const heard: PublicShelfResult[] = [];
    const { api } = t.mount("one", (mounted) => {
      mounted.subscribeShelfResult("first", (result) => heard.push(result));
    });
    await t.settle();
    expect(api.getSettingsSnapshot().enabled).toBe(false);
    expect(heard.at(-1)).toMatchObject({ state: "ready", stale: false, ids: [1, 2] });
    expect(api.getShelfResult("first")?.ids).toEqual([1, 2]);
    t.collect([3]);
    await t.settle();
    expect(heard.at(-1)?.ids).toEqual([3]);
  });

  it("answers none at a change of account, then the new account's result", async () => {
    const t = await reading();
    t.switchAccount("b");
    expect(t.read("first")).toBeNull();
    t.collect([3]);
    await t.settle();
    expect(t.read("first")?.ids).toEqual([3]);
  });

  it("answers the smart shelf's once the shelf leaves, and none once both are gone", async () => {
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

describe("a result subscription", () => {
  const DOC = { shelves: [shelf("weekend", collection()), shelf("other", collection())] };

  // What a subscription heard, each result as its stale flag and its games.
  function listen(api: DeckShelvesPublicAPI, shelfId: string) {
    const heard: PublicShelfResult[] = [];
    const stop = api.subscribeShelfResult(shelfId, (result) => heard.push(result));
    const brief = () => heard.map((r) => `${r.stale ? "stale" : "fresh"} ${r.ids.join(",")}`);
    return { heard, stop, brief };
  }

  it("resolves the shelf once per change, whatever the subscriptions and rows on it", async () => {
    const t = shownWorld(DOC);
    const first = listen(t.mount("one").api, "weekend");
    await t.settle();
    const second = listen(t.mount("two").api, "weekend");
    expect(second.brief()).toEqual(["fresh 1,2"]);
    t.show("weekend");
    t.collect([1, 2, 3]);
    await t.settle();
    expect(t.calls).toEqual(["weekend", "weekend"]);
    expect(first.brief()).toEqual(["fresh 1,2", "stale 1,2", "fresh 1,2,3"]);
    expect(second.brief()).toEqual(first.brief());
  });

  it("hands nothing for a change that moves neither the games nor the stale flag", async () => {
    const t = shownWorld(DOC);
    const mine = listen(t.mount("one").api, "weekend");
    await t.settle();
    t.change({ shelves: [DOC.shelves[0], shelf("other", collection(), { name: "Renamed" })] });
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2"]);
    expect(t.calls).toEqual(["weekend"]);
  });

  it("lets the shelf go only when the last subscription ends", async () => {
    const t = shownWorld(DOC);
    const first = listen(t.mount("one").api, "weekend");
    const second = listen(t.mount("two").api, "weekend");
    await t.settle();
    first.stop();
    expect(t.core.live.held("weekend")).toBeDefined();
    second.stop();
    expect(t.core.live.held("weekend")).toBeUndefined();
    t.collect([3]);
    await t.settle();
    expect(first.brief()).toEqual(["fresh 1,2"]);
    expect(t.calls).toEqual(["weekend"]);
  });

  it("always hands the first page", async () => {
    const all = Array.from({ length: 150 }, (_, i) => i + 1);
    const t = shownWorld(
      { shelves: [shelf("wide", collection(), { limit: 150 })] },
      { apps: games(150), collections: [listed("c1", all)] },
    );
    const mine = listen(t.mount("one").api, "wide");
    await t.settle();
    expect(mine.heard[0]).toMatchObject({ ids: all.slice(0, 100), offset: 0, count: 150 });
  });

  it("hands nothing until a shelf takes the id, and nothing more once it leaves", async () => {
    const t = shownWorld({ shelves: [] });
    const later = listen(t.mount("one").api, "later");
    await t.settle();
    expect(t.calls).toEqual([]);
    t.change({ shelves: [shelf("later", collection())] });
    await t.settle();
    expect(later.brief()).toEqual(["fresh 1,2"]);
    t.change({ shelves: [] });
    t.collect([3]);
    await t.settle();
    expect(later.brief()).toEqual(["fresh 1,2"]);
    expect(t.core.live.held("later")).toBeUndefined();
  });

  it("lets go of a canceled plugin's shelf and tells its listener nothing more", async () => {
    const t = shownWorld(DOC);
    const one = t.mount("one");
    const mine = listen(one.api, "weekend");
    await t.settle();
    one.cancel();
    await t.settle();
    expect(t.core.live.held("weekend")).toBeUndefined();
    t.show("weekend");
    t.collect([3]);
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2"]);
  });

  it("hands nothing of the earlier account after a switch, then the new one's result", async () => {
    const t = shownWorld({ shelves: [shelf("slow", external("acme.slow"))] });
    let release: (ids: number[]) => void = () => {};
    const acme = t.mount("acme", (api) => {
      api.registerShelfSource({
        id: "acme.slow",
        resolve: () => new Promise<number[]>((resolve) => (release = resolve)),
      });
    });
    const mine = listen(acme.api, "slow");
    await t.settle();
    release([1, 2]);
    await t.settle();
    acme.api.refreshShelfSource("acme.slow");
    await t.settle();
    const held = release;
    t.switchAccount("b");
    await t.settle();
    held([3]);
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2", "stale 1,2"]);
    release([1, 2]);
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2", "stale 1,2", "fresh 1,2"]);
  });

  it("hands the new account's result though it equals the earlier account's", async () => {
    const t = shownWorld(DOC);
    const mine = listen(t.mount("one").api, "weekend");
    await t.settle();
    t.switchAccount("b");
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2", "fresh 1,2"]);
  });

  it("at a change of profile resolves a changed shelf again and drops a missing one", async () => {
    const t = shownWorld(DOC);
    const api = t.mount("one").api;
    const kept = listen(api, "weekend");
    const gone = listen(api, "other");
    await t.settle();
    t.change({ shelves: [shelf("weekend", collection(), { limit: 1 })] });
    expect(kept.brief()).toEqual(["fresh 1,2", "stale 1,2"]);
    await t.settle();
    expect(kept.brief()).toEqual(["fresh 1,2", "stale 1,2", "fresh 1"]);
    expect(gone.brief()).toEqual(["fresh 1,2"]);
    expect(t.core.live.held("other")).toBeUndefined();
  });

  it("names no account or profile, and leaves no game in the diagnostics", async () => {
    const t = shownWorld(
      { shelves: [shelf("weekend", collection())], activeProfileName: "Couch" },
      { apps: [{ appId: 4101, name: "Amber Coast" }], collections: [listed("c1", [4101])] },
    );
    const mine = listen(t.mount("one").api, "weekend");
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 4101"]);
    expect(JSON.stringify(mine.heard)).not.toMatch(/Couch|"a"/);
    expect(JSON.stringify(t.core.runtime.diagnostics())).not.toMatch(/4101|Amber/);
  });

  it("keeps no shelf resolved and hands nothing while its integration is off", async () => {
    const t = shownWorld({ ...DOC, integrationsEnabled: { one: false } });
    const mine = listen(t.mount("one").api, "weekend");
    await t.settle();
    expect(t.calls).toEqual([]);
    t.change({ integrationsEnabled: {} });
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2"]);
    t.change({ integrationsEnabled: { one: false } });
    t.collect([3]);
    await t.settle();
    expect(mine.brief()).toEqual(["fresh 1,2"]);
    expect(t.core.live.held("weekend")).toBeUndefined();
  });

  it("goes on when a listener throws, and hands nothing to a subscription just ended", async () => {
    const t = shownWorld(DOC);
    const api = t.mount("one").api;
    let ending = () => {};
    api.subscribeShelfResult("weekend", () => {
      ending();
      throw new Error("broken");
    });
    const ended = listen(api, "weekend");
    const mine = listen(t.global, "weekend");
    await t.settle();
    ending = ended.stop;
    t.collect([3]);
    await t.settle();
    expect(ended.brief()).toEqual(["fresh 1,2"]);
    expect(mine.brief()).toEqual(["fresh 1,2", "stale 1,2", "fresh 3"]);
  });

  it("costs one listener of the document while it lasts, where a read costs nothing", async () => {
    const t = shownWorld(DOC);
    const api = t.mount("one").api;
    await t.settle();
    const before = t.costs();
    api.getShelfResult("weekend");
    expect(t.costs()).toEqual(before);
    const stop = api.subscribeShelfResult("weekend", () => {});
    await t.settle();
    expect(t.costs()).toEqual({ ...before, document: before.document + 1 });
    stop();
    expect(t.costs()).toEqual(before);
  });
});
