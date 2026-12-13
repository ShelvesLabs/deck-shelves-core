// The statistics the core gives of the library and of the document, the counts the Statistics tab
// draws, and the suggestions they lead to.
import { coveredTemplates } from "../editor/templates";
import type { LibraryApp } from "../ports";

type Doc = Record<string, unknown>;

export interface StatisticsEntry {
  readonly id: string;
  readonly label: string;
  readonly value: string | number;
  readonly unit?: string;
  readonly category?: string;
}

export const LIBRARY_STATISTICS = "deck-shelves.library";
export const SHELF_STATISTICS = "deck-shelves.shelf-stats";

const DAY_MS = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const list = (value: unknown): Doc[] => (Array.isArray(value) ? (value as Doc[]) : []);

export function libraryStatistics(apps: readonly LibraryApp[], now: number): StatisticsEntry[] {
  let steam = 0;
  let nonSteam = 0;
  let installed = 0;
  let favorites = 0;
  let hidden = 0;
  let updates = 0;
  let played = 0;
  let recent7 = 0;
  let recent30 = 0;
  let minutes = 0;
  let longest = 0;
  const compat = { verified: 0, playable: 0, unsupported: 0, unknown: 0 };
  for (const app of apps) {
    if (app.kind === "shortcut") nonSteam++;
    else steam++;
    if (app.installed) installed++;
    if (app.favorite) favorites++;
    if (app.hidden) hidden++;
    if (app.updatePending) updates++;
    const mins = Math.max(0, app.playtimeMinutes ?? 0);
    minutes += mins;
    if (mins > 0) played++;
    longest = Math.max(longest, mins);
    const last = app.lastPlayed ?? 0;
    if (last > 0 && last <= now) {
      if (now - last <= 7 * DAY_MS) recent7++;
      if (now - last <= 30 * DAY_MS) recent30++;
    }
    const level = app.deckCompatibility as keyof typeof compat | undefined;
    compat[level && level in compat ? level : "unknown"]++;
  }
  const total = apps.length;
  const entry = (id: string, label: string, value: number, category: string, unit?: string) => ({
    id,
    label,
    value,
    category,
    ...(unit ? { unit } : {}),
  });
  return [
    entry("total_games", "Total games", total, "library"),
    entry("steam_games", "Steam games", steam, "library"),
    entry("non_steam_games", "Non-Steam games", nonSteam, "library"),
    entry("installed_games", "Installed", installed, "library"),
    entry("favorite_games", "Favorites", favorites, "library"),
    entry("hidden_games", "Hidden", hidden, "library"),
    entry("played_games", "Played", played, "status"),
    entry("never_played_games", "Never played", total - played, "status"),
    entry("updates_pending", "Updates pending", updates, "status"),
    entry("recently_played_7d", "Played last 7 days", recent7, "time"),
    entry("recently_played_30d", "Played last 30 days", recent30, "time"),
    entry("total_playtime", "Total playtime", round1(minutes / 60), "time", "h"),
    entry(
      "avg_playtime",
      "Avg playtime",
      round1((played ? minutes / played : 0) / 60),
      "time",
      "h",
    ),
    entry("most_played", "Most played", round1(longest / 60), "time", "h"),
    entry("deck_verified", "Deck Verified", compat.verified, "compat"),
    entry("deck_playable", "Deck Playable", compat.playable, "compat"),
    entry("deck_unsupported", "Deck Unsupported", compat.unsupported, "compat"),
    entry("deck_unknown", "Deck Unknown", compat.unknown, "compat"),
  ];
}

const SHELF_TYPE_ORDER = [
  "filter",
  "tab",
  "collection",
  "wishlist",
  "store",
  "composite",
  "external",
  "smart",
  "other",
];

interface ShelfFacts {
  readonly smart: boolean;
  readonly type: string;
  readonly enabled: boolean;
  readonly hidden: boolean;
  readonly limit: number;
  readonly featured: boolean;
  readonly fullPage: boolean;
  readonly cards: readonly Doc[];
}

function factsOf(shelf: Doc, smart: boolean): ShelfFacts {
  const source = shelf.source as Doc | undefined;
  const type = smart ? "smart" : String(source?.type ?? "filter");
  return {
    smart,
    type: smart || SHELF_TYPE_ORDER.includes(type) ? type : "other",
    enabled: shelf.enabled !== false,
    hidden: shelf.hidden === true,
    limit: Number(shelf.limit ?? 20) || 20,
    featured: shelf.highlightFirst === true || shelf.highlightAll === true,
    fullPage: shelf.fullPageShelf === true,
    cards: list(shelf.syntheticCards),
  };
}

