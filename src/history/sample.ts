// An invented year of history, from 1 January to yesterday, over the place's own games and
// shelves, or over its shelves alone: what a simulator or test build shows the recap with. In
// January the year is the one before, whose edition is the newest then. Written once under the
// account, beside what it already holds.
import type { Clock, Data } from "@shelveslabs/data";
import { type Entry, type HistoryDataset, recordWriter } from "@shelveslabs/data/history";
import { dayStart, daysBefore, localDay, nextDay } from "../local-time";
import type { LibraryApp } from "../ports";
import {
  DISCOVERY,
  GAMES,
  LAUNCHES,
  LIBRARY,
  PLAYTIME_LATER,
  type ShelfEventRecord,
  SHELVES,
  USAGE,
} from "./datasets";
import { RETURN_METRIC } from "./launches";

const HOUR = 3_600_000;
const ORIGIN = { device: "sample", epoch: 1 };
const GAMES_USED = 12;
const EVENT_KINDS = ["renamed", "look", "filter", "sort", "visibility", "reordered"];

/** Where an invented year is written: the history's data under the account, read in its clock. */
export interface SampleTarget {
  /** The history's data. */
  readonly data: Data;
  /** The account the year is written under. */
  readonly account: string;
  /** The clock the days are counted by. */
  readonly clock: Clock;
  /** The apps the year's plays come from. */
  readonly apps: readonly LibraryApp[];
  /** The ids of the shelves the year's views are spread over. */
  readonly shelves: readonly string[];
}

/** Writes an invented year into a history; the core runs it once the account is known. */
export type HistorySample = (target: SampleTarget) => Promise<void>;

interface Year {
  readonly t: SampleTarget;
  readonly days: readonly string[];
  readonly games: readonly LibraryApp[];
}

const noonOf = (y: Year, day: string) => dayStart(y.t.clock, day) + 12 * HOUR;

function entry(y: Year, metric: string, day: string, more: Partial<Entry>): Entry {
  return { metric, kind: "count", value: 1, at: noonOf(y, day), period: day, ...more };
}

// How often each game is picked, the first the most, so every ranking has a clear order.
const WEIGHTS = [9, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1];
const PICKS = WEIGHTS.flatMap((weight, game) => Array.from({ length: weight }, () => game));
const FEATURES = ["search", "search", "search", "sidenav", "sidenav", "refresh", "see_more"];

const gameOf = (y: Year, i: number) => {
  const pick = (PICKS[(i * 7) % PICKS.length] as number) % y.games.length;
  return String((y.games[pick] as LibraryApp).appId);
};
const shelfOf = (y: Year, i: number) => y.t.shelves[i % y.t.shelves.length];

// A card launch most days, the recents row every third day and Surprise Me every tenth.
function launchesOf(y: Year, day: string, i: number): Entry[] {
  const app = gameOf(y, i);
  const shelf = shelfOf(y, i);
  const out = [entry(y, "source:card", day, { entity: app })];
  if (shelf) out.push(entry(y, `shelf:${shelf}`, day, { entity: app }));
  if (i % 3 === 0) out.push(entry(y, "source:recents", day, { entity: gameOf(y, i + 2) }));
  if (i % 10 === 0) out.push(entry(y, "source:surprise", day, { entity: gameOf(y, i + 5) }));
  return out;
}

function discoveriesOf(y: Year): Entry[] {
  const seen = new Set<string>();
  const first = y.days.flatMap((day, i) => {
    const app = gameOf(y, i);
    if (seen.has(app)) return [];
    seen.add(app);
    return [entry(y, "first", day, { entity: app, kind: "min", value: noonOf(y, day) })];
  });
  const returns = y.days.filter((_, i) => i % 40 === 20);
  return [
    ...first,
    ...returns.map((day) => entry(y, RETURN_METRIC, day, { entity: gameOf(y, 1) })),
  ];
}

const monthStarts = (days: readonly string[]) =>
  days.filter((d, i) => i === 0 || d.endsWith("-01"));

// An observation the day before the year, so the year's growth and playtime have a start.
function observed(
  y: Year,
  metric: string,
  entity: string | undefined,
  values: (m: number) => number,
) {
  const before = daysBefore(y.days[0] as string, 1);
  return [before, ...monthStarts(y.days)].map((day, m) =>
    entry(y, metric, day, { kind: "last", value: values(m), ...(entity && { entity }) }),
  );
}

