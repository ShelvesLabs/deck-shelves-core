// The period queries: the history providers asked about a period, once per provider and query,
// with the data providers' rules for calls (equal ones joined, two at a time, aborted at 10 s, a
// wait after failures), and each answer kept until its provider says it changed.
import type {
  AccountScope,
  HistoryChange,
  HistoryMetric,
  HistoryProviderDescriptor,
  HistoryResult,
  PeriodQuery,
} from "@deck-shelves/api";
import { zoneName } from "../local-time";
import type { AccountPort, EnvironmentPort } from "../ports";
import type { Registry } from "../registry/registry";
import { answersById, blank, fitted } from "./period-results";

const IN_FLIGHT = 2;
const FIRST_WAIT = 1_000;
const LONGEST_WAIT = 300_000;

export interface PeriodAsk {
  /** Milliseconds since the epoch: `from` included, `to` excluded. */
  readonly from: number;
  readonly to: number;
  /** Every metric the providers declare when left out. */
  readonly metrics?: readonly string[];
  /** Every history provider when left out. */
  readonly providers?: readonly string[];
  /** `signed-in` when left out. */
  readonly scope?: AccountScope;
}

export interface ProviderResults {
  readonly provider: string;
  readonly results: readonly HistoryResult[];
}

export interface PeriodAnswer {
  readonly providers: readonly ProviderResults[];
  /** The metrics asked that no provider declares, each `unavailable`. */
  readonly undeclared: readonly HistoryResult[];
}

type Failure = "rejected" | "thrown" | "timedOut" | "invalid";

export interface PeriodDiagnostics {
  readonly id: string;
  readonly metrics: number;
  readonly status: "registered" | "waiting";
  readonly queries: number;
  readonly metricsAsked: number;
  readonly calls: number;
  readonly hits: number;
  readonly misses: number;
  readonly failures: Readonly<Record<Failure, number>>;
  readonly discarded: number;
  readonly misfits: number;
  readonly ignoredNotices: number;
  readonly medianLatency?: number;
  readonly lastLatency?: number;
}

export interface PeriodQueries {
  /** Never rejects: a provider that fails gives `error`, one that is not asked gives nothing. */
  query(ask: PeriodAsk, signal?: AbortSignal): Promise<PeriodAnswer>;
  /** The history providers' catalog, in the order they registered. */
  providers(): readonly HistoryProviderDescriptor[];
  diagnostics(): readonly PeriodDiagnostics[];
  teardown(): void;
}

export interface PeriodOptions {
  readonly registry: Registry;
  readonly environment: EnvironmentPort;
  readonly account?: AccountPort;
  readonly callTimeout?: number;
}

type Results = readonly HistoryResult[];
type Unanswered = "unknown" | "unavailable" | "error";

interface Flight {
  readonly controller: AbortController;
  readonly waiting: Set<(results: Results) => void>;
  readonly generation: number;
  readonly start: () => void;
  started: boolean;
  finished: boolean;
  stopTimer: () => void;
}

interface Kept {
  readonly metrics: ReadonlySet<string>;
  readonly results: Results;
}

type Stats = {
  -readonly [K in Exclude<keyof PeriodDiagnostics, Unlisted>]: PeriodDiagnostics[K];
} & { failures: Record<Failure, number> };
type Unlisted = "id" | "metrics" | "status" | "failures" | "medianLatency" | "lastLatency";

interface Provider {
  readonly descriptor: HistoryProviderDescriptor;
  readonly metrics: ReadonlyMap<string, HistoryMetric>;
  readonly queued: (() => void)[];
  readonly kept: Map<string, Kept>;
  readonly flying: Map<string, Flight>;
  readonly stats: Stats;
  generation: number;
  wait: number;
  waitUntil: number;
  running: number;
  latencies: number[];
  notices?: () => void;
}

