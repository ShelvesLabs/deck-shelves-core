// @vitest-environment jsdom
// The rows of online shelves on the Home: the cards of outside games, the discount badge, View
// more, Refresh and the cache groups.
import { act } from "react";
import { describe, expect, it } from "vitest";
import { presentation } from "../../src/presentation/facade";
import { renderToStaticMarkup } from "react-dom/server";
import english from "../../i18n/en-US.json";
import portuguese from "../../i18n/pt-BR.json";
import { badgeModes, cutText, DiscountBadge } from "../../src/presentation/shelf/badge";
import { translator } from "../../src/presentation/texts";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, games } from "../support/rows";
import { fakeStore, SEARCHES } from "../support/store";

const WORLD = {
  searches: {
    [SEARCHES[0]]: [
      { id: 50, name: "Sale A", final: 1500, original: 3000 },
      { id: 52 },
      { id: 101, name: "Game 01", final: 100, original: 200 },
    ],
  },
  apps: {
    50: { final: 1500, initial: 3000, discount: 50, formatted: "R$ 15,00" },
    52: { name: "Named Later", final: 900, initial: 1800, discount: 50, formatted: "R$ 9,00" },
  },
};

const storeShelf = (fields: Doc = {}): Doc => ({
  id: "st",
  title: "On sale",
  enabled: true,
  limit: 10,
  source: { type: "store" },
  ...fields,
});

async function drawStore(fields: Doc = {}, shelf: Doc = {}) {
  const network = fakeStore(WORLD);
  const opened: unknown[] = [];
  const h = await drawHome(
    { enabled: true, onlineFeaturesEnabled: true, shelves: [storeShelf(shelf)], ...fields },
    { apps: games(3), ports: { network } },
  );
  Object.assign(h.library, { openStore: (at: unknown) => opened.push(at) });
  await h.flush(8);
  return { ...h, network, opened };
}

describe("an online row", () => {
  it("draws the outside games with their names, '#' and the id until one comes", async () => {
    const h = await drawStore();
    const ids = h.cards("st").map((c) => Number(c.dataset.appid));
    expect(ids).toEqual([50, 52, 101]);
    expect(h.card("st", 50).getAttribute("aria-label")).toBe("Sale A");
    expect(h.network.sent.some((a) => a.includes("appids=52&filters=basic"))).toBe(true);
    expect(h.card("st", 52).getAttribute("aria-label")).toBe("Named Later");
    expect(h.card("st", 50).querySelector(".ds-compat")).toBeNull();
    await h.close();
  });

  it("opens an outside game's store page with A, and the specials from View more", async () => {
    const h = await drawStore();
    await h.press(h.card("st", 50), "OK");
    const more = h.shelfOf("st").querySelector<HTMLElement>('[data-ds-card="more"]');
    if (more) await h.press(more, "OK");
    expect(h.opened).toEqual(more ? [50, "specials"] : [50]);
    await h.close();
  });

  const store = { type: "store" };
  const wishlist = { type: "wishlist" };
  const installed = { type: "filter", filter: { condition: { filter: "installed" } } };
  const moreOf = async (...sources: Doc[]) => {
    const shelf = { source: { type: "composite", sources }, limit: 2 };
    const h = await drawStore({}, shelf);
    const more = h.shelfOf("st").querySelector<HTMLElement>('[data-ds-card="more"]');
    if (more) await h.press(more, "OK");
    await h.close();
    return [more?.getAttribute("aria-label"), h.opened];
  };

  it("leads to the store from a shelf of several store sources, as from one", async () => {
    expect(await moreOf(store, store)).toEqual([english.view_more_store, ["specials"]]);
  });

  it("has no View more with both the store and the wishlist among its sources", async () => {
    expect(await moreOf(store, wishlist)).toEqual([undefined, []]);
  });

  it("leads to the library with a library source among them", async () => {
    expect(await moreOf(store, installed)).toEqual([english.view_more, []]);
  });

  it("puts the discount badge on an outside game, in the shelf's mode", async () => {
    const h = await drawStore({}, { discountBadgeMode: "both" });
    // The price request gives the formatted text, also in place of the search's hint.
    const parts = (id: number) => {
      const badge = h.card("st", id).querySelector(".ds-discount-badge");
      expect(badge?.classList.contains("ds-new-badge--split")).toBe(true);
      return Array.from(badge?.children ?? []).map((part) => part.textContent);
    };
    expect(parts(52)).toEqual(["R$ 9,00", cutText(50, "en")]);
    expect(parts(50)).toEqual(["R$ 15,00", cutText(50, "en")]);
    expect(h.card("st", 101).querySelector(".ds-discount-badge")).toBeNull();
    await h.close();
  });

  it("hides the badge when the shelf or the settings say so", async () => {
    const h = await drawStore({ globalHideDiscountBadge: true });
    expect(h.card("st", 50).querySelector(".ds-discount-badge")).toBeNull();
    await h.close();
  });

  it("asks the store again on Refresh, its games shown until it answers", async () => {
    const h = await drawStore();
    const before = h.network.sent.filter((a) => a.includes("/search/")).length;
    const refresh = h.shelfOf("st").querySelector<HTMLElement>('[data-ds-card="refresh"]');
    expect(refresh?.textContent).toContain("Refresh cache");
    h.network.fail("/search/", "offline");
    if (refresh) await h.press(refresh, "OK");
    await h.flush(8);
    expect(h.network.sent.filter((a) => a.includes("/search/")).length).toBe(before * 2);
    expect(h.cards("st").map((c) => Number(c.dataset.appid))).toEqual([50, 52, 101]);
    expect(h.card("st", 50).getAttribute("aria-label")).toBe("Sale A");
    expect(h.card("st", 50).querySelector(".ds-discount-badge")).not.toBeNull();
    await h.close();
  });

  it("gives the online records' cache groups their sizes and clears them", async () => {
    const h = await drawStore();
    const caches = presentation(h.start, h.bindings)?.caches ?? {};
    expect(await caches.store?.size()).toBeGreaterThan(0);
    expect(await caches.wishlist?.size()).toBeGreaterThan(0);
    await caches.wishlist?.clear();
    expect(await caches.wishlist?.size()).toBe(0);
    expect(await caches.screenshots?.size()).toBe(0);
    await h.close();
  });
});

