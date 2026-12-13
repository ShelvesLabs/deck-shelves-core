// A seeded year of history over memory, Deck Shelves' provider and the broker's period query over
// it, and a recap on top, for the recap's tests.
import type { HistoryProviderDescriptor, PeriodQuery } from "@deck-shelves/api";
import type { Data } from "@shelveslabs/data";
import { type Entry, type HistoryDataset, recordWriter } from "@shelveslabs/data/history";
import { createPeriodQueries } from "../../src/broker/periods";
import type { ProviderResults } from "../../src/broker/periods";
import { recapArchive } from "../../src/history/archive";
import { openHistoryData } from "../../src/history/data";
import {
  DISCOVERY,
  GAMES,
  LAUNCHES,
  LIBRARY,
  PLAYTIME_LATER,
  SHELVES,
  type ShelfEventRecord,
  USAGE,
} from "../../src/history/datasets";
import { historyKeeping } from "../../src/history/keeping";
import { answerPeriod } from "../../src/history/metrics";
import { historyProvider } from "../../src/history/provider";
import { dayAfter } from "../../src/history/reads";
import type { LibraryApp } from "../../src/ports";
import { ownedApi } from "../../src/public-api/api";
import { CORE } from "../../src/registry/official";
import { createRegistry } from "../../src/registry/registry";
import { createRewind, type RewindOptions } from "../../src/rewind/rewind";
import { fakeLibrary } from "../support/library";
import { type ManualEnvironment, manualEnvironment, memoryStorage } from "../support/fakes";

export const ACCOUNT = "0123456789abcdef";
export const SHORTCUT = 3_000_000_001;
const STEAM = Array.from({ length: 24 }, (_, i) => 100 + i);
const UTC = { now: () => 0, offsetMinutes: () => 0 };

export const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const count = (metric: string, entity: string, day: string, value = 1): Entry => ({
  metric,
  entity,
  kind: "count",
  value,
  at: at(day),
  period: day,
});
const last = (metric: string, entity: string | undefined, day: string, value: number): Entry => ({
  metric,
  ...(entity && { entity }),
  kind: "last",
  value,
  at: at(day),
  period: day,
});
const first = (entity: string, day: string): Entry => ({
  metric: "first",
  entity,
  kind: "min",
  value: at(day),
  at: at(day),
  period: day,
});

export interface Span {
  readonly from: string;
  readonly to: string;
}

export interface Seed {
  /** The covered days, `to` excluded; the whole of 2027 when left out. */
  readonly covered?: readonly Span[];
  /** Whether playtime and the library have an observation before the year. */
  readonly baseline?: boolean;
}

export function daysOf(spans: readonly Span[]): string[] {
  const out: string[] = [];
  for (const span of spans) for (let d = span.from; d < span.to; d = dayAfter(d)) out.push(d);
  return out;
}

const appOf = (i: number) => (i % 9 === 0 ? SHORTCUT : (STEAM[(i * 7) % STEAM.length] as number));

// One day's launches: a card launch from a shelf, the recents row every third day, Surprise Me
// every tenth.
function launchesOf(day: string, i: number): Entry[] {
  const app = String(appOf(i));
  const shelf = i % 2 === 0 ? "couch" : "backlog";
  const out = [count("source:card", app, day), count(`shelf:${shelf}`, app, day)];
  if (i % 3 === 0) out.push(count("source:recents", String(STEAM[i % 5]), day));
  if (i % 10 === 0) out.push(count("source:surprise", String(STEAM[(i + 3) % 24]), day));
  return out;
}

function discoveriesOf(days: readonly string[]): Entry[] {
  const seen = new Set<number>();
  const out: Entry[] = [];
  days.forEach((day, i) => {
    if (!seen.has(appOf(i))) out.push(first(String(appOf(i)), day));
    seen.add(appOf(i));
  });
  return [
    ...out,
    ...days.filter((_, i) => i % 40 === 20).map((day) => count("return:1", "101", day)),
  ];
}

const monthStarts = (days: readonly string[]) =>
  days.filter((d) => d.endsWith("-01") || d === days[0]);

function playtimeOf(days: readonly string[], baseline: boolean): Entry[] {
  const before = baseline
    ? [last("playtime", "100", "2026-12-20", 600), last("playtime", "101", "2026-12-20", 60)]
    : [];
  const later = monthStarts(days).flatMap((day, m) => [
    last("playtime", "100", day, 600 + 90 * (m + 1)),
    last("playtime", "101", day, 60 + 30 * (m + 1)),
  ]);
  return [...before, ...later];
}

function libraryOf(days: readonly string[], baseline: boolean): Entry[] {
  const before = baseline ? [last("total", undefined, "2026-12-20", 200)] : [];
  return [
    ...before,
    ...monthStarts(days).map((day, m) => last("total", undefined, day, 200 + 3 * (m + 1))),
  ];
}

function usageOf(days: readonly string[]): Entry[] {
  return days.flatMap((day, i) => [
    count("shelf", i % 2 === 0 ? "couch" : "backlog", day, 2),
    count("feature", i % 4 === 0 ? "search" : "surprise", day),
  ]);
}

const EVENT_KINDS = ["renamed", "look", "filter", "sort", "visibility", "reordered"];

function eventsOf(days: readonly string[]): Map<string, ShelfEventRecord[]> {
  const months = new Map<string, ShelfEventRecord[]>();
  days.forEach((day, i) => {
    if (i % 5 !== 0) return;
    const kind = EVENT_KINDS[i % EVENT_KINDS.length] as string;
    const event = { at: at(day), kind, origin: "user", shelf: "couch", title: "Couch" };
    months.set(day.slice(0, 7), [...(months.get(day.slice(0, 7)) ?? []), event]);
  });
  return months;
}

