// The data broker: asks the data providers for the cells the core's consumers read, in one call per
// provider in one ask, and keeps the answers per cell until something invalidates them.
import type {
  DataChange,
  DataEnvelope,
  DataProviderDescriptor,
  DataQuery,
  FieldDescriptor,
} from "@deck-shelves/api";
import { type CellState, type FieldType, type FieldValue, OPERATORS } from "@santojon/resolver";
import type { AccountPort, EnvironmentPort } from "../ports";
import type { Registry } from "../registry/registry";
import { engineType, fitValue } from "./catalog";
import { createPeriodQueries, type PeriodQueries } from "./periods";

export type Scope = "game" | "device";

export interface CellQuery {
  readonly scope: Scope;
  readonly entities: readonly string[];
  readonly fields: readonly string[];
}

export interface CellRead {
  readonly state: CellState;
  readonly value?: FieldValue;
  /** When a known value turns stale. */
  readonly expires?: number;
}

export type Completeness = "loading" | "partial" | "complete";

export interface Provenance {
  readonly provider: string;
  readonly revision: number;
  /** When its cells were last answered. */
  readonly readAt?: number;
}

export interface BrokerSnapshot {
  /** By field id, then entity id. */
  readonly cells: ReadonlyMap<string, ReadonlyMap<string, CellRead>>;
  readonly completeness: Completeness;
  readonly provenance: readonly Provenance[];
}

export interface CatalogField {
  readonly descriptor: FieldDescriptor;
  readonly type: FieldType;
  readonly provider: string;
}

export type CellChange = { readonly field: string; readonly entity: string };

export interface ProviderDiagnostics {
  readonly id: string;
  readonly fields: number;
  readonly status: "registered" | "waiting" | "refused";
  readonly reason?: string;
  readonly calls: number;
  readonly cellsAsked: number;
  readonly medianLatency?: number;
  readonly lastLatency?: number;
  readonly hits: number;
  readonly misses: number;
  readonly failures: Readonly<Record<FailureKind, number>>;
  readonly discarded: number;
  readonly misfits: number;
  readonly ignoredNotices: number;
}

export interface Broker {
  snapshot(query: CellQuery, signal?: AbortSignal): Promise<BrokerSnapshot>;
  subscribe(query: CellQuery, listener: (changed: readonly CellChange[]) => void): () => void;
  /** Every field in the catalog, by id. */
  fields(): ReadonlyMap<string, CatalogField>;
  /** The fields offered for one use, each with the operators the Engine offers for its type. */
  catalog(
    use: "filter" | "sort" | "widget",
  ): readonly (CatalogField & { operators: readonly string[] })[];
  /** Keeps a provider's cells loading, with no call, until released. */
  hold(provider: string): void;
  release(provider: string): void;
  /** What a change notice does, for the core's own providers and ports. */
  invalidate(provider: string, change?: DataChange): void;
  suspend(): void;
  resume(): void;
  diagnostics(): readonly ProviderDiagnostics[];
  /** What the history providers answer about a period. */
  readonly periods: PeriodQueries;
  teardown(): void;
}

export interface BrokerOptions {
  readonly registry: Registry;
  readonly environment: EnvironmentPort;
  readonly account?: AccountPort;
  /** What a query tells a provider of the account, in place of the account itself. */
  readonly providerAccount?: (provider: string) => Promise<unknown>;
  readonly callTimeout?: number;
  readonly cacheSize?: number;
}

type FailureKind = "rejected" | "thrown" | "timedOut" | "invalid";

const IN_FLIGHT = 2;
const EMPTY_STATS = {
  calls: 0,
  cellsAsked: 0,
  hits: 0,
  misses: 0,
  failures: { rejected: 0, thrown: 0, timedOut: 0, invalid: 0 },
  discarded: 0,
  misfits: 0,
  ignoredNotices: 0,
};
const FIRST_WAIT = 1_000;
const LONGEST_WAIT = 300_000;

interface Stored {
  value?: FieldValue;
  state: "known" | "unknown" | "error" | "offline";
  at: number;
  expires?: number;
  stale: boolean;
}

interface Call {
  readonly keys: ReadonlySet<string>;
  readonly controller: AbortController;
  /** Carries the account, so an account change cancels it. */
  readonly dependent: boolean;
  readonly consumers: Set<Waiting>;
  complete: boolean;
  running: boolean;
}

