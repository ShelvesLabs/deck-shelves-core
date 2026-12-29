// The data broker: asks the data providers for the cells the core's consumers read, in one call per
// provider in one ask, and keeps the answers per cell until something invalidates them.
import type {
  DataCell,
  DataChange,
  DataEnvelope,
  DataProviderDescriptor,
  DataQuery,
  FieldDescriptor,
} from "@deck-shelves/api";
import { type FieldType, OPERATORS } from "@santojon/resolver";
import type { AccountPort, EnvironmentPort } from "../ports";
import type { Registry } from "../registry/registry";
import { engineType, fitValue } from "./catalog";
import {
  type Answer,
  type CellRead,
  type Column,
  createCells,
  type EntityList,
  LOADING,
  type Row,
  readAnswer,
  sameRead,
  unanswered,
} from "./cells";
import { createPeriodQueries, type PeriodQueries } from "./periods";

export type Scope = "game" | "device";

export interface CellQuery {
  readonly scope: Scope;
  readonly entities: readonly string[];
  readonly fields: readonly string[];
}

export type { CellRead };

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

interface Call {
  /** It asks every entity of every column. */
  readonly columns: ReadonlySet<Column>;
  readonly entities: ReadonlySet<string>;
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
  readonly list: EntityList;
  readonly signal?: AbortSignal;
  readonly calls: Set<Call>;
  partial: boolean;
  settle(): void;
}

/** What a provider is asked next: the cells its consumers miss. */
interface Ask {
  readonly scope: Scope;
  readonly entities: Set<string>;
  readonly fields: Set<string>;
  readonly waiting: Set<Waiting>;
}

