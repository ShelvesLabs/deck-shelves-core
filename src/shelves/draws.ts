// The draws random orders take, kept per shelf for the time the shelf holds them and across
// restarts. A draw is a seed, or the order the earlier line drew for the shelf's apps.
import type { ItemId, Request, Sort } from "@santojon/resolver";
import type { EnvironmentPort, StoragePort } from "../ports";

export const DRAWS_KEY = "random-draws-v1";
export const DEFAULT_HOLD_HOURS = 24;
const HOUR = 3_600_000;
const MAX_KEPT = 200;

export interface Draw {
  /** When it was drawn, in milliseconds since the epoch. */
  readonly at: number;
  readonly seed: number;
  /** The order the earlier line drew, which the shelf keeps while the draw holds. */
  readonly order?: readonly ItemId[];
}

/** An order drawn before this line, with when it was drawn. */
export interface EarlierDraw {
  readonly at: number;
  readonly order: readonly ItemId[];
}

export interface DrawAsk {
  readonly shelfId: string;
  /** Above 0; 0 is the activation's draw, which the resolver takes on its own. */
  readonly holdHours: number;
  /** A draft the editor previews: its draw stays in memory. */
  readonly draft?: boolean;
  /** Looks for the earlier line's order, asked only when the shelf has no draw yet. */
  readonly earlier?: () => Promise<EarlierDraw | undefined>;
}

export interface RandomDraws {
  /** Settles once the stored draws are read. */
  readonly ready: Promise<void>;
  /** The shelf's draw while it holds, else a new one: the earlier line's when it still holds. */
  current(ask: DrawAsk): Promise<Draw>;
  /** When the shelf's kept draw was drawn, if one is kept. */
  keptAt(shelfId: string): number | undefined;
  /** Drops the shelf's draw, so its next order is drawn again. */
  drop(shelfId: string): void;
  teardown(): void;
}

type Kept = Draw & { readonly stored: boolean };
type Stored = [string, number, number, ItemId[]?];

/** The hold a shelf asks for: its own whole hours from 0, else the default. */
export function holdOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : DEFAULT_HOLD_HOURS;
}

// The key an order kept from the earlier line sorts by, as an order provider's answer would.
const KEPT_ORDER = "random:kept";

/** The request with its random order as the kept one: apps it does not hold go after it. */
export function keptOrder(request: Request, order: readonly ItemId[]): Request {
  const sort: Sort = { keys: KEPT_ORDER };
  const { source } = request;
  const own = source.kind === "filter" && source.sort ? { ...source, sort } : source;
  return { ...request, sort, source: own, orders: { ...request.orders, [KEPT_ORDER]: order } };
}

const ids = (value: unknown): ItemId[] | undefined =>
  Array.isArray(value) ? value.filter(Number.isFinite) : undefined;

function readEntry(entry: unknown): [string, Kept] | undefined {
  if (!Array.isArray(entry)) return undefined;
  const [shelfId, at, seed, order] = entry;
  if (typeof shelfId !== "string" || !Number.isFinite(at) || !Number.isFinite(seed))
    return undefined;
  return [shelfId, { at, seed, order: ids(order), stored: true }];
}

const asEntry = (shelfId: string, d: Kept): Stored =>
  d.order ? [shelfId, d.at, d.seed, [...d.order]] : [shelfId, d.at, d.seed];

export function randomDraws(o: {
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
  /** Seeds every new draw, for orders a test can repeat; a new random seed each time without it. */
  readonly seed?: () => number;
}): RandomDraws {
  const kept = new Map<string, Kept>();
  const random = o.environment.random ?? Math.random;
  const nextSeed = o.seed ?? (() => Math.floor(random() * 2 ** 32));
  const now = () => o.environment.clock.now();
  let drops: Set<string> | undefined = new Set();
  // The shelves drawn since the start, whose earlier order is never looked for again.
  const drawn = new Set<string>();
  let ended = false;
  let cancelWrite: (() => void) | undefined;
  let storing: Promise<unknown> = Promise.resolve();

  // A shelf dropped before the read keeps no stored draw.
  const notDropped = (entry: [string, Kept] | undefined): entry is [string, Kept] =>
    entry !== undefined && !drops?.has(entry[0]);

  function load(stored: unknown): void {
    const entries = Array.isArray(stored) ? stored.map(readEntry).filter(notDropped) : [];
    for (const [shelfId, draw] of entries) kept.set(shelfId, draw);
  }

  const ready = (async () => {
    try {
      load(await o.storage?.read(DRAWS_KEY));
    } catch {
      // A record that cannot be read starts empty.
    }
    drops = undefined;
  })();

  // The most recent draws only, written once per turn.
  function write() {
    cancelWrite = undefined;
    const entries = [...kept]
      .filter(([, d]) => d.stored)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_KEPT)
      .map(([shelfId, d]) => asEntry(shelfId, d));
    storing = storing.then(() => o.storage?.write(DRAWS_KEY, entries)).catch(() => {});
  }
  function persist() {
    if (o.storage && !ended) cancelWrite ??= o.environment.timers.set(0, write);
  }

  const holds = <T extends { readonly at: number }>(d: T | undefined, hours: number): d is T =>
    d !== undefined && now() - d.at < hours * HOUR;

  function keep(shelfId: string, draw: Draw, draft: boolean): Draw {
    kept.set(shelfId, { ...draw, stored: !draft });
    if (!draft) persist();
    return draw;
  }

  async function fresh(ask: DrawAsk): Promise<Draw> {
    const first = !kept.has(ask.shelfId) && !drawn.has(ask.shelfId);
    drawn.add(ask.shelfId);
    const earlier = first ? await ask.earlier?.() : undefined;
    const seed = nextSeed();
    const draw = holds(earlier, ask.holdHours) ? { ...earlier, seed } : { at: now(), seed };
    return keep(ask.shelfId, draw, ask.draft === true);
  }

  return {
    ready,
    async current(ask) {
      await ready;
      const found = kept.get(ask.shelfId);
      return holds(found, ask.holdHours) ? found : fresh(ask);
    },
    keptAt: (shelfId) => kept.get(shelfId)?.at,
    drop(shelfId) {
      drops?.add(shelfId);
      if (kept.delete(shelfId)) persist();
    },
    teardown() {
      if (ended) return;
      ended = true;
      if (cancelWrite) {
        cancelWrite();
        write();
      }
    },
  };
}
