// Live shelves: each shelf someone shows is resolved again when its request or the data it reads
// changes, the triggers of one turn joined, and its listeners hear only a result that moved. A
// shelf no one shows any more keeps its last result and follows what it reads, so showing it again
// reuses that result unless a change it reads came meanwhile.
import type { Result } from "@santojon/resolver";
import type { Broker } from "../broker/broker";
import { localClock, nextMidnight } from "../local-time";
import type { AccountPort, AppEventsPort, EnvironmentPort, LibraryPort, Logger } from "../ports";
import type { DocumentSource } from "../public-api/reads";
import type { Registry } from "../registry/registry";
import { onlineOn, type OnlineSwitches } from "../online/online";
import { listingMoved } from "../steady-library";
import { SURPRISE_MODES, SURPRISE_PREFIX } from "../visibility/home";
import { definitionsOf } from "./aliases";
import { type CanonicalShelf, canonicalShelf, requestParts, shelfOf } from "./canonical";
import type { RecipeAnswers } from "./answers";
import type { RandomDraws } from "./draws";
import type { FieldsInUse } from "./fields-in-use";
import { namesSource, type SourceKind } from "./named-source";
import { restsOnHeldAnswers, stillHeld } from "./held-answers";
import { readsOf, requestKey, type ShelfReads } from "./reads";
import {
  requestLimit,
  type ShelfResolver,
  type ShelfResult,
  shelfDependencies,
  unlessAborted,
} from "./resolve";
import { schemaOf } from "./schema";
import type { StoppedShelves } from "./stopped";
import type { Stored } from "../settings/values";

export interface LiveShelvesOptions {
  readonly resolver: ShelfResolver;
  readonly document: DocumentSource;
  readonly registry: Registry;
  readonly broker: Broker;
  readonly library: LibraryPort;
  readonly environment: EnvironmentPort;
  readonly account?: AccountPort;
  readonly appEvents?: AppEventsPort;
  /** Hears the game lists that changed, by list id. */
  readonly listChanges?: (listener: (lists: readonly string[]) => void) => () => void;
  /** Names the shelf a command changed; the document's other changes come through `document`. */
  readonly shelfChanges?: (listener: (shelfId: string) => void) => () => void;
  readonly answers?: RecipeAnswers;
  readonly draws?: RandomDraws;
  /** Hears what each shelf on show reads. */
  readonly fieldsInUse?: FieldsInUse;
  /** Where a shelf that resolves too often is stopped, and brought back by its refresh. */
  readonly stopped?: StoppedShelves;
  /** Hears the library's games let go once it lists them, or once it is taken as empty. */
  readonly released?: (listener: () => void) => () => void;
  /** Hears the lists of the games' languages change. */
  readonly languageChanges?: (listener: () => void) => () => void;
  readonly log?: Logger;
}

/** What is held of a shelf on show. */
export interface Held {
  /** Its last result for the current account. */
  readonly result: ShelfResult;
  /** The limit the request of that result carried, none on an unlimited shelf. */
  readonly limit?: number;
  /** Whether the shelf is to resolve again, or already is. */
  readonly stale: boolean;
}

export interface LiveShelves {
  /** Hears each new result of a shelf or smart shelf, by its id, while subscribed. */
  subscribe(shelfId: string, listener: (result: Result) => void): () => void;
  /** The last result of a subscribed shelf for the current account. */
  current(shelfId: string): Result | undefined;
  /** What is held of a subscribed shelf; none before its first result. */
  held(shelfId: string): Held | undefined;
  /** Keeps a shelf resolved as `subscribe` does, and hears whenever what is held of it may have
   *  moved. */
  follow(shelfId: string, listener: () => void): () => void;
  /** Drops the shelf's kept recipe answers and resolves it again. */
  refresh(shelfId: string): void;
  /** Resolves again each shelf on show that names the registered source, as when data it reads
   *  changes; a recipe's kept answers are dropped first. */
  refreshSource(kind: SourceKind, id: string): void;
  /** Hears each source refresh, for a shelf shown outside the rows. */
  sourceRefreshed(listener: SourceRefreshed): () => void;
  /** At an hour the Home's smart shelves can change: drops those shelves' kept answers and
   *  resolves again them and the shelves that read the time. */
  turnHour(shelfIds: readonly string[]): void;
  /** The order the Home shows its rows in, by id: the shelves to resolve go in it. Without it, they
   *  go as the document lists them. */
  placeBy(order: () => readonly string[]): void;
  teardown(): void;
}