const playtimeOf = (y: Year) =>
  y.games
    .slice(0, 3)
    .flatMap((app, g) => observed(y, "playtime", String(app.appId), (m) => 600 * (g + 1) + 90 * m));

function usageOf(y: Year): Entry[] {
  return y.days.flatMap((day, i) => {
    const shelf = shelfOf(y, i);
    const feature = entry(y, "feature", day, { entity: FEATURES[i % FEATURES.length] });
    return shelf ? [entry(y, "shelf", day, { entity: shelf, value: 2 }), feature] : [feature];
  });
}

function eventsOf(y: Year): Map<string, ShelfEventRecord[]> {
  const months = new Map<string, ShelfEventRecord[]>();
  y.days.forEach((day, i) => {
    const shelf = shelfOf(y, i);
    if (i % 5 !== 0 || !shelf) return;
    const event = { at: noonOf(y, day), kind: EVENT_KINDS[i % 6] as string, origin: "user", shelf };
    months.set(day.slice(0, 7), [...(months.get(day.slice(0, 7)) ?? []), event]);
  });
  return months;
}

async function put(y: Year, dataset: HistoryDataset, entries: readonly Entry[]) {
  const writer = recordWriter(y.t.data, dataset, {
    origin: ORIGIN,
    account: () => y.t.account,
    delay: 0,
    clock: y.t.clock,
  });
  for (const one of entries) writer.record(one);
  for (const day of y.days) writer.cover({ from: day, to: nextDay(day) });
  await writer.close();
}

const names = (y: Year) =>
  Object.fromEntries(
    y.games.map((app) => [
      String(app.appId),
      { name: app.name, steam: app.kind !== "shortcut", day: y.days[0] as string },
    ]),
  );

// The days' shelf and feature uses, the library's size and the shelves' changes: a year that
// names no game.
async function writeUses(y: Year) {
  await put(
    y,
    LIBRARY,
    observed(y, "total", undefined, (m) => y.t.apps.length + m),
  );
  await put(y, USAGE, usageOf(y));
  await y.t.data.transaction((t) => {
    for (const [id, events] of eventsOf(y))
      t.update(
        SHELVES,
        (was) => ({ events: [...events, ...(was?.events ?? [])], days: was?.days ?? [] }),
        { account: y.t.account, id },
      );
  });
}

async function write(y: Year) {
  await put(
    y,
    LAUNCHES,
    y.days.flatMap((day, i) => launchesOf(y, day, i)),
  );
  await put(y, DISCOVERY, discoveriesOf(y));
  await put(y, PLAYTIME_LATER, playtimeOf(y));
  await writeUses(y);
  await y.t.data.transaction((t) => {
    t.update(GAMES, (was) => ({ apps: { ...names(y), ...was?.apps } }), { account: y.t.account });
  });
}

function daysOf(clock: Clock): string[] {
  const today = localDay(clock, clock.now());
  const year = Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0);
  const out: string[] = [];
  for (let day = `${year}-01-01`; day < today; day = nextDay(day)) out.push(day);
  return out;
}

async function written(t: SampleTarget, dataset: HistoryDataset, first: string): Promise<boolean> {
  const read = await t.data.readDocument(dataset, { account: t.account, id: first.slice(0, 7) });
  const coverage = read.ok ? (read.value?.value.coverage ?? []) : [];
  return coverage.some((c) => c.origin.device === ORIGIN.device);
}

// The store's games lead, as the art a simulator serves is theirs.
const usedGames = (apps: readonly LibraryApp[]) =>
  apps
    .filter((app) => app.kind !== "dlc")
    .sort((a, b) => Number(a.kind === "shortcut") - Number(b.kind === "shortcut"))
    .slice(0, GAMES_USED);

async function unlessWritten(y: Year, dataset: HistoryDataset, write: (y: Year) => Promise<void>) {
  if (!(await written(y.t, dataset, y.days[0] as string))) await write(y);
}

/** A year of launches, uses, discoveries, playtime and shelf changes up to yesterday. */
export function sampleYear(): HistorySample {
  return async (t) => {
    const y = { t, days: daysOf(t.clock), games: usedGames(t.apps) };
    if (y.games.length > 0) await unlessWritten(y, LAUNCHES, write);
  };
}

/** A year of shelf and feature uses and shelf changes up to yesterday, with no game launched or
 *  played: a year the recap has nothing to show of. */
export function sampleYearOfUses(): HistorySample {
  return (t) => unlessWritten({ t, days: daysOf(t.clock), games: [] }, USAGE, writeUses);
}