const allFacts = (doc: Doc) => [
  ...list(doc.shelves).map((s) => factsOf(s, false)),
  ...list(doc.smartShelves).map((s) => factsOf(s, true)),
];

/** One day of the shelf history: how many shelves, and how many games their slots hold. */
export interface ShelfHistoryDay {
  readonly date: string;
  readonly shelves: number;
  readonly games: number;
}

export const HISTORY_KEY = "stats-history-v1";

/** Today's entry in place of an earlier one of the same day; the newest 90. */
export function withToday(history: readonly ShelfHistoryDay[], today: ShelfHistoryDay) {
  return [...history.filter((h) => h.date !== today.date), today].slice(-90);
}

export function historyDayOf(doc: Doc, date: string): ShelfHistoryDay {
  const facts = allFacts(doc);
  const games = facts
    .filter((f) => f.enabled && !f.hidden)
    .reduce((total, f) => total + f.limit, 0);
  return { date, shelves: facts.length, games };
}

export function shelfStatistics(doc: Doc, history: readonly ShelfHistoryDay[]): StatisticsEntry[] {
  const facts = allFacts(doc);
  const shown = facts.filter((f) => f.enabled && !f.hidden);
  const slots = shown.reduce((total, f) => total + f.limit, 0);
  const count = (keep: (f: ShelfFacts) => boolean) => facts.filter(keep).length;
  const out: StatisticsEntry[] = [
    { id: "shelves_total", label: "Total shelves", value: facts.length, category: "shelves" },
    {
      id: "shelves_regular",
      label: "Regular shelves",
      value: count((f) => !f.smart),
      category: "shelves",
    },
    {
      id: "shelves_smart",
      label: "Smart shelves",
      value: count((f) => f.smart),
      category: "shelves",
    },
    {
      id: "shelves_enabled",
      label: "Enabled",
      value: count((f) => f.enabled),
      category: "shelves",
    },
    { id: "shelves_hidden", label: "Hidden", value: count((f) => f.hidden), category: "shelves" },
    {
      id: "shelves_featured",
      label: "Featured shelves",
      value: count((f) => f.featured),
      category: "shelves",
    },
    {
      id: "shelves_full_page",
      label: "Full-page shelves",
      value: count((f) => f.fullPage),
      category: "shelves",
    },
    { id: "shelf_slots_total", label: "Total card slots", value: slots, category: "shelves" },
    {
      id: "shelf_slots_avg",
      label: "Avg slots / shelf",
      value: shown.length ? Math.round(slots / shown.length) : 0,
      category: "shelves",
    },
  ];
  const cards = facts.flatMap((f) => f.cards);
  const cardCounts: [string, number][] = [
    ["decorative_cards", cards.length],
    ["gap_cards", cards.filter((c) => !c.text && !c.image && !c.link).length],
    ["linked_cards", cards.filter((c) => !!c.link).length],
  ];
  for (const [id, value] of cardCounts)
    if (value) out.push({ id, label: id, value, category: "card_types" });
  for (const type of SHELF_TYPE_ORDER) {
    const value = count((f) => f.type === type);
    if (value)
      out.push({
        id: `shelf_type_${type}`,
        label: `${type} shelves`,
        value,
        category: "shelf_types",
      });
  }
  if (history.length) {
    const average = (key: "shelves" | "games") =>
      Math.round(history.reduce((total, h) => total + (h[key] || 0), 0) / history.length);
    out.push(
      { id: "history_days", label: "Days tracked", value: history.length, category: "over_time" },
      {
        id: "history_avg_shelves",
        label: "Avg shelves",
        value: average("shelves"),
        category: "over_time",
      },
      {
        id: "history_avg_games",
        label: "Avg games",
        value: average("games"),
        category: "over_time",
      },
    );
  }
  return out;
}

const DEPTH = 8;

/** How many shelves and smart shelves there are. */
export const shelfTypes = (doc: Doc): Record<string, number> => ({
  normal: list(doc.shelves).length,
  smart: list(doc.smartShelves).length,
});

