// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { RecentsStatus } from "../../src/ports";
import { clientRecents, hookOn } from "../../src/presentation/shelf/theme-hooks";
import { byName, drawHome, games } from "../support/rows";
import { fakeStore, SEARCHES } from "../support/store";
import type { Doc } from "../../src/settings/values";

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
const STORE = { searches: { [SEARCHES[0]]: [{ id: 50, name: "Sale A" }] }, apps: {} };
const everyGame = {
  type: "filter",
  filter: { condition: { filter: "hidden", options: { mode: "exclude" } } },
};
let open: { close(): Promise<void> }[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, options);
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

// A recents row the place fills once it says the content applied.
function fillingRecents() {
  const heard = new Set<(status: RecentsStatus) => void>();
  return {
    applied: () => {
      for (const listener of [...heard]) listener({ kind: "applied" });
    },
    port: {
      claim: () => true as const,
      holder: { current: () => "self" as const, subscribe: () => () => {}, release() {} },
      provide: () => () => {},
      statuses(listener: (status: RecentsStatus) => void) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
      requestRender: () => true,
    },
  };
}

const areaState = (h: Awaited<ReturnType<typeof draw>>) =>
  h.container.querySelector(".deck-shelves-root")?.getAttribute("data-ds-client-recents");

describe("the theme hooks", () => {
  it("tell whether the client's recents row is its own, filled by a shelf or hidden", async () => {
    expect(areaState(await draw(home(byName("a"))))).toBe("shown");
    const hidden = await draw({ ...home(byName("a"), byName("b")), hideRecents: true });
    expect(areaState(hidden)).toBe("hidden");
    const recents = fillingRecents();
    const filled = await draw(
      { ...home(byName("a")), hideRecents: true, recentsReplaceSource: true },
      { ports: { recents: recents.port } },
    );
    await act(async () => recents.applied());
    await filled.flush();
    expect(areaState(filled)).toBe("filled");
  });

  it("mark the row standing in the hidden recents row's place, and no other", async () => {
    const h = await draw({ ...home(byName("a"), byName("b")), hideRecents: true });
    expect(h.shelfOf("a").dataset.dsRecents).toBe("true");
    expect(h.shelfOf("b").dataset.dsRecents).toBeUndefined();
    const shown = await draw(home(byName("a")));
    expect(shown.shelfOf("a").dataset.dsRecents).toBeUndefined();
  });

  it("name each card's kind and mark only the installed games", async () => {
    // Without a hold the draw takes the start's seed, the same on every run: the game not
    // installed is one of the two drawn.
    const shelf = byName("a", {
      source: everyGame,
      sort: "random",
      randomHoldHours: 0,
      limit: 2,
      syntheticCards: [{ position: 0, text: "Start" }],
    });
    const apps = games(3, (i) => (i === 1 ? { installed: false } : {}));
    const h = await draw(home(shelf), { apps });
    const kinds = [...h.shelfOf("a").querySelectorAll<HTMLElement>("[data-ds-card]")].map(
      (card) => `${card.dataset.dsCard}${card.dataset.dsInstalled ? " installed" : ""}`,
    );
    expect(kinds.filter((k) => k.startsWith("game")).sort()).toEqual(["game", "game installed"]);
    expect(kinds.filter((k) => !k.startsWith("game"))).toEqual(["decoration", "refresh", "more"]);
  });

  it("mark the hero's label and its logo over the art", async () => {
    const shelf = byName("a", { gameInfoAbove: true, enableLogo: true });
    const h = await draw(home(shelf), { apps: games(4), logos: true });
    const label = h.shelfOf("a").querySelector<HTMLElement>('[data-ds-part="hero-label"]');
    const logo = h.shelfOf("a").querySelector<HTMLElement>('[data-ds-part="hero-logo"]');
    expect(label?.classList.contains("ds-hero-label")).toBe(true);
    expect(logo?.classList.contains("ds-hero-logo")).toBe(true);
  });

  it("mark a store game's card apart from a library game not installed, and a card without art", async () => {
    const apps = games(3, (i) => (i === 1 ? { installed: false } : {}));
    const noArt = { portrait: [], header: [], hero: [], logo: [], icon: [] };
    const h = await draw(home(byName("a", { source: everyGame, sort: "alphabetical" })), {
      apps,
      art: (appId) =>
        Promise.resolve(appId === 103 ? noArt : { ...noArt, portrait: [`art:${appId}`] }),
    });
    const cards = h.cards("a");
    expect(cards.map((card) => card.dataset.dsInstalled)).toEqual(["true", undefined, "true"]);
    expect(cards.every((card) => card.dataset.dsOutside === undefined)).toBe(true);
    expect(cards.map((card) => card.dataset.dsNoArt)).toEqual([undefined, undefined, "true"]);
    const text = cards[2]?.querySelector<HTMLElement>('[data-ds-part="card-text"]');
    expect(text?.textContent).toBe("Game 03");
    const parts = (part: string) =>
      h.shelfOf("a").querySelectorAll(`[data-ds-part="${part}"]`).length;
    expect([parts("row-cards"), parts("card-art"), parts("card-label")]).toEqual([1, 3, 3]);
    expect(parts("compat")).toBe(0);

    const store = await draw(
      {
        ...home(byName("st", { source: { type: "store" }, limit: 10 })),
        onlineFeaturesEnabled: true,
      },
      { apps: games(1), ports: { network: fakeStore(STORE) } },
    );
    await store.flush(8);
    const outside = store.card("st", 50);
    expect(outside.dataset.dsCard).toBe("game");
    expect(outside.dataset.dsOutside).toBe("true");
    expect(outside.dataset.dsInstalled).toBeUndefined();
    expect(outside.querySelector('[data-ds-part="card-art"]')).not.toBeNull();
  });

  it("name the compatibility mark, the hero's box and each of its images", async () => {
    const h = await draw(home(byName("a", { heroEnabled: true })), {
      apps: games(2, () => ({ deckCompatibility: "verified" })),
      family: "deck",
    });
    const box = h.shelfOf("a").querySelector<HTMLElement>('[data-ds-part="hero"]');
    expect(box?.classList.contains("ds-hero-box")).toBe(true);
    const images = [...(box?.querySelectorAll<HTMLElement>("img") ?? [])];
    expect(images.length).toBeGreaterThan(0);
    expect(images.every((img) => img.dataset.dsPart === "hero-art")).toBe(true);
    expect(h.shelfOf("a").querySelectorAll('[data-ds-part="compat"]').length).toBe(2);
  });

  it("mark the row whose shelf or global option hides another party's mark on shortcuts", async () => {
    const h = await draw(home(byName("a", { hideNonSteamBadge: true }), byName("b")));
    expect(h.shelfOf("a").dataset.dsHideOtherBadge).toBe("true");
    expect(h.shelfOf("b").dataset.dsHideOtherBadge).toBeUndefined();
    const global = await draw({ ...home(byName("c")), globalHideNonSteamBadge: true });
    expect(global.shelfOf("c").dataset.dsHideOtherBadge).toBe("true");
  });

  it("name each row, game card and title by what a place finds them by", async () => {
    const h = await draw(home(byName("a"), byName("b", { shelfTitlePosition: "center" })));
    const rows = [...h.container.querySelectorAll<HTMLElement>(".ds-shelf")];
    expect(rows.map((row) => row.dataset.shelfid)).toEqual(["a", "b"]);
    expect(h.cards("a").every((card) => Number(card.dataset.appid) > 100)).toBe(true);
    const position = (row: string) =>
      h.shelfOf(row).querySelector<HTMLElement>(".ds-shelf-title")?.dataset.dsTitlePosition;
    expect([position("a"), position("b")]).toEqual(["left", "center"]);
    await act(async () => {
      h.shelfOf("b").querySelector<HTMLElement>(".ds-shelf-title")?.click();
    });
    expect(h.shelfOf("b").querySelector(".ds-shelf-title")?.textContent).toBe("+ B");
    expect(position("b")).toBe("center");
  });

  it("give the same values whatever else the row holds", () => {
    expect([hookOn(true), hookOn(false)]).toEqual(["true", undefined]);
    expect([
      clientRecents(true, true),
      clientRecents(false, true),
      clientRecents(false, false),
    ]).toEqual(["hidden", "filled", "shown"]);
  });
});