describe("a library game's description", () => {
  it("is the place's, else the store's once the place gave none for 5 s", async () => {
    const network = fakeStore({
      apps: { 101: { short: "From &amp; the store", reviews: { total: 0, positive: 0 } } },
    });
    let ready = false;
    const h = await drawHome(
      {
        enabled: true,
        onlineFeaturesEnabled: true,
        shelves: [byName("a", { enableDescription: true })],
      },
      {
        apps: games(2),
        ports: { network },
        descriptions: async (appId) => (ready ? { short: `Place ${appId}` } : {}),
      },
    );
    const text = (appId: number) =>
      h.card("a", appId).querySelector(".ds-card-description")?.textContent;
    await act(async () => h.env.advance(4_800));
    expect(text(101)).toBeUndefined();
    await act(async () => h.env.advance(400));
    await h.flush(8);
    expect(text(101)).toBe("From & the store");
    ready = true;
    const again = await drawHome(
      { enabled: true, shelves: [byName("b", { enableDescription: true })] },
      { apps: games(2), descriptions: async (appId) => (ready ? { short: `Place ${appId}` } : {}) },
    );
    await again.flush(4);
    expect(again.card("b", 102).querySelector(".ds-card-description")?.textContent).toBe(
      "Place 102",
    );
    await h.close();
    await again.close();
  });
});

describe("the badge's modes", () => {
  it("takes the global mode first, then the shelf's, and the focused mode after them", () => {
    expect(badgeModes({}, {})).toEqual({ normal: "percent", focused: "percent" });
    expect(badgeModes({}, { discountBadgeMode: "price" })).toEqual({
      normal: "price",
      focused: "price",
    });
    expect(
      badgeModes(
        { discountBadgeMode: "both" },
        { discountBadgeMode: "price", discountBadgeFocusMode: "percent" },
      ),
    ).toEqual({ normal: "both", focused: "percent" });
    expect(badgeModes({ discountBadgeFocusMode: "nonsense" }, {}).focused).toBe("percent");
  });

  it("writes a game free on sale in the user's language, never in the store's", () => {
    const t = translator("pt-BR", portuguese);
    const drawn = (mode: "price" | "both", formatted: string, discount = 100) =>
      renderToStaticMarkup(
        <DiscountBadge
          game={{ discount, formatted }}
          modes={{ normal: mode, focused: mode }}
          t={t}
          language="pt-BR"
        />,
      );
    expect(drawn("price", "Free")).toContain(">Grátis<");
    expect(drawn("both", "Free")).not.toContain("Free");
    expect(drawn("price", "R$ 15,00", 50)).toContain(">R$ 15,00<");
  });
});
