// Live shelves: each shelf someone shows is resolved again when its request or the data it reads
// changes, the triggers of one turn joined, and its listeners hear only a result that moved.
import type { Result } from "@shelveslabs/resolver";
import type { Broker } from "../broker/broker";
import type { AccountPort, AppEventsPort, EnvironmentPort, LibraryPort } from "../ports";
import type { DocumentSource } from "../public-api/reads";
import type { Registry } from "../registry/registry";
import { SURPRISE_MODES, SURPRISE_PREFIX } from "../visibility/home";
import type { RecipeAnswers } from "./answers";
import { readsOf, requestKey, type ShelfReads } from "./reads";
import type { ShelfResolver } from "./resolve";

// biome-ignore lint/suspicious/noExplicitAny: the document's shapes are validated by its reader
type Doc = Record<string, any>;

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
}

export interface LiveShelves {
  /** Hears each new result of a shelf or smart shelf, by its id, while subscribed. */
  subscribe(shelfId: string, listener: (result: Result) => void): () => void;
  /** The last result of a subscribed shelf for the current account. */
  current(shelfId: string): Result | undefined;
  /** Drops the shelf's kept recipe answers and resolves it again. */
  refresh(shelfId: string): void;
  /** At an hour the Home's smart shelves can change: drops those shelves' kept answers and
   *  resolves again them and the shelves that read the time. */
  turnHour(shelfIds: readonly string[]): void;
  teardown(): void;
}

interface Live {
  readonly id: string;
  readonly listeners: Set<(result: Result) => void>;
  key?: string;
  reads?: ShelfReads;
  /** The collections and tabs it reads, as their apps were. */
  lists?: string;
  fields?: string;
  stopFields?: () => void;
  result?: Result;
  generation: number;
  controller?: AbortController;
}

const DAY = 86_400_000;

function smartSource(smart: Doc): Doc {
  return {
    type: "smart",
    mode: smart.mode,
    smartParams: smart.smartParams,
    condition: smart.condition,
    compositeModes: smart.compositeModes,
    compositeCombine: smart.compositeCombine,
    sort: smart.sort,
  };
}

export function liveShelves(o: LiveShelvesOptions): LiveShelves {
  const lives = new Map<string, Live>();
  const pending = new Set<string>();
  const stops: (() => void)[] = [];
  let flushTimer: (() => void) | undefined;
  let dayTimer: (() => void) | undefined;
  let ended = false;
  const accountOf = () => o.account?.current() ?? "";

  function find(id: string): { shelf: Doc; smart: boolean } | undefined {
    const doc = o.document.current() as Doc;
    const shelf = (doc.shelves ?? []).find((s: Doc) => s?.id === id);
    if (shelf) return { shelf, smart: false };
    const smart = (doc.smartShelves ?? []).find((s: Doc) => s?.id === id);
    if (smart) return { shelf: smart, smart: true };
    // A Surprise Me row: its recipe with the recipe's defaults.
    const mode = id.startsWith(SURPRISE_PREFIX) ? id.slice(SURPRISE_PREFIX.length) : "";
    return SURPRISE_MODES.includes(mode)
      ? { shelf: { id, mode, limit: 20, enabled: true }, smart: true }
      : undefined;
  }

  function keyOf(id: string): string | undefined {
    const found = find(id);
    if (!found) return undefined;
    const doc = o.document.current() as Doc;
    return requestKey(found.shelf, doc.globalDedupeByName === true, accountOf());
  }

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
    const heard = () => schedule(live.id);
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

  async function run(live: Live) {
    const found = find(live.id);
    if (!found) return;
    const doc = o.document.current() as Doc;
    const account = accountOf();
    live.key = requestKey(found.shelf, doc.globalDedupeByName === true, account);
    live.reads = readsOf(found.shelf, found.smart ? smartSource(found.shelf) : found.shelf.source);
    live.lists = listsOf(live.reads);
    followFields(live);
    armDay();
    const generation = ++live.generation;
    live.controller?.abort();
    const controller = new AbortController();
    live.controller = controller;
    const options = { signal: controller.signal, globalDedupe: doc.globalDedupeByName === true };
    const result = await (found.smart
      ? o.resolver.resolveSmartShelf(found.shelf, options)
      : o.resolver.resolveShelf(found.shelf, options));
    // A result for an earlier request, another account or an earlier activation is dropped.
    if (ended || lives.get(live.id) !== live || generation !== live.generation) return;
    if (accountOf() !== account || keyOf(live.id) !== live.key) return;
    live.controller = undefined;
    if (result.revision === live.result?.revision) return;
    live.result = result;
    for (const listener of [...live.listeners]) {
      try {
        listener(result);
      } catch {
        // A listener that throws stops only itself.
      }
    }
  }

  function flush() {
    flushTimer = undefined;
    const ids = [...pending];
    pending.clear();
    for (const id of ids) {
      const live = lives.get(id);
      if (live) void run(live);
    }
  }

  function schedule(id: string) {
    if (ended || !lives.has(id)) return;
    pending.add(id);
    flushTimer ??= o.environment.timers.set(0, flush);
  }

  function scheduleWhere(test: (reads: ShelfReads, live: Live) => boolean) {
    for (const live of lives.values()) {
      if (!live.reads || live.reads.everything || test(live.reads, live)) schedule(live.id);
    }
  }

  // Time-based conditions move at the local day's start.
  function armDay() {
    if (dayTimer || ended) return;
    if (![...lives.values()].some((l) => l.reads?.time || l.reads?.everything)) return;
    const now = o.environment.clock.now();
    const offset = (o.environment.clock.offsetMinutes?.() ?? 0) * 60_000;
    const next = Math.floor((now + offset) / DAY) * DAY + DAY - offset;
    dayTimer = o.environment.timers.set(next - now, () => {
      dayTimer = undefined;
      scheduleWhere((r) => r.time);
    });
  }

  stops.push(
    o.document.subscribe(() => {
      for (const live of lives.values()) if (keyOf(live.id) !== live.key) schedule(live.id);
    }),
    o.library.subscribe(() => {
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
  // A shelf on a device field hears its cells through the broker; a recipe declares none.
  if (o.environment.device)
    stops.push(o.environment.device.subscribe(() => scheduleWhere(() => false)));
  if (o.appEvents)
    stops.push(
      o.appEvents.subscribe((event) => {
        if (event.kind === "start" || event.kind === "stop") scheduleWhere((r) => r.launches);
        if (event.kind === "resume") scheduleWhere((r) => r.time || r.device);
      }),
    );
  if (o.account)
    stops.push(
      o.account.subscribe(() => {
        for (const live of lives.values()) {
          live.result = undefined;
          schedule(live.id);
        }
      }),
    );

  return {
    subscribe(shelfId, listener) {
      let live = lives.get(shelfId);
      if (!live) {
        live = { id: shelfId, listeners: new Set(), generation: 0 };
        lives.set(shelfId, live);
        schedule(shelfId);
      }
      const own = live;
      const wrapped = (result: Result) => listener(result);
      own.listeners.add(wrapped);
      return () => {
        own.listeners.delete(wrapped);
        if (own.listeners.size || lives.get(shelfId) !== own) return;
        own.controller?.abort();
        own.stopFields?.();
        lives.delete(shelfId);
      };
    },
    current: (shelfId) => lives.get(shelfId)?.result,
    refresh(shelfId) {
      o.answers?.drop(shelfId);
      schedule(shelfId);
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
      for (const live of lives.values()) {
        live.controller?.abort();
        live.stopFields?.();
      }
      lives.clear();
      pending.clear();
    },
  };
}