interface FieldRead {
  readonly cells: Row["cells"];
  readonly loading: boolean;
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

const providerOf = (field: string) => field.slice(0, Math.max(0, field.indexOf(".")));
const readerOf = (query: CellQuery): Reader => ({
  fields: new Set(query.fields),
  entities: new Set(query.entities),
});
const reads = (reader: Reader, field: string, entity: string) =>
  reader.fields.has(field) && reader.entities.has(entity);
const consumersOf = (state: ProviderState) => state.inFlight.flatMap((call) => [...call.consumers]);
const carries = (call: Call, column: Column, entity: string) =>
  call.columns.has(column) && call.entities.has(entity);
const asked = (state: ProviderState, column: Column, entity: string) =>
  state.inFlight.some((call) => carries(call, column, entity));

function tell(sub: Subscription, all: readonly CellChange[]) {
  const mine = all.filter((c) => reads(sub, c.field, c.entity));
  if (mine.length) sub.listener(mine);
}

function asksFor(call: Call, reader: Reader, at: number) {
  const missing = (column: Column) => (entity: string) =>
    reader.entities.has(entity) && unanswered(column.cells.get(entity), at);
  return [...call.columns].some(
    (column) => reader.fields.has(column.field) && [...call.entities].some(missing(column)),
  );
}

// A cell can go when no call in flight carries it and no reader reads it.
const unread = (readers: readonly Reader[], flying: readonly Call[]) => (column: Column) => {
  const own = readers.filter((reader) => reader.fields.has(column.field));
  return (entity: string) =>
    !flying.some((call) => carries(call, column, entity)) &&
    !own.some((reader) => reader.entities.has(entity));
};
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

const everywhere = (list: EntityList, cell: CellRead): FieldRead => ({
  cells: new Map(list.ids.map((entity) => [entity, cell] as const)),
  loading: cell === LOADING && list.ids.length > 0,
});

// A provider's cell as the cache keeps it; a value that does not fit its field's type is unknown.
function answerOf(
  { descriptor }: CatalogField,
  cell: DataCell | undefined,
  at: number,
  offline: boolean,
): Answer {
  if (cell?.known !== true) return { state: offline ? "offline" : "unknown", at, stale: false };
  const value = fitValue(descriptor, cell.value);
  if (value === undefined) return { state: "unknown", at, stale: false };
  const { maxAge } = descriptor;
  const expires = typeof maxAge === "number" ? { expires: at + maxAge * 1000 } : {};
  return { value, state: "known", at, stale: false, ...expires };
}

const misfit = ({ cell, next }: { cell?: DataCell; next: Answer }) =>
  cell?.known === true && next.state !== "known";

function markPartial(call: Call) {
  if (call.complete) return;
  for (const w of call.consumers) w.partial = true;
}

function addAll<T>(to: Set<T>, more: readonly T[]) {
  for (const one of more) to.add(one);
}

// The entities a call asks that a list has too.
const shared = (call: Call, list: EntityList) =>
  [...call.entities].filter((entity) => list.has.has(entity));

const namedBy = <T>(changes: readonly DataChange[], pick: (c: DataChange) => T[] | undefined) =>
  changes.some((c) => !pick(c)) ? undefined : new Set(changes.flatMap((c) => pick(c) ?? []));

export function createBroker(options: BrokerOptions): Broker {
  const { registry, environment: env, account } = options;
  const callTimeout = options.callTimeout ?? 10_000;
  const cacheSize = options.cacheSize ?? 50_000;
  const now = () => env.clock.now();
  const providers = new Map<string, ProviderState>();
  const fields = new Map<string, CatalogField>();
  const cells = createCells(now);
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
  const columnOf = (field: CatalogField) =>
    cells.column(field.provider, accountFor(field), field.descriptor.id);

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

  function store(field: CatalogField, entity: string, next: Answer) {
    if (cells.put(columnOf(field), entity, next)) markChanged(field.descriptor.id, entity);
  }

  function outdate(column: Column, entity: string) {
    if (cells.outdate(column, entity)) markChanged(column.field, entity);
  }

  // The device's cells and those past their age are asked again on return.
  function outdateOnReturn(column: Column) {
    const device = fields.get(column.field)?.descriptor.scope === "device";
    const old = [...column.cells].filter(([, answer]) => device || cells.expired(answer));
    outdateAll(column, new Map(old).keys());
  }

  // Their cells go, and the readers hear it.
  function dropColumns(columns: readonly Column[]) {
    for (const column of columns) {
      cells.drop(column);
      for (const entity of column.cells.keys()) markChanged(column.field, entity);
    }
  }

  // The subscribers and the consumers still waiting for a snapshot.
  function readers(): Reader[] {
    const waiting = new Set([...pending, ...[...providers.values()].flatMap(consumersOf)]);
    return [...subscriptions, ...[...waiting].map((w) => w.reader)];
  }

  // Once per answer, after its consumers read it: past the cap go the least recently read cells
  // nobody reads, and a cell someone reads stays even past it.
  function trim() {
    const over = cells.size() - cacheSize;
    if (over <= 0) return;
    const flying = [...providers.values()].flatMap((state) => state.inFlight);
    cells.forgetOldest(over, unread(readers(), flying));
  }

  // A cell the cache cannot answer: a call asking it again leaves it as it was until its answer.
  function readWanting(state: ProviderState, column: Column, entity: string, at: number) {
    const answer = column.cells.get(entity);
    if (!answer || (unanswered(answer, at) && asked(state, column, entity))) return LOADING;
    return readAnswer(answer, at);
  }

  function withWanting(state: ProviderState, column: Column, row: Row): FieldRead {
    const at = now();
    const reads = [...row.wanting].map((id) => [id, readWanting(state, column, id, at)] as const);
    const other = reads.filter(([id, cell]) => !sameRead(row.cells.get(id), cell));
    const cells = other.length === 0 ? row.cells : new Map([...row.cells, ...other]);
    return { cells, loading: reads.some(([, cell]) => cell === LOADING) };
  }

  function readColumn(field: CatalogField, list: EntityList): FieldRead {
    const state = providers.get(field.provider);
    if (!state) return everywhere(list, { state: "absent" });
    if (held.has(field.provider)) return everywhere(list, LOADING);
    const column = columnOf(field);
    return withWanting(state, column, cells.row(column, list));
  }

  // What a query reads of one of its fields.
  function readField(query: CellQuery, id: string, list: EntityList): FieldRead {
    const field = fields.get(id);
    if (!field) return everywhere(list, { state: "absent" });
    const read = field.descriptor.scope === query.scope;
    return read ? readColumn(field, list) : everywhere(list, { state: "unknown" });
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
      .filter((call) => asksFor(call, w.reader, at));
    for (const call of calls) join(w, call);
    return calls.length > 0;
  }

  function flush() {
    if (ended) return;
    const taken = pending.splice(0);
    askFor(taken);
    for (const w of taken.filter(settled)) w.settle();
    notify();
    trim();
  }

  function askFor(taken: readonly Waiting[]) {
    const asks = new Map<string, Ask>();
    for (const w of taken) collectAll(w, asks);
    for (const [provider, ask] of asks) send(provider, ask);
  }

  function collectAll(w: Waiting, asks: Map<string, Ask>) {
    if (w.signal?.aborted) return w.settle();
    const read = [...w.reader.fields].flatMap((id) => fields.get(id) ?? []);
    for (const field of read) collect(w, field, asks);
  }

  const stopped = (provider: string) => suspended || held.has(provider);

  // The provider to ask a field of, when it can be asked now.
  function askable(field: CatalogField, scope: Scope): ProviderState | undefined {
    const now = field.descriptor.scope === scope && !stopped(field.provider);
    return now ? providers.get(field.provider) : undefined;
  }

  // Joins the first call already asking each cell the consumer reads of a column; answers those
  // entities.
  function joinFlying(w: Waiting, state: ProviderState, column: Column): ReadonlySet<string> {
    const flying = new Set<string>();
    for (const call of state.inFlight.filter((c) => c.columns.has(column))) {
      const mine = shared(call, w.list).filter((entity) => !flying.has(entity));
      if (mine.length > 0) join(w, call);
      addAll(flying, mine);
    }
    return flying;
  }

  function join(w: Waiting, call: Call) {
    call.consumers.add(w);
    w.calls.add(call);
  }

  function collect(w: Waiting, field: CatalogField, asks: Map<string, Ask>) {
    const state = askable(field, w.query.scope);
    if (!state) return;
    const column = columnOf(field);
    const flying = joinFlying(w, state, column);
    const missing = [...cells.row(column, w.list).wanting].filter((e) => !flying.has(e));
    state.stats.misses += missing.length;
    state.stats.hits += w.list.ids.length - flying.size - missing.length;
    if (missing.length > 0) addAsk(asks, field, w, missing);
  }

  function addAsk(
    asks: Map<string, Ask>,
    field: CatalogField,
    w: Waiting,
    missing: readonly string[],
  ) {
    const ask = asks.get(field.provider) ?? {
      scope: w.query.scope,
      entities: new Set<string>(),
      fields: new Set<string>(),
      waiting: new Set<Waiting>(),
    };
    asks.set(field.provider, ask);
    addAll(ask.entities, missing);
    ask.fields.add(field.descriptor.id);
    ask.waiting.add(w);
  }

  // A provider waiting after a failure is not asked: its cells fail again at once.
  function send(provider: string, ask: Ask) {
    const state = providers.get(provider);
    if (!state) return;
    const entities = [...ask.entities].sort();
    const ids = [...ask.fields].sort();
    if (state.waitUntil <= now()) askProvider(state, ask.scope, entities, ids, [...ask.waiting]);
    else
      failCells(
        ids.map((id) => fields.get(id) as CatalogField),
        entities,
      );
  }

  function failCells(asked: readonly CatalogField[], entities: readonly string[]) {
    for (const field of asked) for (const entity of entities) failCell(field, entity);
  }

  function failCell(field: CatalogField, entity: string) {
    const answer = columnOf(field).cells.get(entity);
    store(field, entity, {
      value: answer?.value,
      state: "error",
      at: answer?.at ?? now(),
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
    const controller = new AbortController();
    const query = {
      scope,
      entities,
      fields: fieldIds,
      account: dependent ? (account?.current() ?? null) : null,
      revision: state.revision,
    };
    const call: Call = {
      columns: new Set(asked.map(columnOf)),
      entities: new Set(entities),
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
      state.stats.cellsAsked += call.columns.size * call.entities.size;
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
    const answered = asked.flatMap((field) =>
      entities.map((entity) => {
        const cell = envelope.cells[entity]?.[field.descriptor.id];
        const next = answerOf(field, cell, at, Boolean(envelope.offline));
        store(field, entity, next);
        return { cell, next };
      }),
    );
    state.stats.misfits += answered.filter(misfit).length;
    call.complete = envelope.complete && answered.every(({ cell }) => Boolean(cell));
    markPartial(call);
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
    failCells(asked, entities);
  }

  // A held provider's fields read loading even where the query names no entity yet.
  const heldIn = (query: CellQuery) =>
    query.fields.some((id) => held.has(fields.get(id)?.provider ?? ""));

  function snapshotOf(query: CellQuery, list: EntityList, partial: boolean): BrokerSnapshot {
    const ids = [...new Set(query.fields)];
    const reads = ids.map((id) => [id, readField(query, id, list)] as const);
    const loading = heldIn(query) || reads.some(([, read]) => read.loading);
    const answered = partial ? "partial" : "complete";
    const seen = new Set(ids.flatMap((id) => fields.get(id)?.provider ?? []));
    const answering = [...seen].flatMap((id) => providers.get(id) ?? []);
    const provenance = answering.map(({ descriptor, revision, readAt }) => ({
      provider: descriptor.id,
      revision,
      readAt,
    }));
    return {
      cells: new Map(reads.map(([id, read]) => [id, read.cells] as const)),
      completeness: loading ? "loading" : answered,
      provenance,
    };
  }

  function stopProvider(state: ProviderState) {
    for (const call of [...state.inFlight]) call.controller.abort();
    state.notices?.();
  }

  function dropProvider(id: string) {
    const state = providers.get(id);
    if (!state) return;
    providers.delete(id);
    stopProvider(state);
    const gone = [...fields].filter(([, field]) => field.provider === id);
    for (const [fieldId] of gone) fields.delete(fieldId);
    dropColumns(cells.columnsOf(id));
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
    cells.keeps(id);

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

  function outdateAll(column: Column, entities: Iterable<string>) {
    for (const entity of entities) outdate(column, entity);
  }

  function applyNotice(id: string, state: ProviderState, list: readonly DataChange[]) {
    state.revision += 1;
    revisions.set(id, state.revision);
    const named = namedBy(list, (c) => c.fields as string[] | undefined);
    const entities = namedBy(list, (c) => c.entities as string[] | undefined);
    const columns = cells.columnsOf(id).filter((c) => !named || named.has(c.field));
    for (const column of columns) outdateAll(column, entities ?? [...column.cells.keys()]);
  }

  function applyNotices() {
    for (const [id, list] of notices) {
      const state = providers.get(id);
      if (state) applyNotice(id, state, list);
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
    const calls = [...providers.values()].flatMap((state) => state.inFlight);
    for (const call of calls.filter((c) => c.dependent)) call.controller.abort();
    dropColumns(cells.columns().filter((c) => c.account !== ""));
    accountKey = next;
    scheduleNotices();
  });

  return {
    snapshot(query, signal) {
      const list = cells.listOf(query.entities);
      if (ended) return Promise.resolve(snapshotOf(query, list, false));
      return new Promise((resolve) => {
        const w: Waiting = {
          query,
          reader: { fields: new Set(query.fields), entities: list.has },
          list,
          signal,
          calls: new Set(),
          partial: false,
          settle: () => {
            signal?.removeEventListener("abort", onAbort);
            const i = pending.indexOf(w);
            if (i >= 0) pending.splice(i, 1);
            resolve(snapshotOf(query, list, w.partial));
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
      for (const column of cells.columns()) outdateOnReturn(column);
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
      for (const stop of [flushTimer, noticeTimer, stopAccount]) stop?.();
      for (const state of providers.values()) stopProvider(state);
      for (const w of pending.splice(0)) w.settle();
      subscriptions.clear();
      cells.clear();
    },
  };
}
