// The launches by source, the first launch of each game and the returns to it, the years each game
// was launched in, and the runs without a network. A launch is not a session: nothing measures how
// long a game ran, but a run's start and stop decide whether it ran offline.
import type { Clock, Data } from "@shelveslabs/data";
import { type HistoryResult, localDay, queryRange } from "@shelveslabs/data/history";
import { daysBefore, nextDay } from "../local-time";
import type { AppEvent, AppEventsPort, EnvironmentPort } from "../ports";
import type { Collector } from "./collector";
import { DISCOVERY, LAUNCHES } from "./datasets";
import { itemsOf } from "./reads";
import { launchYears } from "./years";

export type LaunchSource = "card" | "recents" | "search" | "surprise" | "elsewhere";

const SOURCES: readonly LaunchSource[] = ["card", "recents", "search", "surprise", "elsewhere"];
/** The launch records' metrics, one per source: every launch counts in one. */
export const SOURCE_METRICS = SOURCES.map((source) => `source:${source}`);

/** A start this soon after one of the plugin's launches is that launch. */
export const OURS_MS = 10_000;
/** A search hit leads to a launch of its game within this time. */
export const SEARCH_MS = 60_000;
export const RETURN_DAYS = 90;
/** The definition of a return the records carry. */
export const RETURN_METRIC = "return:1";
export const OFFLINE_MS = 10 * 60_000;
const SINCE = "2000-01-01";

export interface LaunchOptions {
  readonly data: Data;
  readonly collector: Collector;
  readonly clock: Clock;
  readonly appEvents?: AppEventsPort;
  readonly device?: EnvironmentPort["device"];
  /** Whether the app is in the recents row the plugin fills now. */
  readonly inRecents: (appId: number) => boolean;
  /** Names an app in a record, so its reference is kept. */
  readonly named: (appId: number) => void;
  /** Hears the apps that ran without a network change: read again, or one more. */
  readonly offlineChanged?: () => void;
  /** Hears the years of the launches change: read again, or a game's first launch of a year. */
  readonly yearsChanged?: () => void;
}

interface Run {
  readonly appId: number;
  readonly start: number;
  down: boolean;
}

const DAY_MS = 86_400_000;

const entities = (results: readonly HistoryResult[]) =>
  results.flatMap((r) => (r.entity ? [r.entity] : []));

const earliest = (results: readonly HistoryResult[]) => {
  const at = results.flatMap((r) => (typeof r.value === "number" ? [r.value] : []));
  return at.length > 0 ? Math.min(...at) : undefined;
};

const byEntity = (results: readonly HistoryResult[]) =>
  new Map(
    results.flatMap((r) => (typeof r.value === "number" && r.entity ? [[r.entity, r.value]] : [])),
  );

