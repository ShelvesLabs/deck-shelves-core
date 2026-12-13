// What the history reads of the library: each game's playtime as the client totals it, the
// library's counts once a day when one changed, and the name of each game a record names.
import type { Clock, Data } from "@shelveslabs/data";
import { localDay, queryRange } from "@shelveslabs/data/history";
import type { LibraryApp, LibraryPort } from "../ports";
import type { Collector } from "./collector";
import {
  GAMES,
  type Games,
  LIBRARY,
  LIBRARY_COUNTS,
  PLAYTIME,
  PLAYTIME_FIRST,
  PLAYTIME_LATER,
} from "./datasets";
import { dayAfter, firstDay, itemsOf, numbersOf, queryParts } from "./reads";

const SINCE = "2000-01-01";
const COMPAT = ["verified", "playable", "unsupported"] as const;

type Count = (typeof LIBRARY_COUNTS)[number];

const compatOf = (app: LibraryApp): Count =>
  (COMPAT as readonly string[]).includes(app.deckCompatibility ?? "")
    ? (app.deckCompatibility as Count)
    : "unknown";

const FLAGS = [
  ["installed", "installed"],
  ["favorites", "favorite"],
  ["hidden", "hidden"],
] as const;

const countsOf = (app: LibraryApp): Count[] => [
  app.kind === "shortcut" ? "nonSteam" : "steam",
  ...FLAGS.filter(([, flag]) => app[flag] === true).map(([count]) => count),
  (app.playtimeMinutes ?? 0) > 0 ? "played" : "neverPlayed",
  compatOf(app),
];

/** The library's counts the history records, over the apps listed now. */
export function libraryCounts(apps: readonly LibraryApp[]): Record<Count, number> {
  const out = Object.fromEntries(LIBRARY_COUNTS.map((c) => [c, 0])) as Record<Count, number>;
  for (const app of apps) for (const count of countsOf(app)) out[count]++;
  out.total = apps.length;
  return out;
}

export interface LibraryOptions {
  readonly data: Data;
  readonly collector: Collector;
  readonly clock: Clock;
  readonly library: LibraryPort;
}

export function libraryRecords(o: LibraryOptions) {
  // The last observation of each game's playtime and of each count, for the settled account.
  let playtimes = new Map<string, number>();
  let counts = new Map<string, number>();
  let daily: string | undefined;
  let naming = false;
  const named = new Set<number>();
  const today = () => localDay(o.clock, o.clock.now());

  async function loadPlaytimes(account: string) {
    const from = await firstDay(o.data, PLAYTIME, account);
    if (!from) return new Map<string, number>();
    const range = { from, to: dayAfter(today()) };
    return numbersOf(
      itemsOf(await queryParts(o.data, PLAYTIME, { account, range, metrics: ["playtime"] })),
    );
  }

  async function load() {
    const account = o.collector.account();
    if (!account) return;
    const range = { from: SINCE, to: dayAfter(today()) };
    const [time, library] = await Promise.all([
      loadPlaytimes(account),
      queryRange(o.data, LIBRARY, { account, range, metrics: [...LIBRARY_COUNTS] }),
    ]);
    playtimes = time;
    counts = numbersOf(itemsOf(library));
  }

  function observePlaytime() {
    const at = o.clock.now();
    for (const app of o.library.apps()) observeApp(app, at);
  }

  function observeApp(app: LibraryApp, at: number) {
    const minutes = app.playtimeMinutes;
    const entity = String(app.appId);
    if (minutes === undefined || playtimes.get(entity) === minutes) return;
    name(app.appId);
    const dataset = playtimes.has(entity) ? PLAYTIME_LATER : PLAYTIME_FIRST;
    playtimes.set(entity, minutes);
    o.collector.record(dataset, { metric: "playtime", entity, kind: "last", value: minutes, at });
  }

  function name(appId: number) {
    if (named.has(appId)) return;
    named.add(appId);
    keepNames();
  }

  function observeCounts() {
    const now = libraryCounts(o.library.apps());
    if (LIBRARY_COUNTS.every((c) => counts.get(c) === now[c])) return;
    const at = o.clock.now();
    for (const c of LIBRARY_COUNTS) {
      counts.set(c, now[c]);
      o.collector.record(LIBRARY, { metric: c, kind: "last", value: now[c], at });
    }
  }

  // Each named game the library still has, refreshed once a day; the others stay as they were.
  function refreshed(stored: Games | undefined, day: string): Games {
    const apps = { ...stored?.apps };
    const ids = new Set([...Object.keys(apps).map(Number), ...named]);
    const due = (app: LibraryApp) => ids.has(app.appId) && apps[app.appId]?.day !== day;
    for (const app of o.library.apps().filter(due))
      apps[app.appId] = { name: app.name, steam: app.kind !== "shortcut", day };
    return { apps };
  }

  // One change waits at a time; it reads the library when it runs.
  function keepNames() {
    if (naming) return;
    naming = o.collector.defer(async (account) => {
      naming = false;
      const day = today();
      const saved = await o.data.transaction((t) =>
        t.update(GAMES, (current) => refreshed(current, day), { account }),
      );
      return saved.ok;
    });
  }

  function dayStarted() {
    o.collector.touch();
    observePlaytime();
    observeCounts();
    keepNames();
  }

  return {
    reload() {
      daily = undefined;
      return load().catch(() => {});
    },
    /** A library read: the first of a local day observes everything. */
    read() {
      if (!o.library.loaded || daily === today()) return;
      daily = today();
      dayStarted();
    },
    /** An app stopped: its total may have grown. */
    stopped() {
      if (o.library.loaded) observePlaytime();
    },
    named: name,
  };
}

export type LibraryRecords = ReturnType<typeof libraryRecords>;