interface Live {
  readonly id: string;
  readonly listeners: Set<(result: Result) => void>;
  readonly followers: Set<() => void>;
  key?: string;
  reads?: ShelfReads;
  /** The collections and tabs it reads, as their apps were. */
  lists?: string;
  fields?: string;
  stopFields?: () => void;
  result?: ShelfResult;
  /** The generation `result` came from, and the limit its request carried. */
  from?: { readonly generation: number; readonly limit?: number };
  generation: number;
  controller?: AbortController;
  /** Its resolution has not read its snapshot yet: the cells it hears meanwhile are those it reads. */
  reading?: boolean;
  /** When it last resolved, within the window below. */
  runs: number[];
  /** It was stopped once and came back after the window. */
  retried?: boolean;
  /** No one shows it; it keeps its result and what it follows. */
  parked?: boolean;
  /** A change it reads came while it was parked. */
  stale?: boolean;
  /** When it was parked. */
  parkedAt?: number;
}

// A shelf that keeps resolving, from data that changes with every answer or a cost that grows,
// stops following its changes past this many runs in this long, keeping its last result. The first
// stop lasts one window, so a burst of changes at the start does not hold it until a restart.
const MAX_RUNS = 20;
const RUNS_MS = 10_000;

// A parked shelf is let go once it has been parked this long, or when more than this many are,
// the longest parked first; shown again, it resolves from nothing. A visit to the Library or a game
// comes back well within the time, and the count holds a large Home's shelves, so what goes is
// what nobody comes back to, and what parked shelves hold stays bounded.
const PARKED_MS = 30 * 60_000;
const MOST_PARKED = 60;

const ids = (list: unknown) => (Array.isArray(list) ? list.map((s) => String(s?.id)) : []);

// The document's shelves, then its smart shelves, each in its own order.
const documentOrder = (doc: Stored) => [...ids(doc.shelves), ...ids(doc.smartShelves)];

// A kept result in another state (loading, failed, offline) is resolved again when shown again.
const SETTLED = new Set(["ready", "empty", "absent"]);

// A shelf resolved while its data was suspended or held has nothing but loading cells to show.
const stillLoading = (_: ShelfReads, live: Live) => live.result?.state === "loading";
const afterResume = (reads: ShelfReads, live: Live) =>
  reads.time || reads.device || stillLoading(reads, live);

function countRun(live: Live, now: number): number {
  live.runs = [...live.runs.filter((at) => at > now - RUNS_MS), now];
  return live.runs.length;
}

function tell<A extends unknown[]>(listeners: Iterable<(...args: A) => void>, ...args: A): void {
  for (const listener of [...listeners]) {
    try {
      listener(...args);
    } catch {
      // A listener that throws stops only itself.
    }
  }
}

function deliver(live: Live, result: ShelfResult, limit: number | undefined): void {
  live.controller = undefined;
  live.from = { generation: live.generation, limit };
  if (result.revision !== live.result?.revision) {
    live.result = result;
    tell(live.listeners, result);
  }
  tell(live.followers);
}

function heldOf(live: Live | undefined, pending: boolean): Held | undefined {
  if (!live?.result || !live.from || live.parked) return undefined;
  const { generation, limit } = live.from;
  return { result: live.result, limit, stale: pending || generation !== live.generation };
}

// A Surprise Me row: its recipe with the recipe's defaults, as a smart shelf stores one.
function surpriseRow(id: string): CanonicalShelf | undefined {
  const mode = id.startsWith(SURPRISE_PREFIX) ? id.slice(SURPRISE_PREFIX.length) : "";
  if (!SURPRISE_MODES.includes(mode)) return undefined;
  return canonicalShelf({ id, mode, limit: 20, enabled: true }, "smart");
}

type SourceRefreshed = (kind: SourceKind, id: string) => void;

function sourceListeners() {
  const listeners = new Set<SourceRefreshed>();
  return {
    add(listener: SourceRefreshed) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tell(kind: SourceKind, id: string) {
      for (const listener of [...listeners]) listener(kind, id);
    },
    clear: () => listeners.clear(),
  };
}

// A change to the data shelves read resolves at once; the ones that follow within this long of it
// are joined, and each shelf they touch resolves once more when it ends.
export const JOIN_MS = 200;

