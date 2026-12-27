// @vitest-environment jsdom
// The Home's row of an unlimited shelf: a place for every game, the window's cards mounted, and
// View more kept as its way to the library or the store.
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, focusProps, games } from "../support/rows";
import { fakeStore, SEARCHES } from "../support/store";

const ON = { limit: 20, unlimited: true };
const home = (shelves: Doc[], more: Doc = {}) => ({ enabled: true, shelves, ...more });

type Drawn = Awaited<ReturnType<typeof drawHome>>;
const places = (h: Drawn, id: string) =>
  Array.from(h.shelfOf(id).querySelectorAll<HTMLElement>(".ds-card-box")).map(
    (el) => el.dataset.dsItem as string,
  );
const ends = (h: Drawn, id: string) => places(h, id).filter((key) => key.startsWith(id));

describe("the row of an unlimited shelf", () => {
  it("holds a place for every game and mounts the window's cards", async () => {
    const h = await drawHome(home([byName("a", ON), byName("b", { limit: 20 })]), {
      apps: games(300),
    });
    expect(places(h, "a")).toHaveLength(301);
    expect(h.cards("a").length).toBeLessThan(30);
    expect(places(h, "b")).toHaveLength(21);
    expect(h.cards("a").map((c) => c.dataset.appid)).toEqual(
      h.cards("b").map((c) => c.dataset.appid),
    );
  });

  it("keeps View more once every match shows, unless hidden", async () => {
    const h = await drawHome(
      home([
        byName("a", ON),
        byName("b", { limit: 20 }),
        byName("c", { ...ON, hideSeeMore: true }),
      ]),
      { apps: games(5) },
    );
    expect(ends(h, "a")).toEqual(["a__more"]);
    expect(ends(h, "b")).toEqual([]);
    expect(ends(h, "c")).toEqual([]);
    await h.press(h.shelfOf("a").querySelector(".ds-card--end") as HTMLElement, "OK");
    expect(h.calls).toContain("source A");
  });

  it("leads an online one to its store, and one of both nowhere", async () => {
    const world = { wishlist: [40], searches: { [SEARCHES[0]]: [{ id: 50, name: "Sale" }] } };
    const store = { type: "store" };
    const both = { type: "composite", combine: "union", sources: [store, { type: "wishlist" }] };
    const h = await drawHome(
      home(
        [
          { id: "st", title: "ST", enabled: true, source: store, ...ON },
          { id: "mix", title: "MIX", enabled: true, source: both, ...ON },
        ],
        { onlineFeaturesEnabled: true },
      ),
      { ports: { network: fakeStore(world) } },
    );
    const opened: unknown[] = [];
    Object.assign(h.library, { openStore: (at: unknown) => opened.push(at) });
    await h.flush(8);
    expect(ends(h, "st")).toEqual(["st__refresh", "st__more"]);
    expect(ends(h, "mix")).toEqual(["mix__refresh"]);
    await h.press(h.shelfOf("st").querySelector('[data-ds-card="more"]') as HTMLElement, "OK");
    expect(opened).toEqual(["specials"]);
  });

  it("ends a smart one with its recipe's Refresh alone, which keeps every game", async () => {
    const smart = { id: "m", title: "M", enabled: true, mode: "random_pick", ...ON };
    const h = await drawHome(
      home([byName("a")], { smartShelvesEnabled: true, smartShelves: [smart] }),
      { apps: games(60) },
    );
    expect(places(h, "m")).toHaveLength(61);
    expect(ends(h, "m")).toEqual(["m__refresh"]);
    h.start.features?.refreshShelf("m");
    await h.flush(8);
    expect(places(h, "m")).toHaveLength(61);
  });

  it("marks no game its whole source holds as added by hand", async () => {
    const h = await drawHome(
      home([byName("a", { ...ON, sort: "manual", manualOrder: [390, 101] })]),
      { apps: games(300) },
    );
    await h.flush(4);
    expect(
      h
        .cards("a")
        .slice(0, 2)
        .map((c) => Number(c.dataset.appid)),
    ).toEqual([390, 101]);
    const [first] = h.cards("a");
    expect(focusProps(first as HTMLElement).onSecondaryActionDescription).toBe("Hide");
  });
});