async function put(
  data: Data,
  dataset: HistoryDataset,
  entries: readonly Entry[],
  days: readonly string[],
) {
  const writer = recordWriter(data, dataset, {
    origin: { device: "deck", epoch: 1 },
    account: () => ACCOUNT,
    delay: 0,
    clock: UTC,
  });
  for (const entry of entries) writer.record(entry);
  for (const day of days) writer.cover({ from: day, to: dayAfter(day) });
  await writer.close();
}

const YEAR_2027: readonly Span[] = [{ from: "2027-01-01", to: "2028-01-01" }];

/** Writes a year of history under the account: every DS dataset, over the covered days. */
export async function seed(data: Data, o: Seed = {}) {
  const days = daysOf(o.covered ?? YEAR_2027);
  const baseline = o.baseline !== false;
  await put(data, LAUNCHES, days.flatMap(launchesOf), days);
  await put(data, DISCOVERY, discoveriesOf(days), days);
  await put(data, PLAYTIME_LATER, playtimeOf(days, baseline), days);
  await put(data, LIBRARY, libraryOf(days, baseline), days);
  await put(data, USAGE, usageOf(days), days);
  await data.transaction((t) => {
    for (const [id, events] of eventsOf(days))
      t.write(SHELVES, { events, days: [] }, { account: ACCOUNT, id });
    t.write(
      GAMES,
      { apps: { [SHORTCUT]: { name: "Emulator", steam: false, day: "2027-01-01" } } },
      { account: ACCOUNT },
    );
  });
}

const libraryApps = (): LibraryApp[] => [
  ...STEAM.map((appId) => ({
    appId,
    name: `Game ${appId}`,
    kind: "game",
    installed: appId % 2 === 0,
    playtimeMinutes: appId * 10,
  })),
  { appId: SHORTCUT, name: "Emulator", kind: "shortcut" },
];

const DOCUMENT = {
  shelves: [
    { id: "couch", title: "Couch", source: { type: "collection" } },
    { id: "backlog", title: "Backlog", source: { type: "installed" }, limit: 12 },
  ],
  smartShelves: [{ id: "fresh", title: "Fresh", source: { type: "recent" } }],
};

export interface Harness {
  readonly env: ManualEnvironment;
  readonly data: Data;
  readonly kept: { period: { from: number; to: number }; answered: readonly ProviderResults[] }[];
  readonly allowed: string[];
  readonly joined: Set<() => void>;
  /** Tells the broker the history changed, as each write and removal does. */
  changed(): void;
  register(provider: HistoryProviderDescriptor): () => void;
  rewind: ReturnType<typeof createRewind>;
  setHeld(on: boolean): void;
}

export interface HarnessOptions extends Seed {
  readonly now: number;
  readonly seeded?: boolean;
  readonly options?: Partial<RewindOptions>;
}

/** A recap over a seeded year, read through the broker from Deck Shelves' own provider. */
export async function harness(o: HarnessOptions): Promise<Harness> {
  const env = manualEnvironment(o.now);
  const environment = { ...env, clock: { now: env.clock.now, timeZoneName: () => "UTC" } };
  const { data } = await openHistoryData({ filesOn: false, clock: env.clock });
  if (o.seeded !== false) await seed(data, o);
  const registry = createRegistry();
  const answer = (query: PeriodQuery) =>
    answerPeriod({ data, account: ACCOUNT, query, revision: "1", at: env.clock.now() });
  const notices = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    notices.add(listener);
    return () => notices.delete(listener);
  };
  ownedApi(CORE, registry, {} as never).api.registerHistoryProvider(
    historyProvider(() => ({ answer, subscribe }), env.clock.now),
  );
  const periods = createPeriodQueries({ registry, environment });
  const archive = recapArchive(data);
  const keeping = historyKeeping({ data, clock: UTC });
  const kept: Harness["kept"] = [];
  const allowed: string[] = [];
  const joined = new Set<() => void>();
  let held = true;
  let mounts = 0;
  const rewind = createRewind({
    history: {
      ready: Promise.resolve(),
      years: () => keeping.years(ACCOUNT),
      games: async () => {
        const read = await data.readDocument(GAMES, { account: ACCOUNT });
        return read.ok ? (read.value?.value.apps ?? {}) : {};
      },
      archive: {
        account: async () => ACCOUNT,
        list: () => archive.list(ACCOUNT),
        read: (year) => archive.read(ACCOUNT, year),
        write: (recap) => archive.write(ACCOUNT, recap),
        remove: (year) => archive.remove(ACCOUNT, year),
      },
      providers: {
        allowed: async () => [...allowed],
        keepAnswered: async (period, answered) => {
          kept.push({ period, answered });
          return answered.length;
        },
      },
      removeArchive: () => keeping.removeArchive(ACCOUNT),
      unassigned: {
        joined(listener) {
          joined.add(listener);
          return () => joined.delete(listener);
        },
      },
    },
    periods,
    environment,
    library: fakeLibrary(libraryApps()),
    document: () => DOCUMENT,
    storage: memoryStorage(),
    held: () => held,
    ...o.options,
  });
  return {
    env,
    data,
    kept,
    allowed,
    joined,
    rewind,
    changed: () => {
      for (const notice of notices) notice();
    },
    register: (provider) =>
      ownedApi(`mount:${++mounts}`, registry, {} as never).api.registerHistoryProvider(provider),
    setHeld(on) {
      held = on;
    },
  };
}