export function launchRecords(o: LaunchOptions) {
  // The account's apps launched before and the instant of each one's last launch.
  let seen = new Set<string>();
  let last = new Map<string, number>();
  let offline = new Set<number>();
  let loaded: Promise<void> = Promise.resolve();
  let ours: { appId: number; at: number } | undefined;
  let searched: { appId: number; at: number } | undefined;
  const runs = new Map<number, Run>();
  const years = launchYears(o.data, o.clock, SOURCE_METRICS);
  const today = () => localDay(o.clock, o.clock.now());
  const networkDown = () => o.device?.read().networkUp === false;

  async function load() {
    const account = o.collector.account();
    if (!account) return;
    const range = { from: SINCE, to: nextDay(today()) };
    const [found, latest] = await Promise.all([
      queryRange(o.data, DISCOVERY, { account, range, metrics: ["first", "offline"] }),
      queryRange(o.data, LAUNCHES, { account, range, metrics: ["latest"] }),
    ]);
    const firsts = itemsOf(found).filter((r) => r.metric === "first");
    const of = (metric: string) => entities(itemsOf(found).filter((r) => r.metric === metric));
    seen = new Set(entities(firsts));
    last = byEntity(itemsOf(latest));
    const before = offline;
    offline = new Set(of("offline").map(Number));
    if (offline.size > 0 || before.size > 0) o.offlineChanged?.();
    await years.load(account, earliest(firsts));
    o.yearsChanged?.();
  }

  // Whether the 90 days before today were collected whole.
  async function covered(account: string) {
    const range = { from: daysBefore(today(), RETURN_DAYS), to: today() };
    const read = await queryRange(o.data, LAUNCHES, { account, range, metrics: ["latest"] });
    return read.ok && read.value.length > 0 && read.value[0]?.status === "known";
  }

  function first(entity: string, source: LaunchSource, at: number) {
    seen.add(entity);
    o.collector.record(DISCOVERY, { metric: "first", entity, kind: "min", value: at, at });
    o.collector.record(DISCOVERY, {
      metric: `first:${source}`,
      entity,
      kind: "count",
      value: 1,
      at,
    });
  }

  async function returned(entity: string, before: number | undefined, at: number) {
    const account = o.collector.account();
    const away = before !== undefined && at - before >= RETURN_DAYS * DAY_MS;
    if (!away || !account || !(await covered(account))) return;
    o.collector.record(DISCOVERY, { metric: RETURN_METRIC, entity, kind: "count", value: 1, at });
  }

  async function discovered(appId: number, source: LaunchSource, at: number) {
    await loaded;
    const entity = String(appId);
    const before = last.get(entity);
    last.set(entity, at);
    if (seen.has(entity)) await returned(entity, before, at);
    else first(entity, source, at);
  }

  function launched(appId: number, source: LaunchSource, shelfId?: string) {
    const at = o.clock.now();
    const entity = String(appId);
    const count = (metric: string) =>
      o.collector.record(LAUNCHES, { metric, entity, kind: "count", value: 1, at });
    count(`source:${source}`);
    if (shelfId) count(`shelf:${shelfId}`);
    o.collector.record(LAUNCHES, { metric: "latest", entity, kind: "max", value: at, at });
    o.named(appId);
    if (years.launched(appId)) o.yearsChanged?.();
    void discovered(appId, source, at);
  }

  const isOurs = (event: AppEvent & { appId: number }) =>
    ours !== undefined && ours.appId === event.appId && event.at - ours.at <= OURS_MS;

  function sourceOf(appId: number, at: number): LaunchSource {
    if (searched?.appId === appId && at - searched.at <= SEARCH_MS) return "search";
    return "card";
  }

  function started(event: AppEvent & { appId: number }) {
    runs.set(event.appId, { appId: event.appId, start: event.at, down: networkDown() });
    if (isOurs(event)) return;
    launched(event.appId, o.inRecents(event.appId) ? "recents" : "elsewhere");
  }

  function stopped(event: AppEvent & { appId: number }) {
    const run = runs.get(event.appId);
    runs.delete(event.appId);
    if (!ranOffline(run, event.at)) return;
    const entity = String(event.appId);
    const at = event.at;
    o.collector.record(DISCOVERY, { metric: "offline", entity, kind: "max", value: at, at });
    o.named(event.appId);
    offline.add(event.appId);
    o.offlineChanged?.();
  }

  function heard(event: AppEvent) {
    if (event.appId !== undefined) onApp({ ...event, appId: event.appId });
  }

  function onApp(event: AppEvent & { appId: number }) {
    if (event.kind === "start") started(event);
    else if (event.kind === "stop") stopped(event);
  }

  const ranOffline = (run: Run | undefined, stop: number) =>
    run?.down === true && networkDown() && stop - run.start >= OFFLINE_MS;

  // A run stays offline only while every reading between its start and stop says so.
  function readings() {
    if (networkDown()) return;
    for (const run of runs.values()) run.down = false;
  }

  const stops = [o.appEvents?.subscribe(heard), o.device?.subscribe(readings)];

  return {
    /** Reads again what the account launched before: after the account settles or switches. */
    reload() {
      loaded = load().catch(() => {});
      return loaded;
    },
    /** A launch from one of the plugin's cards: a shelf's, Surprise Me's or a search hit's. */
    cardLaunched(appId: number, shelfId?: string, surprise = false) {
      const at = o.clock.now();
      ours = { appId, at };
      launched(appId, surprise ? "surprise" : sourceOf(appId, at), shelfId);
    },
    /** The apps of the account that ran without a network, as last read and recorded since. */
    offline: (): ReadonlySet<number> => offline,
    /** The years a game was launched in, as last read and recorded since. */
    years: years.of,
    /** A search hit landed on the game's card. */
    searched(appId: number) {
      searched = { appId, at: o.clock.now() };
    },
    stop() {
      for (const stop of stops) stop?.();
    },
  };
}

export type LaunchRecords = ReturnType<typeof launchRecords>;
