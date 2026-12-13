import { describe, expect, it } from "vitest";
import type { LibraryApp } from "../../src/ports";
import { seenSuggestions } from "../../src/usage/seen";
import {
  cardKinds,
  composition,
  libraryStatistics,
  removals,
  shelfSources,
  shelfStatistics,
  shelfTypes,
  suggestions,
  suggestionsOf,
  withToday,
} from "../../src/usage/statistics";
import {
  dailyTotals,
  dayKey,
  emptyUsage,
  summarize,
  type UsageDay,
  type UsageRecord,
  type UsageSource,
  usageCounts,
} from "../../src/usage/usage";
import { manualEnvironment, memoryStorage } from "../support/fakes";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-20T12:00:00Z");

function fakeSource(stored?: UsageRecord, kept?: UsageRecord) {
  const listeners = new Set<() => void>();
  const source = {
    counts: [] as [string, string, number][],
    cleared: 0,
    read: async () => stored,
    cached: async () => kept,
    counted(bucket: string, key: string, at: number) {
      source.counts.push([bucket, key, at]);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tell: () => {
      for (const listener of listeners) listener();
    },
    flush() {},
    async clear() {
      source.cleared++;
    },
  };
  return source satisfies UsageSource;
}

describe("the usage", () => {
  it("counts a launch by its kind and the shelf once a minute", async () => {
    const env = manualEnvironment(NOW);
    const usage = usageCounts({ environment: env });
    usage.cardLaunched("store", "s-store");
    usage.cardLaunched("nonsteam", "s-a");
    usage.cardLaunched("game", "s-a");
    await env.advance(30_000);
    usage.cardLaunched("game", "s-a");
    await env.advance(31_000);
    usage.cardLaunched("game", "s-a");
    const summary = usage.summary();
    expect(summary.cardLaunches).toEqual({ store: 1, nonsteam: 1, game: 3 });
    expect(summary.shelfViews).toEqual({ "s-store": 1, "s-a": 2 });
  });

  it("counts each feature by its id", () => {
    const usage = usageCounts({ environment: manualEnvironment(NOW) });
    for (const id of ["search", "sidenav", "sidecar", "refresh", "see_more", "setup_pack"])
      usage.featureUsed(id);
    usage.featureUsed("search");
    expect(usage.summary().featureUse).toEqual({
      search: 2,
      sidenav: 1,
      sidecar: 1,
      refresh: 1,
      see_more: 1,
      setup_pack: 1,
    });
  });

  it("hands each count to the history, keeps 120 days and clears", async () => {
    const days: Record<string, UsageDay> = {};
    for (let back = 0; back < 130; back++)
      days[dayKey(NOW - (back + 1) * DAY)] = {
        shelfViews: {},
        cardLaunches: { game: 1 },
        featureUse: {},
      };
    const source = fakeSource({ v: 1, days });
    const usage = usageCounts({ source, environment: manualEnvironment(NOW) });
    await usage.loaded;
    usage.featureUsed("search");
    expect(source.counts).toEqual([["featureUse", "search", NOW]]);
    expect(Object.keys(usage.record().days)).toHaveLength(120);
    expect(usage.record().days[dayKey(NOW)]).toBeDefined();
    await usage.clear();
    expect(source.cleared).toBe(1);
    expect(usage.summary().totalDays).toBe(0);
  });

  it("shows a count before the history answers, then the days it answers, which hold it", async () => {
    const stored = {
      v: 1 as const,
      days: { [dayKey(NOW)]: { shelfViews: {}, cardLaunches: {}, featureUse: { search: 3 } } },
    };
    const usage = usageCounts({ source: fakeSource(stored), environment: manualEnvironment(NOW) });
    usage.featureUsed("search");
    expect(usage.summary().featureUse).toEqual({ search: 1 });
    await usage.loaded;
    expect(usage.summary().featureUse).toEqual({ search: 3 });
  });

  it("keeps the counts made before when the history has nothing to answer", async () => {
    const usage = usageCounts({ source: fakeSource(), environment: manualEnvironment(NOW) });
    usage.featureUsed("search");
    await usage.loaded;
    expect(usage.summary().featureUse).toEqual({ search: 1 });
  });

  it("shows the kept days until the history answers, and reads again when told", async () => {
    const day = (couch: number): UsageDay => ({
      shelfViews: { couch },
      cardLaunches: {},
      featureUse: {},
    });
    let answer = (_: UsageRecord) => {};
    const source = fakeSource(undefined, { v: 1, days: { [dayKey(NOW - DAY)]: day(1) } });
    source.read = () => new Promise((resolve) => (answer = resolve));
    const usage = usageCounts({ source, environment: manualEnvironment(NOW) });
    await Promise.resolve();
    await Promise.resolve();
    expect(usage.summary().shelfViews).toEqual({ couch: 1 });
    answer({ v: 1, days: { [dayKey(NOW - DAY)]: day(4) } });
    await usage.loaded;
    expect(usage.summary().shelfViews).toEqual({ couch: 4 });
    source.read = async () => emptyUsage();
    source.tell();
    await Promise.resolve();
    await Promise.resolve();
    expect(usage.summary().totalDays).toBe(0);
  });

  it("sums the kept days and gives each of the last days its totals", () => {
    let record = emptyUsage();
    const day = (back: number) => dayKey(NOW - back * DAY);
    record = {
      v: 1,
      days: {
        [day(0)]: { shelfViews: { a: 2 }, cardLaunches: { game: 1 }, featureUse: {} },
        [day(3)]: { shelfViews: {}, cardLaunches: { game: 2 }, featureUse: { search: 1 } },
        [day(20)]: { shelfViews: { b: 1 }, cardLaunches: {}, featureUse: {} },
      },
    };
    const summary = summarize(record);
    expect(summary).toMatchObject({
      totalDays: 3,
      totalShelfViews: 3,
      totalCardLaunches: 3,
      totalFeatureUse: 1,
    });
    const totals = dailyTotals(record, day(0), 14);
    expect(totals).toHaveLength(14);
    expect(totals.at(-1)).toEqual({ date: day(0), launches: 1, views: 2, features: 0 });
    expect(totals.at(-4)).toEqual({ date: day(3), launches: 2, views: 0, features: 1 });
    expect(totals[0]?.launches).toBe(0);
  });

  it("names the day by the local time", () => {
    const late = Date.parse("2026-11-20T23:30:00Z");
    expect(dayKey(late)).toBe("2026-11-20");
    expect(dayKey(late, 60)).toBe("2026-11-21");
    expect(dayKey(late, -180)).toBe("2026-11-20");
  });
});

const app = (appId: number, more: Partial<LibraryApp> = {}): LibraryApp => ({
  appId,
  name: `App ${appId}`,
  ...more,
});

describe("the library statistics", () => {
  it("are the reference's eighteen entries", () => {
    const apps = [
      app(1, {
        installed: true,
        favorite: true,
        playtimeMinutes: 600,
        lastPlayed: NOW - 2 * DAY,
        deckCompatibility: "verified",
      }),
      app(2, {
        installed: true,
        hidden: true,
        playtimeMinutes: 60,
        lastPlayed: NOW - 20 * DAY,
        deckCompatibility: "playable",
      }),
      app(3, { kind: "shortcut", updatePending: true, deckCompatibility: "unsupported" }),
      app(4),
    ];
    const stats = Object.fromEntries(libraryStatistics(apps, NOW).map((e) => [e.id, e.value]));
    expect(stats).toEqual({
      total_games: 4,
      steam_games: 3,
      non_steam_games: 1,
      installed_games: 2,
      favorite_games: 1,
      hidden_games: 1,
      played_games: 2,
      never_played_games: 2,
      updates_pending: 1,
      recently_played_7d: 1,
      recently_played_30d: 2,
      total_playtime: 11.0,
      avg_playtime: 5.5,
      most_played: 10.0,
      deck_verified: 1,
      deck_playable: 1,
      deck_unsupported: 1,
      deck_unknown: 1,
    });
  });
});

const DOC = {
  shelves: [
    {
      id: "a",
      enabled: true,
      limit: 10,
      highlightFirst: true,
      highlightedAppIds: [3],
      hiddenAppIds: [9],
      syntheticCards: [{ text: "hi" }, {}, { link: { type: "url", value: "x" } }],
      source: { type: "filter" },
    },
    {
      id: "b",
      enabled: true,
      hidden: true,
      source: {
        type: "composite",
        sources: [{ type: "store" }, { type: "tab", tab: "all" }],
      },
    },
  ],
  smartShelves: [{ id: "c", mode: "quick_play", enabled: true }],
};

describe("the shelf statistics", () => {
  it("count the shelves, the cards and the history", () => {
    const history = withToday([{ date: "2026-11-19", shelves: 1, games: 10 }], {
      date: "2026-11-20",
      shelves: 3,
      games: 30,
    });
    const stats = Object.fromEntries(shelfStatistics(DOC, history).map((e) => [e.id, e.value]));
    expect(stats).toMatchObject({
      shelves_total: 3,
      shelves_regular: 2,
      shelves_smart: 1,
      shelves_hidden: 1,
      shelves_featured: 1,
      shelf_slots_total: 30,
      shelf_slots_avg: 15,
      decorative_cards: 3,
      gap_cards: 1,
      linked_cards: 1,
      shelf_type_filter: 1,
      shelf_type_composite: 1,
      shelf_type_smart: 1,
      history_days: 2,
      history_avg_shelves: 2,
      history_avg_games: 20,
    });
  });

  it("keep one history entry a day, the newest 90", () => {
    const many = Array.from({ length: 95 }, (_, i) => ({
      date: `d${String(i).padStart(3, "0")}`,
      shelves: 1,
      games: 1,
    }));
    expect(withToday(many, { date: "today", shelves: 2, games: 2 })).toHaveLength(90);
    expect(
      withToday([{ date: "x", shelves: 1, games: 1 }], { date: "x", shelves: 5, games: 5 }),
    ).toEqual([{ date: "x", shelves: 5, games: 5 }]);
  });
});

describe("the derivations", () => {
  it("count the shelf types, the sources with a composite's children, the card kinds and the composition", () => {
    expect(shelfTypes(DOC)).toEqual({ normal: 2, smart: 1 });
    expect(shelfSources(DOC)).toEqual({ filter: 1, composite: 1, store: 1, tab: 1, smart: 1 });
    const results: Record<string, number[]> = { a: [1, 2, 3, 4], b: [5, 6, 7] };
    const kinds = cardKinds(
      DOC,
      (id) => results[id],
      (id) => id === 4,
    );
    expect(kinds).toEqual({ game: 3, nonsteam: 1, store: 3, wishlist: 0 });
    expect(composition(DOC, (id) => results[id]?.length)).toEqual([
      { key: "normal", value: 5 },
      { key: "featured", value: 2 },
      { key: "decorative", value: 3 },
      { key: "hidden", value: 1 },
    ]);
  });

  const lib = (values: Record<string, number>) =>
    Object.entries(values).map(([id, value]) => ({ id, label: id, value }));

  it("suggest the reference's candidates, the covered ones out, in a window that turns daily", () => {
    const library = lib({
      never_played_games: 40,
      deck_verified: 12,
      deck_playable: 3,
      updates_pending: 2,
      non_steam_games: 6,
      favorite_games: 5,
      recently_played_7d: 4,
      played_games: 9,
    });
    const first = suggestions(library, lib({ shelves_total: 0 }), { seed: 0 });
    expect(first.map((s) => s.id)).toEqual([
      "first_shelf",
      "backlog",
      "deck_verified",
      "updates",
      "non_steam",
    ]);
    expect(first[1]).toMatchObject({
      messageKey: "stat_suggestion_backlog",
      params: { count: 40 },
      templateId: "never_played",
    });
    const covered = suggestions(library, lib({ shelves_total: 2 }), {
      seed: 1,
      exclude: ["deck_verified"],
    });
    expect(covered.map((s) => s.id)).toEqual([
      "updates",
      "non_steam",
      "favorites",
      "recent",
      "most_played",
    ]);
    const smart = suggestions(library, lib({ shelves_total: 2 }), { smartEnabled: true, max: 20 });
    expect(smart.map((s) => s.smartMode).filter(Boolean)).toEqual(["best_unplayed", "deck_picks"]);
  });

  it("leave out the templates the document covers", () => {
    const groups = [
      { id: "deck-shelves.library", entries: lib({ favorite_games: 5, recently_played_7d: 4 }) },
      { id: "deck-shelves.shelf-stats", entries: lib({ shelves_total: 1 }) },
    ];
    const doc = { shelves: [{ id: "f", source: { type: "tab", tab: "favorites" } }] };
    expect(suggestionsOf(groups, doc, { now: NOW, offsetMinutes: 0 }).map((s) => s.id)).toEqual([
      "recent",
    ]);
  });

  it("suggest removing the shelves never used, once five days are counted", () => {
    const shelves = [{ id: "a", title: "A" }, { id: "b", title: "B" }, { id: "c" }];
    expect(removals(shelves, { a: 3 }, 4)).toEqual([]);
    expect(removals(shelves, {}, 6)).toEqual([]);
    expect(removals(shelves, { a: 3 }, 6).map((s) => [s.removeShelfId, s.params.name])).toEqual([
      ["b", "B"],
      ["c", "c"],
    ]);
  });
});

describe("the seen suggestions", () => {
  it("keep the newest 100 and write only what is new", async () => {
    const storage = memoryStorage({ "suggestions-seen-v1": ["a"] });
    const seen = seenSuggestions(storage);
    await seen.loaded;
    expect(seen.isNew("a")).toBe(false);
    expect(seen.isNew("b")).toBe(true);
    seen.mark(["a"]);
    expect(storage.calls.filter((c) => c.startsWith("write"))).toEqual([]);
    seen.mark(Array.from({ length: 120 }, (_, i) => `n${i}`));
    await seen.loaded;
    expect((storage.entries.get("suggestions-seen-v1") as string[]).length).toBe(100);
  });

  it("are read after the earlier line's copy, and a mark made before joins them", async () => {
    const storage = memoryStorage();
    let copied = () => {};
    const seen = seenSuggestions(storage, new Promise<void>((resolve) => (copied = resolve)));
    seen.mark(["new"]);
    await Promise.resolve();
    expect(storage.calls).toEqual([]);
    storage.entries.set("suggestions-seen-v1", ["old"]);
    copied();
    await seen.loaded;
    expect(seen.isNew("old")).toBe(false);
    expect(storage.entries.get("suggestions-seen-v1")).toEqual(["old", "new"]);
  });
});