export function liveShelves(o: LiveShelvesOptions): LiveShelves {
  const lives = new Map<string, Live>();
  const pending = new Set<string>();
  /** What cancels the return of each shelf stopped for the first time. */
  const returns = new Map<string, () => void>();
  const sourceHeard = sourceListeners();
  const stops: (() => void)[] = [];
  let flushTimer: (() => void) | undefined;
  let joinedUntil = Number.NEGATIVE_INFINITY;
  let joining = false;
  let placeOrder: (() => readonly string[]) | undefined;
  let places: Map<string, number> | undefined;
  let dayTimer: (() => void) | undefined;
  let ended = false;
  const accountOf = () => o.account?.current() ?? "";
  const languageOf = () => o.environment.clientLanguage?.current() ?? "";

  const follow = (stop: (() => void) | undefined) => {
    if (stop) stops.push(stop);
  };

  const find = (id: string) => shelfOf(o.document.current() as Stored, id) ?? surpriseRow(id);
  // The shelves on show that name a registered source.
  const naming = (kind: SourceKind, id: string) =>
    [...lives.values()].filter((live) => namesSource(find(live.id)?.source, kind, id));

  // A shelf that reads nothing of the account is the same request for any of them.
  const accountFor = (live: Live) => (live.reads?.account === false ? "" : accountOf());

  function keyOf(live: Live): string | undefined {
    const found = find(live.id);
    if (!found) return undefined;
    const doc = o.document.current() as Stored;
    const key = requestKey(found, doc.globalDedupeByName === true, accountFor(live), languageOf());
    // A recipe that reads the online switches is another request when they move.
    return live.reads?.settings ? `${key}\u0000${onlineOn(doc as OnlineSwitches)}` : key;
  }

  const accountField = (field: string) =>
    o.broker.fields().get(field)?.descriptor.dependsOnAccount === true;

  function listsOf(reads: ShelfReads): string {
    if (reads.libraryLists.size === 0) return "";
    const all = [...o.library.collections(), ...o.library.tabs()];
    return JSON.stringify(
      [...reads.libraryLists].map((name) =>
        all.filter((l) => l.id === name || l.name === name || l.path === name).map((l) => l.appIds),
      ),
    );
  }

  // The broker's change notices for the fields the shelf reads.
  function followFields(live: Live) {
    const reads = live.reads;
    const fields = reads ? [...reads.fields].sort() : [];
    const known = o.broker.fields();
    const game = fields.filter((f) => known.get(f)?.descriptor.scope === "game");
    const device = fields.filter((f) => known.get(f)?.descriptor.scope === "device");
    const text = JSON.stringify([game, device, game.length ? o.library.apps().length : 0]);
    if (text === live.fields) return;
    live.stopFields?.();
    live.fields = text;
    const heard = () => {
      if (!live.reading) schedule(live.id, true);
    };
    const subs = [
      game.length
        ? o.broker.subscribe(
            {
              scope: "game",
              entities: o.library.apps().map((a) => String(a.appId)),
              fields: game,
            },
            heard,
          )
        : undefined,
      device.length
        ? o.broker.subscribe({ scope: "device", entities: ["local"], fields: device }, heard)
        : undefined,
    ];
    live.stopFields = () => {
      for (const stop of subs) stop?.();
    };
  }

  // What the shelf reads now, and the notices it hears for it; true when the shelves share their
  // names.
  function track(live: Live, found: CanonicalShelf): boolean {
    const doc = o.document.current() as Stored;
    const dedupe = doc.globalDedupeByName === true;
    const { shelf, source } = requestParts(found);
    const definitions = definitionsOf(o.registry);
    const read = shelfDependencies(shelf, source, definitions, schemaOf(o.registry), dedupe);
    live.reads = readsOf(shelf, source, read, accountField);
    live.key = keyOf(live);
    live.lists = listsOf(live.reads);
    o.fieldsInUse?.show(live.id, found);
    followFields(live);
    armDay();
    return dedupe;
  }

  // A resolution a newer one or the release aborted gives nothing.
  async function resolve(live: Live, found: CanonicalShelf, globalDedupe: boolean) {
    live.controller?.abort();
    const controller = new AbortController();
    live.controller = controller;
    const { signal } = controller;
    const generation = live.generation;
    const read = () => {
      if (live.generation === generation) live.reading = false;
    };
    live.reading = true;
    const options = { signal, globalDedupe, inspect: read };
    try {
      return await o.resolver.resolve(found, options).catch(unlessAborted(signal));
    } finally {
      read();
    }
  }

  // A result for an earlier request, another account or an earlier activation is dropped.
  function isLatest(live: Live, generation: number, account: string): boolean {
    if (ended || lives.get(live.id) !== live || generation !== live.generation) return false;
    return accountFor(live) === account && keyOf(live) === live.key;
  }

  async function run(live: Live) {
    const found = find(live.id);
    if (!found) return;
    const globalDedupe = track(live, found);
    const account = accountFor(live);
    const generation = ++live.generation;
    const started = o.environment.clock.now();
    const result = await resolve(live, found, globalDedupe);
    if (!result || !isLatest(live, generation, account)) return;
    o.log?.debug("shelves: a shelf resolved", {
      shelf: live.id,
      items: result.ids.length,
      state: result.state,
      ms: o.environment.clock.now() - started,
    });
    deliver(live, result, requestLimit(found.fields));
  }

  function release(live: Live) {
    live.controller?.abort();
    live.stopFields?.();
    o.fieldsInUse?.hide(live.id);
  }

  function comeBack(shelfId: string) {
    returns.delete(shelfId);
    o.stopped?.resume(shelfId);
    const live = lives.get(shelfId);
    if (live) live.runs = [];
    schedule(shelfId);
  }

  function retryLater(live: Live) {
    live.retried = true;
    returns.set(
      live.id,
      o.environment.timers.set(RUNS_MS, () => comeBack(live.id)),
    );
  }

  // A refresh brings the shelf back itself, and a stop after it is not the one the return is for.
  function cancelReturn(shelfId: string) {
    returns.get(shelfId)?.();
    returns.delete(shelfId);
  }

  // Past the limit the shelf lets go of what it follows, as when no one shows it.
  function admitted(live: Live): boolean {
    const runs = countRun(live, o.environment.clock.now());
    if (runs <= MAX_RUNS) return true;
    release(live);
    live.fields = undefined;
    o.stopped?.stop(live.id, "runs", { runs, seconds: RUNS_MS / 1000 });
    if (!live.retried) retryLater(live);
    return false;
  }

  function start(live: Live) {
    if (admitted(live)) void run(live);
    tell(live.followers);
  }

  // One shelf starts each turn, from the top of the Home down, so the screen draws between them.
  function flush() {
    flushTimer = undefined;
    joining = false;
    // The Home's order is read once for each queue, not for each shelf.
    places ??= placesOf();
    const next = nextShown(places);
    if (next) start(next);
    if (pending.size) flushTimer = o.environment.timers.set(0, flush);
    else places = undefined;
  }

  function placesOf(): Map<string, number> {
    const order = placeOrder?.() ?? documentOrder(o.document.current() as Stored);
    return new Map(order.map((id, i) => [id, i]));
  }

  const placeIn = (places: Map<string, number>, live: Live) =>
    places.get(live.id) ?? Number.MAX_SAFE_INTEGER;

  // The pending shelf highest on the Home; one the Home does not place goes after, as shown.
  function nextShown(places: Map<string, number>): Live | undefined {
    const asked = [...lives.values()].filter((live) => pending.has(live.id));
    const [next] = asked.sort((a, b) => placeIn(places, a) - placeIn(places, b));
    if (next) pending.delete(next.id);
    else pending.clear();
    return next;
  }

  function schedule(id: string, changed = false) {
    const live = lives.get(id);
    if (ended || !live || o.stopped?.has(id)) return;
    if (live.parked) {
      live.stale = true;
      return;
    }
    pending.add(id);
    arm(dueIn(changed));
  }

  function dueIn(changed: boolean): number {
    const now = o.environment.clock.now();
    if (!changed) return 0;
    if (now < joinedUntil) return joinedUntil - now;
    joinedUntil = now + JOIN_MS;
    return 0;
  }

  // A turn already set stays, unless it is held to join changes and this one is due at once.
  function arm(due: number) {
    if (flushTimer && (due > 0 || !joining)) return;
    flushTimer?.();
    joining = due > 0;
    flushTimer = o.environment.timers.set(due, flush);
  }

  function scheduleWhere(test: (reads: ShelfReads, live: Live) => boolean) {
    for (const live of lives.values()) {
      if (!live.reads || live.reads.everything || test(live.reads, live)) schedule(live.id, true);
    }
  }

  // Time-based conditions move at the local day's start.
  function armDay() {
    if (dayTimer || ended) return;
    if (![...lives.values()].some((l) => l.reads?.time || l.reads?.everything)) return;
    const now = o.environment.clock.now();
    const next = nextMidnight(localClock(o.environment.clock), now);
    dayTimer = o.environment.timers.set(next - now, () => {
      dayTimer = undefined;
      scheduleWhere((r) => r.time);
    });
  }

  // A parked shelf the document no longer has is let go.
  function forget(live: Live) {
    release(live);
    lives.delete(live.id);
  }

  // A shelf whose request is another one resolves again.
  const moved = (live: Live) => keyOf(live) !== live.key;
  function rekeyOne(live: Live) {
    if (live.parked && !find(live.id)) forget(live);
    else if (moved(live)) schedule(live.id);
  }
  const rekey = () => {
    for (const live of lives.values()) rekeyOne(live);
  };
  follow(o.environment.clientLanguage?.subscribe(rekey));
  stops.push(
    o.document.subscribe(rekey),
    // A notice of apps whose listing did not move, as for their art, changes no shelf.
    o.library.subscribe((change) => {
      if (!listingMoved(change)) return;
      scheduleWhere((r, live) => r.library || listsOf(r) !== live.lists);
      for (const live of lives.values()) followFields(live);
    }),
    o.registry.subscribe((entry) => {
      const id = entry.descriptor.id;
      // A data provider's aliases name filter types and sort keys too.
      const aliases = ((entry.descriptor as { aliases?: unknown[] }).aliases ?? []).map((a) => {
        const alias = a as { filterType?: string; sortKey?: string };
        return alias.filterType ?? alias.sortKey;
      });
      scheduleWhere(
        (r) =>
          r.named.has(id) ||
          aliases.some((a) => a !== undefined && r.named.has(a)) ||
          [...r.fields].some((f) => f.startsWith(`${id}.`)),
      );
    }),
  );
  stops.push(() => {
    for (const cancel of returns.values()) cancel();
  });
  if (o.shelfChanges)
    stops.push(
      o.shelfChanges((id) => {
        if (lives.has(id)) schedule(id);
      }),
    );
  if (o.listChanges)
    stops.push(
      o.listChanges((lists) => scheduleWhere((r) => lists.some((id) => r.gameLists.has(id)))),
    );
  // A shelf on a device field hears its cells through the broker; a plugin's recipe declares none.
  if (o.environment.device)
    stops.push(o.environment.device.subscribe(() => scheduleWhere(() => false)));
  follow(o.released?.(() => scheduleWhere(stillLoading)));
  if (o.appEvents)
    stops.push(
      o.appEvents.subscribe((event) => {
        if (event.kind === "start" || event.kind === "stop") scheduleWhere((r) => r.launches);
        if (event.kind === "resume") scheduleWhere(afterResume);
      }),
    );
  // Only a shelf with a condition on the languages moves with their lists, a recipe's too.
  const languagesChanged = () => {
    for (const live of lives.values()) if (live.reads?.languages) schedule(live.id, true);
  };
  follow(o.languageChanges?.(languagesChanged));
  // A result made for another account goes at once; one made while no account was known stays
  // on screen until the shelf resolves again. Until the first account is known, a shelf that reads
  // nothing of it keeps its result as it is.
  function accountMoved(live: Live, known: boolean, first: boolean) {
    if (first && live.reads?.account === false) return;
    if (known) live.result = undefined;
    schedule(live.id);
  }
  let lastAccount = accountOf();
  let anyKnown = lastAccount !== "";
  const accountChanged = () => {
    const known = lastAccount !== "";
    const first = !anyKnown;
    lastAccount = accountOf();
    anyKnown ||= lastAccount !== "";
    for (const live of lives.values()) accountMoved(live, known, first);
  };
  if (o.account) stops.push(o.account.subscribe(accountChanged));

  // Its kept result is reused unless something it reads moved, or it rests on answers held for a
  // time that are no longer the ones kept or no longer hold; else it starts again from nothing, as
  // a shelf shown for the first time.
  function reusable(live: Live, found: CanonicalShelf): boolean {
    if (live.stale || !SETTLED.has(live.result?.state ?? "")) return false;
    return keyOf(live) === live.key && holds(live, found);
  }

  const holds = (live: Live, found: CanonicalShelf) =>
    !restsOnHeldAnswers(found) ||
    stillHeld(live.result?.held, { ...o, now: o.environment.clock.now() });

  // One still resolving delivers as it would have.
  const keeps = (live: Live, found: CanonicalShelf | undefined) =>
    found !== undefined && (live.controller !== undefined || reusable(live, found));

  function unpark(live: Live) {
    live.parked = false;
    const found = find(live.id);
    if (found) o.fieldsInUse?.show(live.id, found);
    if (keeps(live, found)) return;
    // Starting from nothing, it is counted afresh, as a shelf shown for the first time: being
    // shown again is not a change it keeps resolving for.
    Object.assign(live, { stale: false, result: undefined, from: undefined, runs: [] });
    schedule(live.id);
  }

  // A shelf parked too long goes, even when no other was let go since.
  function backFromParking(shelfId: string): Live | undefined {
    const known = lives.get(shelfId);
    if (!known?.parked) return known;
    if (agedOut(known, o.environment.clock.now())) {
      forget(known);
      return undefined;
    }
    unpark(known);
    return known;
  }

  // The shelf's record, made and resolved when the first one shows it.
  function shown(shelfId: string): Live {
    const known = backFromParking(shelfId);
    if (known) return known;
    const live = {
      id: shelfId,
      listeners: new Set<(result: Result) => void>(),
      followers: new Set<() => void>(),
      generation: 0,
      runs: [],
    };
    lives.set(shelfId, live);
    schedule(shelfId);
    return live;
  }

  function letGo(live: Live) {
    if (live.listeners.size || live.followers.size || lives.get(live.id) !== live) return;
    live.parked = true;
    live.parkedAt = o.environment.clock.now();
    // A shelf parked before its turn resolves only once shown again.
    if (pending.delete(live.id)) live.stale = true;
    o.fieldsInUse?.hide(live.id);
    letGoOld();
  }

  const agedOut = (live: Live, now: number) => now - (live.parkedAt ?? now) >= PARKED_MS;

  function letGoOld() {
    const now = o.environment.clock.now();
    const parked = [...lives.values()].filter((l) => l.parked);
    parked.sort((a, b) => (a.parkedAt ?? 0) - (b.parkedAt ?? 0));
    const over = parked.length - MOST_PARKED;
    parked.forEach((live, i) => {
      if (i < over || agedOut(live, now)) forget(live);
    });
  }

  // Shows the shelf for as long as the listener stays in the set picked from its record.
  function showing<L>(shelfId: string, pick: (live: Live) => Set<L>, listener: L) {
    const live = shown(shelfId);
    pick(live).add(listener);
    return () => {
      pick(live).delete(listener);
      letGo(live);
    };
  }

  return {
    subscribe: (shelfId, listener) =>
      showing(
        shelfId,
        (live) => live.listeners,
        (result: Result) => listener(result),
      ),
    current: (shelfId) => {
      const live = lives.get(shelfId);
      return live?.parked ? undefined : live?.result;
    },
    held: (shelfId) => heldOf(lives.get(shelfId), pending.has(shelfId)),
    follow: (shelfId, listener) =>
      showing(
        shelfId,
        (live) => live.followers,
        () => listener(),
      ),
    refresh(shelfId) {
      o.answers?.drop(shelfId);
      cancelReturn(shelfId);
      o.stopped?.resume(shelfId);
      const live = lives.get(shelfId);
      if (live) Object.assign(live, { runs: [], retried: false });
      schedule(shelfId);
    },
    refreshSource(kind, id) {
      if (kind === "smartSource") o.answers?.dropRecipe(id);
      for (const live of naming(kind, id)) schedule(live.id);
      sourceHeard.tell(kind, id);
    },
    sourceRefreshed: sourceHeard.add,
    placeBy(order) {
      placeOrder = order;
    },
    turnHour(shelfIds) {
      for (const id of shelfIds) o.answers?.drop(id);
      scheduleWhere((r, live) => r.time || shelfIds.includes(live.id));
    },
    teardown() {
      if (ended) return;
      ended = true;
      flushTimer?.();
      dayTimer?.();
      for (const stop of stops) stop();
      for (const live of lives.values()) release(live);
      lives.clear();
      pending.clear();
      sourceHeard.clear();
    },
  };
}