const newStats = (): Stats => ({
  queries: 0,
  metricsAsked: 0,
  calls: 0,
  hits: 0,
  misses: 0,
  failures: { rejected: 0, thrown: 0, timedOut: 0, invalid: 0 },
  discarded: 0,
  misfits: 0,
  ignoredNotices: 0,
});

const isMetric = (m: unknown): m is HistoryMetric =>
  typeof (m as HistoryMetric | undefined)?.id === "string";

function declared(descriptor: HistoryProviderDescriptor): Map<string, HistoryMetric> {
  const metrics = Array.isArray(descriptor.metrics) ? descriptor.metrics : [];
  return new Map(metrics.filter(isMetric).map((m) => [m.id, m]));
}

const answers = (metric: HistoryMetric | undefined, scope: AccountScope) =>
  Array.isArray(metric?.scopes) && metric.scopes.includes(scope);

const fitsNotice = (p: { metrics: ReadonlyMap<string, unknown> }, named: unknown) =>
  named === undefined || (Array.isArray(named) && named.every((m) => p.metrics.has(m)));

const keyOf = (q: PeriodQuery) => JSON.stringify([q.from, q.to, q.timeZone, q.scope, q.metrics]);

function medianOf(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

export function createPeriodQueries(options: PeriodOptions): PeriodQueries {
  const { registry, environment: env, account } = options;
  const callTimeout = options.callTimeout ?? 10_000;
  const now = () => env.clock.now();
  const providers = new Map<string, Provider>();
  let ended = false;

  const blanks = (p: Provider, ids: readonly string[], status: Unanswered) =>
    ids.map((id) => blank(id, status, p.descriptor.id, now()));

  function asked(p: Provider, ask: PeriodAsk): string[] {
    const ids = ask.metrics ? ask.metrics.filter((id) => p.metrics.has(id)) : [...p.metrics.keys()];
    return [...new Set(ids)].sort();
  }

  function normalized(p: Provider, ask: PeriodAsk) {
    const scope = ask.scope ?? "signed-in";
    const ids = asked(p, ask);
    const query: PeriodQuery = {
      from: ask.from,
      to: ask.to,
      timeZone: zoneName(env.clock, now()),
      metrics: ids.filter((id) => answers(p.metrics.get(id), scope)),
      scope,
    };
    return { query, unavailable: ids.filter((id) => !query.metrics.includes(id)) };
  }

  function current(p: Provider, flight: Flight) {
    return (
      !flight.finished && providers.get(p.descriptor.id) === p && flight.generation === p.generation
    );
  }

  function finish(p: Provider, key: string, flight: Flight, results: Results) {
    if (flight.finished) return;
    flight.finished = true;
    flight.stopTimer();
    release(p, key, flight);
    for (const done of [...flight.waiting]) done(results);
  }

  function release(p: Provider, key: string, flight: Flight) {
    if (p.flying.get(key) === flight) p.flying.delete(key);
    if (flight.started) freeSlot(p);
    else unqueue(p, flight.start);
  }

  function unqueue(p: Provider, start: () => void) {
    const at = p.queued.indexOf(start);
    if (at >= 0) p.queued.splice(at, 1);
  }

  function freeSlot(p: Provider) {
    p.running -= 1;
    p.queued.shift()?.();
  }

  function failed(p: Provider, key: string, flight: Flight, query: PeriodQuery, kind: Failure) {
    if (!current(p, flight)) {
      p.stats.discarded += 1;
      return;
    }
    p.stats.failures[kind] += 1;
    p.wait = p.wait ? Math.min(p.wait * 2, LONGEST_WAIT) : FIRST_WAIT;
    p.waitUntil = now() + p.wait;
    finish(p, key, flight, blanks(p, query.metrics, "error"));
    flight.controller.abort();
  }

  function checkedOne(p: Provider, query: PeriodQuery, id: string, raw: unknown) {
    if (raw === undefined) return blank(id, "unknown", p.descriptor.id, now());
    const result = fitted(p.metrics.get(id) as HistoryMetric, raw, query, p.descriptor.id);
    if (result) return result;
    p.stats.misfits += 1;
    return blank(id, "unknown", p.descriptor.id, now());
  }

  function checked(p: Provider, query: PeriodQuery, byId: ReadonlyMap<string, unknown>): Results {
    return query.metrics.map((id) => checkedOne(p, query, id, byId.get(id)));
  }

  function answered(p: Provider, key: string, flight: Flight, query: PeriodQuery, raw: unknown) {
    if (!current(p, flight)) {
      p.stats.discarded += 1;
      return;
    }
    const byId = answersById(raw);
    if (!byId) return failed(p, key, flight, query, "invalid");
    const results = checked(p, query, byId);
    p.wait = 0;
    p.waitUntil = 0;
    p.kept.set(key, { metrics: new Set(query.metrics), results });
    finish(p, key, flight, results);
  }

  function call(p: Provider, key: string, query: PeriodQuery, flight: Flight) {
    flight.started = true;
    p.running += 1;
    p.stats.calls += 1;
    follow(p);
    const began = now();
    flight.stopTimer = env.timers.set(callTimeout, () => failed(p, key, flight, query, "timedOut"));
    const timed = (raw: unknown) => {
      p.latencies = [...p.latencies.slice(-99), now() - began];
      answered(p, key, flight, query, raw);
    };
    try {
      Promise.resolve(p.descriptor.resolve(query, flight.controller.signal)).then(timed, () =>
        failed(p, key, flight, query, "rejected"),
      );
    } catch {
      failed(p, key, flight, query, "thrown");
    }
  }

  function flown(p: Provider, key: string, query: PeriodQuery): Flight {
    const flight: Flight = {
      controller: new AbortController(),
      waiting: new Set(),
      generation: p.generation,
      start: () => call(p, key, query, flight),
      started: false,
      finished: false,
      stopTimer: () => {},
    };
    p.flying.set(key, flight);
    const left = () => finish(p, key, flight, blanks(p, query.metrics, "unknown"));
    flight.controller.signal.addEventListener("abort", left);
    if (p.running < IN_FLIGHT) flight.start();
    else p.queued.push(flight.start);
    return flight;
  }

  // A consumer that stops waiting leaves the call; the last one to leave aborts it.
  function joined(p: Provider, key: string, query: PeriodQuery, signal?: AbortSignal) {
    if (signal?.aborted) return Promise.resolve(blanks(p, query.metrics, "unknown"));
    const flight = p.flying.get(key) ?? flown(p, key, query);
    return new Promise<Results>((resolve) => {
      const done = (results: Results) => {
        signal?.removeEventListener("abort", quit);
        resolve(results);
      };
      const quit = () => {
        flight.waiting.delete(done);
        if (flight.waiting.size === 0) flight.controller.abort();
        resolve(blanks(p, query.metrics, "unknown"));
      };
      flight.waiting.add(done);
      signal?.addEventListener("abort", quit, { once: true });
    });
  }

  function resultsOf(p: Provider, query: PeriodQuery, signal?: AbortSignal): Promise<Results> {
    if (p.waitUntil > now()) return Promise.resolve(blanks(p, query.metrics, "error"));
    const key = keyOf(query);
    const kept = p.kept.get(key);
    if (!kept) {
      p.stats.misses += 1;
      return joined(p, key, query, signal);
    }
    p.stats.hits += 1;
    return Promise.resolve(kept.results);
  }

  async function fromProvider(p: Provider, ask: PeriodAsk, signal?: AbortSignal) {
    const { query, unavailable } = normalized(p, ask);
    const off = blanks(p, unavailable, "unavailable");
    p.stats.queries += 1;
    p.stats.metricsAsked += query.metrics.length + off.length;
    const results = query.metrics.length ? await resultsOf(p, query, signal) : [];
    return {
      provider: p.descriptor.id,
      results: [...results, ...off].sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  function chosen(ask: PeriodAsk): Provider[] {
    const all = [...providers.values()];
    const wanted = ask.providers
      ? all.filter((p) => ask.providers?.includes(p.descriptor.id))
      : all;
    return wanted.filter((p) => !ask.metrics || asked(p, ask).length > 0);
  }

  function undeclared(ask: PeriodAsk, among: readonly Provider[]): Results {
    const unknown = (id: string) => !among.some((p) => p.metrics.has(id));
    const ids = [...new Set(ask.metrics ?? [])].filter(unknown).sort();
    return ids.map((id) => blank(id, "unavailable", "", now()));
  }

  function heard(p: Provider, change: HistoryChange | undefined) {
    if (providers.get(p.descriptor.id) !== p) return;
    const named = change?.metrics;
    if (fitsNotice(p, named)) forget(p, named);
    else p.stats.ignoredNotices += 1;
  }

  function forget(p: Provider, named: readonly string[] | undefined) {
    const touched = (kept: Kept) => !named || named.some((m) => kept.metrics.has(m));
    for (const [key, kept] of [...p.kept]) if (touched(kept)) p.kept.delete(key);
  }

  // A provider's change notices are heard from its first call until it leaves.
  function follow(p: Provider) {
    if (p.notices || !p.descriptor.subscribe) return;
    try {
      p.notices = p.descriptor.subscribe((change) => heard(p, change));
    } catch {
      p.stats.ignoredNotices += 1;
      p.notices = () => {};
    }
  }

  // Ends what a provider's calls carry: they are aborted, and a late answer counts for nothing.
  function cancel(p: Provider) {
    p.generation += 1;
    for (const flight of [...p.flying.values()]) flight.controller.abort();
    p.kept.clear();
  }

  function drop(id: string) {
    const p = providers.get(id);
    if (!p) return;
    providers.delete(id);
    cancel(p);
    p.notices?.();
  }

  function add(descriptor: HistoryProviderDescriptor) {
    drop(descriptor.id);
    providers.set(descriptor.id, {
      descriptor,
      metrics: declared(descriptor),
      queued: [],
      kept: new Map(),
      flying: new Map(),
      stats: newStats(),
      generation: 0,
      wait: 0,
      waitUntil: 0,
      running: 0,
      latencies: [],
    });
  }

  function moved(descriptor: HistoryProviderDescriptor, present: boolean) {
    if (present) add(descriptor);
    else if (providers.get(descriptor.id)?.descriptor === descriptor) drop(descriptor.id);
  }

  const stopRegistry = registry.subscribe((entry, present) => {
    if (entry.kind === "historyProvider" && !ended)
      moved(entry.descriptor as HistoryProviderDescriptor, present);
  });
  for (const d of registry.list<HistoryProviderDescriptor>("historyProvider")) add(d);

  let accountKey = account?.current();
  const stopAccount = account?.subscribe(() => {
    const next = account.current();
    if (next === accountKey) return;
    accountKey = next;
    for (const p of providers.values()) cancel(p);
  });

  const diagnosticsOf = (p: Provider): PeriodDiagnostics => ({
    id: p.descriptor.id,
    metrics: p.metrics.size,
    status: p.waitUntil > now() ? "waiting" : "registered",
    ...p.stats,
    failures: { ...p.stats.failures },
    ...(p.latencies.length && { medianLatency: medianOf(p.latencies) }),
    ...(p.latencies.length && { lastLatency: p.latencies.at(-1) }),
  });

  return {
    async query(ask, signal) {
      const among = chosen(ask);
      const asked = await Promise.all(among.map((p) => fromProvider(p, ask, signal)));
      return { providers: asked, undeclared: undeclared(ask, among) };
    },
    providers: () => registry.list<HistoryProviderDescriptor>("historyProvider"),
    diagnostics: () => [...providers.values()].map(diagnosticsOf),
    teardown() {
      if (ended) return;
      ended = true;
      stopRegistry();
      stopAccount?.();
      for (const id of [...providers.keys()]) drop(id);
    },
  };
}