/** Every source kind the shelves use, a composite's children included, and the smart shelves. */
export function shelfSources(doc: Doc): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (source: Doc | undefined, depth: number) => {
    if (!source || typeof source.type !== "string" || depth > DEPTH) return;
    out[source.type] = (out[source.type] ?? 0) + 1;
    if (source.type === "composite")
      for (const child of list(source.sources)) add(child, depth + 1);
  };
  for (const shelf of list(doc.shelves)) add(shelf.source as Doc | undefined, 0);
  const smart = list(doc.smartShelves).length;
  if (smart) out.smart = (out.smart ?? 0) + smart;
  return out;
}

function onlineKinds(source: Doc | undefined, depth = 0): string[] {
  if (!source || depth > DEPTH) return [];
  if (source.type === "store" || source.type === "wishlist") return [source.type];
  if (source.type !== "composite") return [];
  return list(source.sources).flatMap((child) => onlineKinds(child, depth + 1));
}

const allShelves = (doc: Doc) => [...list(doc.shelves), ...list(doc.smartShelves)];

/** The kinds of card the shelves' last results hold; a shelf without a result counts for none. */
export function cardKinds(
  doc: Doc,
  resultOf: (shelfId: string) => readonly number[] | undefined,
  isShortcut: (appId: number) => boolean,
): Record<string, number> {
  const out: Record<string, number> = { game: 0, nonsteam: 0, store: 0, wishlist: 0 };
  for (const shelf of allShelves(doc)) {
    const ids = resultOf(String(shelf.id));
    if (!ids?.length) continue;
    const online = [...new Set(onlineKinds(shelf.source as Doc | undefined))];
    if (online.length) {
      ids.forEach((_, i) => {
        const kind = online[i % online.length] as string;
        out[kind] = (out[kind] ?? 0) + 1;
      });
      continue;
    }
    for (const id of ids) {
      const kind = isShortcut(id) ? "nonsteam" : "game";
      out[kind] = (out[kind] ?? 0) + 1;
    }
  }
  return out;
}

/** The normal, highlighted, decorative and hidden cards, the zeros left out. */
export function composition(
  doc: Doc,
  countOf: (shelfId: string) => number | undefined,
): { readonly key: string; readonly value: number }[] {
  let normal = 0;
  let featured = 0;
  let decorative = 0;
  let hidden = 0;
  for (const shelf of allShelves(doc)) {
    decorative += list(shelf.syntheticCards).length;
    hidden += Array.isArray(shelf.hiddenAppIds) ? shelf.hiddenAppIds.length : 0;
    const count = countOf(String(shelf.id));
    const picked = Array.isArray(shelf.highlightedAppIds) ? shelf.highlightedAppIds.length : 0;
    const highlighted = shelf.highlightAll
      ? (count ?? picked)
      : Math.min(picked, count ?? Number.MAX_SAFE_INTEGER) + (shelf.highlightFirst ? 1 : 0);
    featured += highlighted;
    if (count !== undefined) normal += Math.max(0, count - highlighted);
  }
  return [
    { key: "normal", value: normal },
    { key: "featured", value: featured },
    { key: "decorative", value: decorative },
    { key: "hidden", value: hidden },
  ].filter((r) => r.value > 0);
}

export interface Suggestion {
  readonly id: string;
  readonly messageKey: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly templateId?: string;
  readonly smartMode?: string;
  readonly removeShelfId?: string;
}

export interface SuggestionContext {
  /** Turns the window of suggestions once a day. */
  readonly seed?: number;
  readonly smartEnabled?: boolean;
  /** The templates and recipes the document already covers. */
  readonly exclude?: readonly string[];
  readonly max?: number;
}

const countOf = (stats: readonly StatisticsEntry[], id: string): number => {
  const value = stats.find((s) => s.id === id)?.value;
  return typeof value === "number" ? value : 0;
};

function rotated<T>(items: readonly T[], seed: number, n: number): T[] {
  if (items.length <= n) return [...items];
  const start = ((seed % items.length) + items.length) % items.length;
  return Array.from({ length: n }, (_, i) => items[(start + i) % items.length] as T);
}

