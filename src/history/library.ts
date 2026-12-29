// What the history reads of the library: each game's playtime as the client totals it, the
// library's counts once a day when one changed, and the name of each game a record names. Nothing
// is observed until what the account holds is read: before that, every game would look new.
import type { Clock, Data } from "@shelveslabs/data";
import { localDay, queryRange } from "@shelveslabs/data/history";
import { nextDay } from "../local-time";
import type { LibraryApp, LibraryPort } from "../ports";
import type { Collector, DocumentWrite } from "./collector";
import {
  GAMES,
  type Games,
  LIBRARY,
  LIBRARY_COUNTS,
  PLAYTIME,
  PLAYTIME_FIRST,
  PLAYTIME_LATER,
} from "./datasets";
import { itemsOf, numbersOf, queryParts } from "./reads";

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

/** The first day the playtime holds: null when it holds none, undefined when a list failed. */
async function playtimeFrom(data: Data, account: string) {
  const lists = await Promise.all(PLAYTIME.map((part) => data.listDocuments(part, { account })));
  if (!lists.every((list) => list.ok)) return undefined;
  const [first] = lists.flatMap(itemsOf).sort();
  return first ? `${first}-01-01`.slice(0, 10) : null;
}

/** The stored playtimes up to the day `to`; undefined when a read failed. */
async function storedPlaytimes(data: Data, account: string, to: string) {
  const from = await playtimeFrom(data, account);
  if (from === null) return new Map<string, number>();
  if (from === undefined) return undefined;
  const read = await queryParts(data, PLAYTIME, {
    account,
    range: { from, to },
    metrics: ["playtime"],
  });
  return read.ok ? numbersOf(read.value) : undefined;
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
  // Whether the maps above hold what the settled account has stored.
  let loaded = false;
  let naming = false;
  const named = new Set<number>();
  const today = () => localDay(o.clock, o.clock.now());

  async function load() {
    loaded = false;
    const account = o.collector.account();
    if (!account) return;
    const range = { from: SINCE, to: nextDay(today()) };
    const [time, library] = await Promise.all([
      storedPlaytimes(o.data, account, nextDay(today())),
      queryRange(o.data, LIBRARY, { account, range, metrics: [...LIBRARY_COUNTS] }),
    ]);
    if (!time || !library.ok) return;
    playtimes = time;
    counts = numbersOf(library.value);
    loaded = true;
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

  // Each named game the library still has and the document has not refreshed today.
  function dueApps(stored: Games | undefined, day: string): LibraryApp[] {
    const apps = stored?.apps ?? {};
    const ids = new Set([...Object.keys(apps).map(Number), ...named]);
    return o.library.apps().filter((app) => ids.has(app.appId) && apps[app.appId]?.day !== day);
  }

  // The due games refreshed; the others stay as they were.
  function refreshed(stored: Games | undefined, day: string): Games {
    const apps = { ...stored?.apps };
    for (const app of dueApps(stored, day))
      apps[app.appId] = { name: app.name, steam: app.kind !== "shortcut", day };
    return { apps };
  }

  async function writeNames(account: string): ReturnType<DocumentWrite> {
    const day = today();
    const held = await o.data.readDocument(GAMES, { account });
    if (held.ok && dueApps(held.value?.value, day).length === 0) return { ok: true };
    return o.data.transaction((t) =>
      t.update(GAMES, (current) => refreshed(current, day), { account }),
    );
  }

  // Asks for one change at a time; the change reads the library itself and writes only when a
  // game is due.
  function keepNames() {
    if (naming) return;
    naming = o.collector.defer((account) => {
      naming = false;
      return writeNames(account);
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
      if (!o.library.loaded || !loaded || daily === today()) return;
      daily = today();
      dayStarted();
    },
    /** An app stopped: its total may have grown. */
    stopped() {
      if (o.library.loaded && loaded) observePlaytime();
    },
    named: name,
  };
}

export type LibraryRecords = ReturnType<typeof libraryRecords>;
