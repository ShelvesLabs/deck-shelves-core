import { describe, expect, it } from "vitest";
import {
  cardButtons,
  formatPlaytime,
  highlighted,
  highlightPatch,
  isNewToLibrary,
  measuresOf,
  rowLook,
  showsMore,
  showsRefresh,
} from "../../src/presentation/shelf/look";
import { cardWindow, centeredScroll, inWindow, sameWindow } from "../../src/shelves/card-window";

const filter = { type: "filter", filter: { condition: { filter: "installed" } } };

describe("a row's look", () => {
  it("hides a part when the global field or the shelf's is on, and an online shelf's status always", () => {
    const hidden = (global: boolean, own: boolean) =>
      rowLook({ hideGameNames: own, source: filter }, { globalHideGameNames: global })
        .hideGameNames;
    expect([
      hidden(false, false),
      hidden(true, false),
      hidden(false, true),
      hidden(true, true),
    ]).toEqual([false, true, true, true]);
    const online = rowLook({ source: { type: "wishlist" } }, {});
    expect([online.hideStatusLine, online.hideInstallIndicator, online.hideNewBadge]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("takes a valid global position, then the shelf's, then the default, and clamps sizes", () => {
    expect(
      rowLook({ gameNamePosition: "right" }, { globalGameNamePosition: "center" }).gameNamePosition,
    ).toBe("center");
    expect(
      rowLook({ gameNamePosition: "right" }, { globalGameNamePosition: "middle" }).gameNamePosition,
    ).toBe("right");
    expect(rowLook({}, {}).iconVerticalAlign).toBe("top");
    expect(rowLook({ descriptionScale: 400 }, {}).descriptionScale).toBe(2);
    expect(
      rowLook({ descriptionScale: 150 }, { globalDescriptionScale: 20 }).descriptionScale,
    ).toBe(1);
  });

  it("turns the icon and the description off in light mode", () => {
    const on = { enableIcon: true, enableDescription: true };
    expect(rowLook(on, {}).enableIcon).toBe(true);
    const light = rowLook(on, { lightModeEnabled: true });
    expect([light.enableIcon, light.enableDescription]).toEqual([false, false]);
  });

  it("features the listed apps, and with random highlight the same quarter of the games", () => {
    const pool = Array.from({ length: 20 }, (_, i) => 101 + i);
    expect([...highlighted({ id: "a", highlightedAppIds: [105] }, pool, false)]).toEqual([105]);
    const first = highlighted({ id: "a" }, pool, true);
    expect(first.size).toBe(5);
    expect([...highlighted({ id: "a" }, pool, true)]).toEqual([...first]);
    expect(highlighted({ id: "b" }, pool, true)).not.toEqual(first);
    expect(highlighted({ id: "a" }, [101, 102], true).size).toBe(1);
  });
});

describe("the end cards", () => {
  it("ends with Refresh on refreshable recipes, online shelves and random sorts, unless hidden", () => {
    const smart = (mode: string) => ({ source: { type: "smart", mode } });
    expect(
      ["random_pick", "time_of_day", "spare_time", "recently_played", "on_deck"].map((m) =>
        showsRefresh(smart(m), {}),
      ),
    ).toEqual([true, true, true, true, false]);
    expect(showsRefresh({ source: { type: "store" } }, {})).toBe(true);
    expect(showsRefresh({ source: filter, sort: "random" }, {})).toBe(true);
    expect(showsRefresh({ source: { ...filter, filter: { sort: ["random"] } } }, {})).toBe(true);
    expect(showsRefresh({ source: filter, sort: "alphabetical" }, {})).toBe(false);
    expect(showsRefresh({ source: filter, sort: "random", hideRefreshCard: true }, {})).toBe(false);
    expect(showsRefresh({ source: filter, sort: "random" }, { globalHideRefreshCard: true })).toBe(
      false,
    );
  });

  it.each([false, true])(
    "ends a smart shelf with its recipe's cards, never with View more (unlimited: %s)",
    (unlimited) => {
      const smart = (mode: string) => ({ mode, limit: 20, unlimited });
      expect(showsRefresh(smart("random_pick"), {})).toBe(true);
      expect(showsRefresh({ ...smart("random_pick"), hideRefreshCard: true }, {})).toBe(false);
      expect(showsRefresh(smart("on_deck"), {})).toBe(false);
      expect(showsMore(smart("on_deck"), {}, undefined)).toBe(false);
      expect(showsMore(smart("random_pick"), {}, 300)).toBe(false);
    },
  );

  it("keeps View more on an unlimited shelf once every match shows, unless hidden", () => {
    const shelf = { source: filter, limit: 20, unlimited: true };
    expect(showsMore(shelf, {}, 3)).toBe(true);
    expect(showsMore({ ...shelf, hideSeeMore: true }, {}, 3)).toBe(false);
  });

  it("ends with View more on a shelf that is not smart, unless every match shows or it is hidden", () => {
    expect(showsMore({ source: filter, limit: 20 }, {}, 30)).toBe(true);
    expect(showsMore({ source: filter, limit: 20 }, {}, 20)).toBe(false);
    expect(showsMore({ source: filter, limit: 20 }, {}, undefined)).toBe(true);
    expect(showsMore({ source: { type: "store" }, limit: 20 }, {}, 3)).toBe(true);
    expect(showsMore({ source: { type: "smart", mode: "on_deck" }, limit: 20 }, {}, 30)).toBe(
      false,
    );
    const several = (...sources: object[]) =>
      showsMore({ source: { type: "composite", sources }, limit: 20 }, {}, 3);
    expect(several({ type: "store" }, { type: "store" })).toBe(true);
    expect(several({ type: "store" }, { type: "wishlist" })).toBe(false);
    expect(several({ type: "store" }, filter)).toBe(false);
    expect(showsMore({ source: filter, limit: 20, hideSeeMore: true }, {}, 30)).toBe(false);
    expect(showsMore({ source: filter, limit: 20 }, { globalHideSeeMore: true }, 30)).toBe(false);
  });
});

describe("the cards' measures", () => {
  it("keeps 134 by 201 and 430 unless the native size is matched with measures given", () => {
    const given = { width: 150, height: 225, gap: 3, featuredWidth: 470 };
    expect(measuresOf(undefined, true)).toMatchObject({
      width: 134,
      height: 201,
      gap: 12,
      featuredWidth: 430,
    });
    expect(measuresOf(given, false).width).toBe(134);
    expect(measuresOf(given, true)).toMatchObject({
      width: 150,
      height: 225,
      gap: 8,
      featuredWidth: 470,
      artHeight: 225,
    });
    expect(measuresOf({ ...given, gap: 400 }, true).gap).toBe(75);
  });
});

describe("a card's facts", () => {
  it("formats the playtime as 3.4.2 does, and tells a game added in the last 14 days", () => {
    expect([formatPlaytime(undefined), formatPlaytime(45), formatPlaytime(210)]).toEqual([
      undefined,
      "45min",
      "3,5 h",
    ]);
    const now = Date.parse("2026-11-28T12:00:00Z");
    const day = 86_400_000;
    expect(isNewToLibrary({ appId: 1, name: "a", added: now - 13 * day }, now)).toBe(true);
    expect(isNewToLibrary({ appId: 1, name: "a", added: now - 15 * day }, now)).toBe(false);
    expect(isNewToLibrary({ appId: 1, name: "a" }, now)).toBe(false);
    expect(isNewToLibrary({ appId: 1, name: "a", purchased: now - 2 * day }, now)).toBe(true);
    expect(
      isNewToLibrary({ appId: 1, name: "a", purchased: now - 90 * day, added: now - day }, now),
    ).toBe(false);
    expect(isNewToLibrary({ appId: 1, name: "a", recentActivity: now - 3 * day }, now)).toBe(true);
  });

  it("binds X, Y and View by default, follows a single-button binding and leaves combos and the off ones out", () => {
    expect(cardButtons({})).toEqual({ hide: "SECONDARY", highlight: "OPTIONS", quick: "SELECT" });
    expect(cardButtons({ cardActionShortcutsEnabled: false })).toEqual({});
    expect(cardButtons({ buttonBindingsDisabled: ["cardHighlightToggle"] })).toEqual({
      hide: "SECONDARY",
      quick: "SELECT",
    });
    expect(
      cardButtons({
        buttonBindings: {
          cardHideRemove: "R1",
          cardQuickLaunch: "L1+R1",
          cardHighlightToggle: null,
        },
      }),
    ).toEqual({
      hide: "BUMPER_RIGHT",
    });
  });

  it("toggles a highlight in the list, and turns highlight all off for a card it featured", () => {
    expect(highlightPatch({}, 5)).toEqual({ highlightedAppIds: [5] });
    expect(highlightPatch({ highlightedAppIds: [5, 6] }, 5)).toEqual({ highlightedAppIds: [6] });
    expect(highlightPatch({ highlightAll: true }, 5)).toEqual({ highlightAll: false });
  });
});

describe("the card window", () => {
  it("mounts the cards in view and six on each side, nine with featured cards", () => {
    const base = { viewportWidth: 1280, slotWidth: 146, count: 50, overscan: 6 };
    expect(cardWindow({ ...base, scrollLeft: 0 })).toEqual({ start: 0, end: 16 });
    expect(cardWindow({ ...base, scrollLeft: 146 * 40 })).toEqual({ start: 34, end: 50 });
    const wide = cardWindow({
      ...base,
      overscan: 9,
      scrollLeft: 0,
      wideSlotWidth: 442,
      isWide: (i) => i === 0,
    });
    expect(wide).toEqual({ start: 0, end: 17 });
    expect(cardWindow({ ...base, count: 0, scrollLeft: 0 })).toEqual({ start: 0, end: 0 });
  });

  const fifty = { viewportWidth: 1280, slotWidth: 146, count: 50, overscan: 6, scrollLeft: 0 };
  const far = cardWindow({ ...fifty, anchors: [40] });

  it("keeps a far anchor with the card on each side, the cards between as slots", () => {
    expect(far).toEqual({ start: 0, end: 16, anchored: [{ start: 39, end: 42 }] });
    expect([0, 15, 16, 38, 39, 40, 41, 42].map((i) => inWindow(far, i))).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
      true,
      false,
    ]);
    const atEnd = cardWindow({ ...fifty, scrollLeft: 146 * 40, anchors: [2] });
    expect(atEnd).toEqual({ start: 34, end: 50, anchored: [{ start: 1, end: 4 }] });
  });

  it("leaves the window as it is for an anchor in it or out of the row", () => {
    for (const anchor of [0, 10, 15, -1, 50])
      expect(cardWindow({ ...fifty, anchors: [anchor] })).toEqual({ start: 0, end: 16 });
  });

  it("stops an anchor's cards at the row's ends and at the cards near the view", () => {
    expect(cardWindow({ ...fifty, anchors: [49] }).anchored).toEqual([{ start: 48, end: 50 }]);
    expect(cardWindow({ ...fifty, anchors: [16] }).anchored).toEqual([{ start: 16, end: 18 }]);
    const atEnd = { ...fifty, scrollLeft: 146 * 40 };
    expect(cardWindow({ ...atEnd, anchors: [0] }).anchored).toEqual([{ start: 0, end: 2 }]);
    expect(cardWindow({ ...atEnd, anchors: [33] }).anchored).toEqual([{ start: 32, end: 34 }]);
  });

  it("keeps each of several anchors, one span for those that touch", () => {
    const spans = (...anchors: number[]) =>
      cardWindow({ ...fifty, count: 90, scrollLeft: 146 * 40, anchors }).anchored;
    expect(cardWindow({ ...fifty, count: 90, scrollLeft: 146 * 40 })).toEqual({
      start: 34,
      end: 56,
    });
    expect(spans(80, 5, 20)).toEqual([
      { start: 4, end: 7 },
      { start: 19, end: 22 },
      { start: 79, end: 82 },
    ]);
    expect(spans(5, 7, 8, 40)).toEqual([{ start: 4, end: 10 }]);
    expect(spans(89, 88)).toEqual([{ start: 87, end: 90 }]);
    expect(spans(5, 5)).toEqual([{ start: 4, end: 7 }]);
  });

  it("tells two windows apart by the anchor's cards too", () => {
    expect(sameWindow(far, cardWindow({ ...fifty, anchors: [40] }))).toBe(true);
    expect(sameWindow(far, cardWindow({ ...fifty, anchors: [41] }))).toBe(false);
    expect(sameWindow(far, cardWindow({ ...fifty, anchors: [40, 30] }))).toBe(false);
    expect(sameWindow(far, cardWindow(fifty))).toBe(false);
    expect(sameWindow(cardWindow(fifty), far)).toBe(false);
    expect(sameWindow(undefined, far)).toBe(false);
  });

  it("centers a card by the widths of the cards before it and its own", () => {
    const plain = { viewportWidth: 1280, slotWidth: 146, gap: 12 };
    expect(centeredScroll(plain, 39)).toBe(39 * 146 - (1280 - 134) / 2);
    expect(centeredScroll(plain, 2)).toBe(0);
    const mixed = { ...plain, wideSlotWidth: 442, isWide: (i: number) => i % 5 === 0 };
    expect(centeredScroll(mixed, 12)).toBe(3 * 442 + 9 * 146 - (1280 - 134) / 2);
    expect(centeredScroll(mixed, 10)).toBe(2 * 442 + 8 * 146 - (1280 - 430) / 2);
    expect(centeredScroll({ ...plain, isWide: () => true }, 39)).toBe(centeredScroll(plain, 39));
  });

  it("keeps the reference load of 30 shelves and 17 smart shelves at 50 cards to a bounded count", () => {
    const rows = 47;
    const mounted = Array.from({ length: rows }, () =>
      cardWindow({ viewportWidth: 1280, slotWidth: 146, count: 50, overscan: 6, scrollLeft: 0 }),
    ).reduce((n, w) => n + (w.end - w.start), 0);
    expect(mounted).toBe(rows * 16);
    expect(mounted).toBeLessThan(rows * 50);
  });
});