function candidates(
  lib: readonly StatisticsEntry[],
  shelf: readonly StatisticsEntry[],
  smart: boolean,
) {
  const out: Suggestion[] = [];
  const of = (id: string) => countOf(lib, id);
  const add = (
    when: boolean,
    id: string,
    key: string,
    count: number,
    target: Partial<Suggestion>,
  ) => {
    if (when) out.push({ id, messageKey: key, params: count ? { count } : {}, ...target });
  };
  add(countOf(shelf, "shelves_total") === 0, "first_shelf", "stat_suggestion_first_shelf", 0, {
    templateId: "favorites",
  });
  add(
    of("never_played_games") >= 10,
    "backlog",
    "stat_suggestion_backlog",
    of("never_played_games"),
    {
      templateId: "never_played",
    },
  );
  add(
    of("deck_verified") >= 10,
    "deck_verified",
    "stat_suggestion_deck_verified",
    of("deck_verified"),
    {
      templateId: "deck_verified",
    },
  );
  add(
    of("deck_playable") >= 10,
    "deck_playable",
    "stat_suggestion_deck_playable",
    of("deck_playable"),
    {
      templateId: "deck_playable",
    },
  );
  add(of("updates_pending") > 0, "updates", "stat_suggestion_updates", of("updates_pending"), {
    templateId: "awaiting_update",
  });
  add(of("non_steam_games") >= 5, "non_steam", "stat_suggestion_non_steam", of("non_steam_games"), {
    templateId: "non_steam",
  });
  add(of("favorite_games") >= 3, "favorites", "stat_suggestion_favorites", of("favorite_games"), {
    templateId: "favorites",
  });
  add(of("recently_played_7d") >= 3, "recent", "stat_suggestion_recent", of("recently_played_7d"), {
    templateId: "recent",
  });
  add(of("played_games") >= 5, "most_played", "stat_suggestion_most_played", of("played_games"), {
    templateId: "most_played",
  });
  if (!smart) return out;
  const deck = of("deck_verified") + of("deck_playable");
  add(
    of("never_played_games") >= 10,
    "smart_backlog",
    "stat_suggestion_backlog",
    of("never_played_games"),
    {
      smartMode: "best_unplayed",
    },
  );
  add(deck >= 10, "smart_deck", "stat_suggestion_deck_verified", deck, { smartMode: "deck_picks" });
  add(
    of("recently_played_30d") >= 5,
    "smart_recent",
    "stat_suggestion_recent",
    of("recently_played_30d"),
    {
      smartMode: "recently_played",
    },
  );
  add(of("played_games") >= 10, "smart_quick", "stat_suggestion_most_played", of("played_games"), {
    smartMode: "quick_play",
  });
  return out;
}

export function suggestions(
  lib: readonly StatisticsEntry[],
  shelf: readonly StatisticsEntry[],
  context: SuggestionContext = {},
): Suggestion[] {
  const { seed = 0, smartEnabled = false, exclude = [], max = 5 } = context;
  const pool = candidates(lib, shelf, smartEnabled).filter(
    (c) => !exclude.includes(c.templateId ?? c.smartMode ?? c.id),
  );
  const first = pool.filter((c) => c.id === "first_shelf");
  const rest = pool.filter((c) => c.id !== "first_shelf");
  return [...first, ...rotated(rest, seed, Math.max(0, max - first.length))];
}

/** The shelves never used, once five days are counted and some shelf was used. */
export function removals(
  shelves: readonly { readonly id: string; readonly title?: string }[],
  shelfViews: Readonly<Record<string, number>>,
  trackedDays: number,
  max = 4,
): Suggestion[] {
  if (trackedDays < 5 || !Object.values(shelfViews).some((n) => n > 0)) return [];
  return shelves
    .filter((s) => (shelfViews[s.id] ?? 0) === 0)
    .slice(0, max)
    .map((s) => ({
      id: `remove_${s.id}`,
      messageKey: "stat_suggestion_remove_unused",
      params: { name: s.title || s.id },
      removeShelfId: s.id,
    }));
}

/** The local time now, which turns the suggestion window at the local day's start. */
export interface LocalNow {
  readonly now: number;
  readonly offsetMinutes: number;
}

/** The local day's number, which the suggestion window turns on. */
export const suggestionSeed = (at: LocalNow) =>
  Math.floor((at.now + at.offsetMinutes * 60_000) / DAY_MS);

/** The suggestions over the two providers' entries, without the templates the document covers. */
export function suggestionsOf(
  groups: readonly { readonly id: string; readonly entries: readonly StatisticsEntry[] }[],
  doc: Doc,
  now: LocalNow,
  context: SuggestionContext = {},
): Suggestion[] {
  const entries = (id: string) => groups.find((g) => g.id === id)?.entries ?? [];
  const recipes = list(doc.smartShelves).map((s) => String(s.mode));
  return suggestions(entries(LIBRARY_STATISTICS), entries(SHELF_STATISTICS), {
    seed: suggestionSeed(now),
    smartEnabled: doc.smartShelvesEnabled === true,
    exclude: coveredTemplates(list(doc.shelves), recipes),
    ...context,
  });
}