/** The cells a consumer reads, as sets. */
interface Reader {
  readonly fields: ReadonlySet<string>;
  readonly entities: ReadonlySet<string>;
}

interface Subscription extends Reader {
  readonly query: CellQuery;
  readonly listener: (changed: CellChange[]) => void;
}

interface Waiting {
  readonly query: CellQuery;
  readonly reader: Reader;
  readonly signal?: AbortSignal;
  readonly calls: Set<Call>;
  partial: boolean;
  settle(): void;
}

interface ProviderState {
  descriptor: DataProviderDescriptor;
  revision: number;
  waitUntil: number;
  wait: number;
  readAt?: number;
  inFlight: Call[];
  queued: (() => void)[];
  notices?: () => void;
  latencies: number[];
  stats: {
    calls: number;
    cellsAsked: number;
    hits: number;
    misses: number;
    failures: Record<FailureKind, number>;
    discarded: number;
    misfits: number;
    ignoredNotices: number;
  };
}

// A query that carries the account carries the provider's own value for it, when there is a way
// to derive one, so no two providers are told the same thing.
function resolveFor(
  descriptor: DataProviderDescriptor,
  query: DataQuery,
  signal: AbortSignal,
  providerAccount?: (provider: string) => Promise<unknown>,
): unknown {
  if (query.account === null || !providerAccount) return descriptor.resolve(query, signal);
  return providerAccount(descriptor.id).then((account) =>
    descriptor.resolve({ ...query, account }, signal),
  );
}

const keyOf = (provider: string, account: string, entity: string, field: string) =>
  `${provider}\u0000${account}\u0000${entity}\u0000${field}`;
const providerOf = (field: string) => field.slice(0, Math.max(0, field.indexOf(".")));
const readerOf = (query: CellQuery): Reader => ({
  fields: new Set(query.fields),
  entities: new Set(query.entities),
});
const reads = (reader: Reader, field: string, entity: string) =>
  reader.fields.has(field) && reader.entities.has(entity);
const consumersOf = (state: ProviderState) => state.inFlight.flatMap((call) => [...call.consumers]);
const keysOf = (state: ProviderState) => state.inFlight.map((call) => call.keys);

const sameStored = (a: Stored | undefined, b: Stored) =>
  a !== undefined &&
  a.state === b.state &&
  a.stale === b.stale &&
  JSON.stringify(a.value) === JSON.stringify(b.value);

function tell(sub: Subscription, all: readonly CellChange[]) {
  const mine = all.filter((c) => reads(sub, c.field, c.entity));
  if (mine.length) sub.listener(mine);
}

const expired = (stored: Stored, at: number) =>
  stored.expires !== undefined && stored.expires <= at;
// The cache cannot answer a cell that is stale, past its age or failed.
const outdated = (stored: Stored, at: number) =>
  stored.stale || stored.state === "error" || expired(stored, at);
const unanswered = (stored: Stored | undefined, at: number) =>
  !stored || (stored.value === undefined && outdated(stored, at));
const asked = (state: ProviderState, key: string) => state.inFlight.some((c) => c.keys.has(key));

function readKnown(stored: Stored, at: number): CellRead {
  const value = stored.value as FieldValue;
  const fresh = !stored.stale && !expired(stored, at);
  return fresh
    ? { state: "known", value, expires: stored.expires }
    : { state: "stale", value, expires: stored.expires };
}

function readStored(stored: Stored, at: number): CellRead {
  if (stored.state === "known") return readKnown(stored, at);
  if (stored.state === "error" && stored.value !== undefined)
    return { state: "stale", value: stored.value };
  return { state: stored.state };
}

function readsKey(reader: Reader, key: string) {
  const [, , entity = "", field = ""] = key.split("\u0000");
  return reads(reader, field, entity);
}

function asksFor(call: Call, reader: Reader, cache: ReadonlyMap<string, Stored>, at: number) {
  for (const key of call.keys)
    if (unanswered(cache.get(key), at) && readsKey(reader, key)) return true;
  return false;
}

// A cell can go when no call in flight carries it and no reader reads it.
function unread(readers: readonly Reader[], flying: readonly ReadonlySet<string>[]) {
  return (key: string) => {
    if (flying.some((keys) => keys.has(key))) return false;
    return !readers.some((reader) => readsKey(reader, key));
  };
}

/** Up to `count` keys `free` lets go, the least recently read first. */
function oldest(cache: ReadonlyMap<string, Stored>, count: number, free: (key: string) => boolean) {
  const gone: string[] = [];
  for (const key of cache.keys()) {
    if (gone.length === count) return gone;
    if (free(key)) gone.push(key);
  }
  return gone;
}
const foreign = (descriptor: DataProviderDescriptor, change: DataChange) => {
  const own = new Set(descriptor.fields.map((f) => f.id));
  return change.fields?.some((f) => !own.has(f)) === true;
};
const isEnvelope = (value: unknown): value is DataEnvelope =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as DataEnvelope).cells === "object" &&
  (value as DataEnvelope).cells !== null &&
  typeof (value as DataEnvelope).complete === "boolean";

export function createBroker(options: BrokerOptions): Broker {
  const { registry, environment: env, account } = options;
  const callTimeout = options.callTimeout ?? 10_000;
  const cacheSize = options.cacheSize ?? 50_000;
  const now = () => env.clock.now();
  const providers = new Map<string, ProviderState>();
  const fields = new Map<string, CatalogField>();
  const cache = new Map<string, Stored>();
  // How many cells the cache keeps of each provider.
  const kept = new Map<string, number>();
  const held = new Set<string>();
  // Kept past a provider leaving, so registering again starts a new revision.
  const revisions = new Map<string, number>();
  const pending: Waiting[] = [];
  const subscriptions = new Set<Subscription>();
  const changed = new Map<string, CellChange>();
  const notices = new Map<string, DataChange[]>();
  let flushTimer: (() => void) | undefined;
  let noticeTimer: (() => void) | undefined;
  let accountKey = account?.current() ?? "";
  let suspended = false;
  let ended = false;
  const periods = createPeriodQueries({
    registry,
    environment: env,
    account,
    callTimeout: options.callTimeout,
  });

  const accountFor = (field: CatalogField) => (field.descriptor.dependsOnAccount ? accountKey : "");
  const cellKey = (field: CatalogField, entity: string) =>
    keyOf(field.provider, accountFor(field), entity, field.descriptor.id);

  function schedule() {
    if (flushTimer || ended) return;
    flushTimer = env.timers.set(0, () => {
      flushTimer = undefined;
      flush();
    });
  }

  function scheduleNotices() {
    if (noticeTimer || ended) return;
    noticeTimer = env.timers.set(0, () => {
      noticeTimer = undefined;
      applyNotices();
      notify();
    });
  }

  function markChanged(field: string, entity: string) {
    changed.set(`${field}\u0000${entity}`, { field, entity });
  }

  function notify() {
    if (changed.size === 0) return;
    const all = [...changed.values()];
    changed.clear();
    for (const sub of [...subscriptions]) tell(sub, all);
  }

  function count(key: string, by: number) {
    const id = key.slice(0, key.indexOf("\u0000"));
    kept.set(id, (kept.get(id) ?? 0) + by);
  }

  function forget(key: string) {
    if (cache.delete(key)) count(key, -1);
  }

  function store(key: string, field: string, entity: string, next: Stored) {
    const earlier = cache.get(key);
    cache.delete(key);
    cache.set(key, next);
    if (!earlier) count(key, 1);
    if (!sameStored(earlier, next)) markChanged(field, entity);
  }

  // The subscribers and the consumers still waiting for a snapshot.
  function readers(): Reader[] {
    const waiting = new Set([...pending, ...[...providers.values()].flatMap(consumersOf)]);
    return [...subscriptions, ...[...waiting].map((w) => w.reader)];
  }

  // Once per answer, after its consumers read it: past the cap go the least recently read cells
  // nobody reads, and a cell someone reads stays even past it.
  function trim() {
    const over = cache.size - cacheSize;
    if (over <= 0) return;
    const free = unread(readers(), [...providers.values()].flatMap(keysOf));
    for (const key of oldest(cache, over, free)) forget(key);
  }

  // A call asking again a cell the cache answers leaves it as it was until its answer.
  function loading(state: ProviderState, provider: string, key: string) {
    const stored = cache.get(key);
    return held.has(provider) || !stored || (unanswered(stored, now()) && asked(state, key));
  }

  function read(field: CatalogField, entity: string): CellRead {
    const state = providers.get(field.provider);
    if (!state) return { state: "absent" };
    const key = cellKey(field, entity);
    if (loading(state, field.provider, key)) return { state: "loading" };
    const stored = cache.get(key) as Stored;
    cache.delete(key);
    cache.set(key, stored);
    return readStored(stored, now());
  }

  // A cell the cache cannot answer: never asked, stale, past its age or failed.
  function needs(field: CatalogField, entity: string): boolean {
    const stored = cache.get(cellKey(field, entity));
    return !stored || outdated(stored, now());
  }

  function settled(w: Waiting): boolean {
    for (const call of w.calls) if (call.consumers.has(w)) return false;
    return true;
  }

  function finish(
    state: ProviderState,
    call: Call,
    how: {
      asked: CatalogField[];
      entities: string[];
      envelope?: DataEnvelope;
      failure?: FailureKind;
    },
  ) {
    if (how.envelope) answer(state, call, how.asked, how.entities, how.envelope);
    else if (how.failure) failure(state, how.asked, how.entities, how.failure);
    release(call);
    notify();
    trim();
    followNotices(state);
  }

  // A cell still loading in a consumer's snapshot holds the consumer until the call asking it
  // ends, even when the consumer's own calls ended first.
  function release(call: Call) {
    const left = [...call.consumers];
    call.consumers.clear();
    for (const w of left.filter((w) => settled(w) && !joinAsking(w))) w.settle();
  }

  function joinAsking(w: Waiting): boolean {
    const at = now();
    const calls = [...providers.values()]
      .flatMap((state) => state.inFlight)
      .filter((call) => asksFor(call, w.reader, cache, at));
    for (const call of calls) {
      call.consumers.add(w);
      w.calls.add(call);
    }
    return calls.length > 0;
  }

  function flush() {
    if (ended) return;
    const taken = pending.splice(0);
    const asks = new Map<
      string,
      { entities: Set<string>; fields: Set<string>; waiting: Waiting[] }
    >();
    for (const w of taken) {
      if (w.signal?.aborted) {
        w.settle();
        continue;
      }
      for (const fieldId of new Set(w.query.fields)) {
        const field = fields.get(fieldId);
        if (!field || field.descriptor.scope !== w.query.scope) continue;
        const state = providers.get(field.provider);
        if (!state || held.has(field.provider) || suspended) continue;
        for (const entity of new Set(w.query.entities)) {
          const key = cellKey(field, entity);
          const flying = state.inFlight.find((c) => c.keys.has(key));
          if (flying) {
            flying.consumers.add(w);
            w.calls.add(flying);
            continue;
          }
          if (!needs(field, entity)) {
            state.stats.hits += 1;
            continue;
          }
          state.stats.misses += 1;
          let ask = asks.get(field.provider);
          if (!ask) {
            ask = { entities: new Set(), fields: new Set(), waiting: [] };
            asks.set(field.provider, ask);
          }
          ask.entities.add(entity);
          ask.fields.add(fieldId);
          if (!ask.waiting.includes(w)) ask.waiting.push(w);
        }
      }
    }
    for (const [provider, ask] of asks) {
      const state = providers.get(provider);
      if (!state) continue;
      if (state.waitUntil > now()) {
        for (const fieldId of ask.fields) {
          const field = fields.get(fieldId) as CatalogField;
          for (const entity of ask.entities) failCell(field, entity);
        }
        continue;
      }
      const scope = taken.find((w) => ask.waiting.includes(w))?.query.scope ?? "game";
      askProvider(state, scope, [...ask.entities].sort(), [...ask.fields].sort(), ask.waiting);
    }
    for (const w of taken) if (settled(w)) w.settle();
    notify();
    trim();
  }

  function failCell(field: CatalogField, entity: string) {
    const key = cellKey(field, entity);
    const stored = cache.get(key);
    store(key, field.descriptor.id, entity, {
      value: stored?.value,
      state: "error",
      at: stored?.at ?? now(),
      stale: true,
    });
  }

  function askProvider(
    state: ProviderState,
    scope: Scope,
    entities: string[],
    fieldIds: string[],
    waiting: Waiting[],
  ) {
    const asked = fieldIds.map((id) => fields.get(id) as CatalogField);
    const dependent = asked.some((f) => f.descriptor.dependsOnAccount);
    const keys = new Set(asked.flatMap((f) => entities.map((e) => cellKey(f, e))));
    const controller = new AbortController();
    const query = {
      scope,
      entities,
      fields: fieldIds,
      account: dependent ? (account?.current() ?? null) : null,
      revision: state.revision,
    };
    const call: Call = {
      keys,
      controller,
      dependent,
      consumers: new Set(waiting),
      complete: true,
      running: false,
    };
    let answered = false;
    let stopTimer = () => {};
    // Ends the call once: with an answer, a failure, or nothing when it no longer counts.
    const end = (outcome?: { envelope?: DataEnvelope; failure?: FailureKind }) => {
      if (answered) return;
      answered = true;
      stopTimer();
      state.inFlight = state.inFlight.filter((c) => c !== call);
      state.queued.shift()?.();
      finish(state, call, { asked, entities, ...outcome });
    };
    const late = () => {
      state.stats.discarded += 1;
    };
    controller.signal.addEventListener("abort", () => end());
    const start = () => {
      if (controller.signal.aborted) return;
      call.running = true;
      state.stats.calls += 1;
      state.stats.cellsAsked += keys.size;
      const began = now();
      stopTimer = env.timers.set(callTimeout, () => {
        end({ failure: "timedOut" });
        controller.abort();
      });
      const current = () => !answered && providers.get(state.descriptor.id) === state;
      let result: unknown;
      try {
        result = resolveFor(state.descriptor, query, controller.signal, options.providerAccount);
      } catch {
        end({ failure: "thrown" });
        return;
      }
      Promise.resolve(result).then(
        (envelope) => {
          if (!current()) return late();
          state.latencies = [...state.latencies.slice(-99), now() - began];
          end(isEnvelope(envelope) ? { envelope } : { failure: "invalid" });
        },
        () => (current() ? end({ failure: "rejected" }) : late()),
      );
    };
    for (const w of waiting) w.calls.add(call);
    state.inFlight.push(call);
    if (state.inFlight.filter((c) => c.running).length < IN_FLIGHT) start();
    else state.queued.push(start);
  }

  function answer(
    state: ProviderState,
    call: Call,
    asked: CatalogField[],
    entities: string[],
    envelope: DataEnvelope,
  ) {
    const at = now();
    state.wait = 0;
    state.waitUntil = 0;
    state.readAt = at;
    call.complete = envelope.complete;
    for (const field of asked) {
      for (const entity of entities) {
        const cell = envelope.cells[entity]?.[field.descriptor.id];
        let next: Stored;
        if (cell?.known === true) {
          const value = fitValue(field.descriptor, cell.value);
          if (value === undefined) state.stats.misfits += 1;
          const maxAge = field.descriptor.maxAge;
          next =
            value === undefined
              ? { state: "unknown", at, stale: false }
              : {
                  value,
                  state: "known",
                  at,
                  stale: false,
                  ...(typeof maxAge === "number" ? { expires: at + maxAge * 1000 } : {}),
                };
        } else {
          if (!cell) call.complete = false;
          next = { state: envelope.offline ? "offline" : "unknown", at, stale: false };
        }
        store(cellKey(field, entity), field.descriptor.id, entity, next);
      }
    }
    for (const w of call.consumers) if (!call.complete) w.partial = true;
  }

  function failure(
    state: ProviderState,
    asked: CatalogField[],
    entities: string[],
    kind: FailureKind,
  ) {
    state.stats.failures[kind] += 1;
    state.wait = state.wait ? Math.min(state.wait * 2, LONGEST_WAIT) : FIRST_WAIT;
    state.waitUntil = now() + state.wait;
    for (const field of asked) for (const entity of entities) failCell(field, entity);
  }

  // A held provider's fields read loading even where the query names no entity yet.
  const heldIn = (query: CellQuery) =>
    query.fields.some((id) => held.has(fields.get(id)?.provider ?? ""));

  function snapshotOf(query: CellQuery, partial: boolean): BrokerSnapshot {
    const cells = new Map<string, Map<string, CellRead>>();
    let loading = heldIn(query);
    const seen = new Set<string>();
    for (const fieldId of new Set(query.fields)) {
      const field = fields.get(fieldId);
      const row = new Map<string, CellRead>();
      for (const entity of new Set(query.entities)) {
        const cell: CellRead =
          field && field.descriptor.scope === query.scope
            ? read(field, entity)
            : { state: field ? "unknown" : "absent" };
        if (cell.state === "loading") loading = true;
        row.set(entity, cell);
      }
      cells.set(fieldId, row);
      if (field) seen.add(field.provider);
    }
    const provenance = [...seen].flatMap((id) => {
      const state = providers.get(id);
      return state ? [{ provider: id, revision: state.revision, readAt: state.readAt }] : [];
    });
    return {
      cells,
      completeness: loading ? "loading" : partial ? "partial" : "complete",
      provenance,
    };
  }

  function dropProvider(id: string) {
    const state = providers.get(id);
    if (!state) return;
    providers.delete(id);
    for (const call of [...state.inFlight]) call.controller.abort();
    state.notices?.();
    for (const [fieldId, field] of [...fields]) if (field.provider === id) fields.delete(fieldId);
    for (const key of [...cache.keys()]) {
      if (key.startsWith(`${id}\u0000`)) {
        const [, , entity, field] = key.split("\u0000");
        forget(key);
        markChanged(field as string, entity as string);
      }
    }
  }

  function addProvider(descriptor: DataProviderDescriptor) {
    dropProvider(descriptor.id);
    const earlier = revisions.get(descriptor.id) ?? 0;
    const state: ProviderState = {
      descriptor,
      revision: earlier + 1,
      waitUntil: 0,
      wait: 0,
      inFlight: [],
      queued: [],
      latencies: [],
      stats: { ...EMPTY_STATS, failures: { ...EMPTY_STATS.failures } },
    };
    revisions.set(descriptor.id, state.revision);
    providers.set(descriptor.id, state);
    for (const field of descriptor.fields) {
      fields.set(field.id, { descriptor: field, type: engineType(field), provider: descriptor.id });
    }
    followNotices(state);
  }

  // A provider's change notices are heard while a consumer subscribes to one of its fields, and
  // while the cache keeps cells of it, so no kept cell outlives a change it was not told of.
  const wants = (id: string) =>
    [...subscriptions].some((s) => s.query.fields.some((f) => providerOf(f) === id)) ||
    (kept.get(id) ?? 0) > 0;

  function note(id: string, change: DataChange) {
    notices.set(id, [...(notices.get(id) ?? []), change]);
    scheduleNotices();
  }

  // A notice that names a field of another provider is counted and dropped.
  function noticed(state: ProviderState, change: DataChange) {
    const id = state.descriptor.id;
    if (providers.get(id) !== state) return;
    if (foreign(state.descriptor, change)) state.stats.ignoredNotices += 1;
    else note(id, change);
  }

  function hear(state: ProviderState) {
    if (state.notices) return;
    try {
      state.notices = state.descriptor.subscribe?.((change) => noticed(state, change ?? {}));
    } catch {
      state.stats.ignoredNotices += 1;
    }
  }

  function followNotices(state: ProviderState) {
    if (wants(state.descriptor.id)) hear(state);
    else {
      state.notices?.();
      state.notices = undefined;
    }
  }

  function applyNotices() {
    for (const [id, list] of notices) {
      const state = providers.get(id);
      if (!state) continue;
      state.revision += 1;
      revisions.set(id, state.revision);
      const all = list.some((c) => !c.fields)
        ? undefined
        : new Set(list.flatMap((c) => c.fields ?? []));
      const anyEntity = list.some((c) => !c.entities);
      const entities = new Set(list.flatMap((c) => c.entities ?? []));
      for (const [key, stored] of cache) {
        const [provider, , entity, field] = key.split("\u0000") as [string, string, string, string];
        if (provider !== id) continue;
        if (all && !all.has(field)) continue;
        if (!anyEntity && !entities.has(entity)) continue;
        if (!stored.stale) {
          stored.stale = true;
          markChanged(field, entity);
        }
      }
    }
    notices.clear();
  }

  registry.subscribe((entry, present) => {
    if (entry.kind !== "dataProvider" || ended) return;
    if (present) addProvider(entry.descriptor as DataProviderDescriptor);
    else if (providers.get(entry.descriptor.id)?.descriptor === entry.descriptor)
      dropProvider(entry.descriptor.id);
    scheduleNotices();
  });
  for (const d of registry.list<DataProviderDescriptor>("dataProvider")) addProvider(d);

  const stopAccount = account?.subscribe(() => {
    const next = account.current() ?? "";
    if (next === accountKey) return;
    for (const state of providers.values()) {
      for (const call of [...state.inFlight]) if (call.dependent) call.controller.abort();
    }
    for (const key of [...cache.keys()]) {
      const [, owner, entity, field] = key.split("\u0000") as [string, string, string, string];
      if (owner !== "") {
        forget(key);
        markChanged(field, entity);
      }
    }
    accountKey = next;
    scheduleNotices();
  });

  return {
    snapshot(query, signal) {
      if (ended) return Promise.resolve(snapshotOf(query, false));
      return new Promise((resolve) => {
        const w: Waiting = {
          query,
          reader: readerOf(query),
          signal,
          calls: new Set(),
          partial: false,
          settle: () => {
            signal?.removeEventListener("abort", onAbort);
            const i = pending.indexOf(w);
            if (i >= 0) pending.splice(i, 1);
            resolve(snapshotOf(query, w.partial));
          },
        };
        const onAbort = () => {
          for (const call of w.calls) {
            call.consumers.delete(w);
            if (call.consumers.size === 0) call.controller.abort();
          }
          w.calls.clear();
          w.settle();
        };
        signal?.addEventListener("abort", onAbort);
        pending.push(w);
        schedule();
      });
    },
    subscribe(query, listener) {
      const sub: Subscription = {
        query,
        ...readerOf(query),
        listener: (c: CellChange[]) => listener(c),
      };
      subscriptions.add(sub);
      for (const state of providers.values()) followNotices(state);
      return () => {
        if (!subscriptions.delete(sub)) return;
        for (const state of providers.values()) followNotices(state);
      };
    },
    fields: () => fields,
    catalog: (use) =>
      [...fields.values()]
        .filter((f) => f.descriptor.uses.includes(use))
        .map((f) => ({ ...f, operators: [...OPERATORS[f.type.kind], "isKnown", "isUnknown"] })),
    hold(provider) {
      held.add(provider);
    },
    release(provider) {
      if (!held.delete(provider)) return;
      for (const field of fields.values()) {
        if (field.provider !== provider) continue;
        for (const sub of subscriptions) {
          if (!sub.query.fields.includes(field.descriptor.id)) continue;
          for (const entity of sub.query.entities) markChanged(field.descriptor.id, entity);
        }
      }
      scheduleNotices();
    },
    invalidate(provider, change = {}) {
      if (providers.has(provider)) note(provider, change);
    },
    suspend() {
      suspended = true;
      for (const state of providers.values()) {
        for (const call of [...state.inFlight]) call.controller.abort();
      }
    },
    resume() {
      suspended = false;
      const at = now();
      for (const [key, stored] of cache) {
        const [, , entity, field] = key.split("\u0000") as [string, string, string, string];
        const device = fields.get(field)?.descriptor.scope === "device";
        const expired = stored.expires !== undefined && stored.expires <= at;
        if ((device || expired) && !stored.stale) {
          stored.stale = true;
          markChanged(field, entity);
        }
      }
      scheduleNotices();
    },
    diagnostics() {
      const refused = registry
        .refusals()
        .filter((r) => r.kind === "dataProvider")
        .map((r) => ({
          ...EMPTY_STATS,
          id: r.id,
          fields: 0,
          status: "refused" as const,
          reason: r.reason,
        }));
      const live = [...providers.values()].map((s): ProviderDiagnostics => {
        const sorted = [...s.latencies].sort((a, b) => a - b);
        const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : undefined;
        return {
          id: s.descriptor.id,
          fields: s.descriptor.fields.length,
          status: s.waitUntil > now() ? "waiting" : "registered",
          ...s.stats,
          failures: { ...s.stats.failures },
          ...(median === undefined ? {} : { medianLatency: median }),
          ...(s.latencies.length ? { lastLatency: s.latencies.at(-1) } : {}),
        };
      });
      return [...live, ...refused];
    },
    periods,
    teardown() {
      if (ended) return;
      ended = true;
      periods.teardown();
      flushTimer?.();
      noticeTimer?.();
      stopAccount?.();
      for (const state of providers.values()) {
        for (const call of [...state.inFlight]) call.controller.abort();
        state.notices?.();
      }
      for (const w of pending.splice(0)) w.settle();
      subscriptions.clear();
      cache.clear();
      kept.clear();
    },
  };
}
