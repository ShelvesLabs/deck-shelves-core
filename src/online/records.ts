// The online records: what the feature keeps in the Storage port, each with the time it was
// written. A whole record (the wishlist, the store search) or one entry per game.
import type { StoragePort } from "../ports";

export interface Kept<T> {
  readonly at: number;
  readonly data: T;
}

const HOUR = 3_600_000;
export const AGES = {
  wishlist: 24 * HOUR,
  search: 6 * HOUR,
  prices: 6 * HOUR,
  catalog: 7 * 24 * HOUR,
  details: 14 * 24 * HOUR,
  storeIds: 30 * 24 * HOUR,
  screenshots: 7 * 24 * HOUR,
} as const;

const isKept = (value: unknown): value is Kept<unknown> =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Kept<unknown>).at === "number" &&
  "data" in value;

const within = (kept: Kept<unknown> | undefined, now: number, age: number) =>
  kept !== undefined && now - kept.at < age;

/** One record kept whole. */
export interface Whole<T> {
  /** The record within `age`, or of any age without one. */
  read(now: number, age?: number): Promise<T | undefined>;
  write(data: T, now: number): Promise<void>;
  /** Counts the record as past any age until it is written again; it stays to answer meanwhile. */
  renew(): void;
  drop(): Promise<void>;
  size(): Promise<number>;
}

export function whole<T>(
  storage: StoragePort | undefined,
  key: string,
  decode: (raw: unknown) => T | undefined,
): Whole<T> {
  const load = async () => {
    const raw = await storage?.read(key).catch(() => undefined);
    return isKept(raw) ? raw : undefined;
  };
  let renewing = false;
  const fits = (kept: Kept<unknown>, now: number, age: number | undefined) =>
    age === undefined || (!renewing && within(kept, now, age));
  return {
    async read(now, age) {
      const kept = await load();
      return kept && fits(kept, now, age) ? decode(kept.data) : undefined;
    },
    async write(data, now) {
      renewing = false;
      await storage?.write(key, { at: now, data }).catch(() => {});
    },
    renew() {
      renewing = true;
    },
    drop: async () => storage?.remove(key).catch(() => {}),
    async size() {
      const kept = await load();
      return kept ? JSON.stringify(kept).length : 0;
    },
  };
}

/** What a source has kept: its ids, none without a record, and whether they may be out of date. */
export interface KeptIds {
  readonly ids: readonly number[];
  /** The record is past its age, or there is none. */
  readonly outdated: boolean;
}

/** The ids of a whole record of any age. */
export async function keptIds<T>(
  record: Whole<T>,
  now: number,
  age: number,
  idsOf: (data: T) => readonly number[],
): Promise<KeptIds> {
  const fresh = await record.read(now, age);
  const kept = fresh ?? (await record.read(now));
  return { ids: kept === undefined ? [] : idsOf(kept), outdated: fresh === undefined };
}

/** One entry per game, by its id or another key, each with its own time; entries past twice the
 *  age leave on a write. */
export interface PerGame<T, K extends number | string = number> {
  /** The entry within the age; with `any`, of any age. */
  get(id: K, now: number, any?: boolean): T | undefined;
  /** Whether any entry is kept. */
  holdsAny(): boolean;
  put(entries: Iterable<readonly [K, T]>, now: number): Promise<void>;
  /** When an entry was written. */
  writtenAt(id: K): number | undefined;
  /** Counts every entry as one to ask again until it is put anew; it stays to answer meanwhile. */
  renew(): void;
  /** Whether the entry waits to be put anew. */
  renewing(id: K): boolean;
  drop(): Promise<void>;
  size(): number;
  /** Reads the Storage port once; every call before it settles waits for the same read. */
  ready(): Promise<void>;
}

function decodeEntry<T>(kept: unknown, decode: (raw: unknown) => T | undefined) {
  if (!isKept(kept)) return undefined;
  const data = decode(kept.data);
  return data === undefined ? undefined : { at: kept.at, data };
}

function decodeEntries<T>(raw: unknown, decode: (raw: unknown) => T | undefined) {
  const out = new Map<string, Kept<T>>();
  for (const [id, kept] of Object.entries(raw ?? {})) {
    const entry = decodeEntry(kept, decode);
    if (entry) out.set(id, entry);
  }
  return out;
}

export function perGame<T, K extends number | string = number>(
  storage: StoragePort | undefined,
  key: string,
  age: number,
  decode: (raw: unknown) => T | undefined,
): PerGame<T, K> {
  // Kept by the key as text, which is also how the stored object holds it.
  let entries = new Map<string, Kept<T>>();
  let renewed = new Set<string>();
  let loading: Promise<void> | undefined;
  const save = () =>
    storage?.write(key, Object.fromEntries(entries)).catch(() => {}) ?? Promise.resolve();
  return {
    get: (id, now, any = false) => {
      const kept = entries.get(String(id));
      return kept && (any || within(kept, now, age)) ? kept.data : undefined;
    },
    holdsAny: () => entries.size > 0,
    writtenAt: (id) => entries.get(String(id))?.at,
    async put(given, now) {
      for (const [id, data] of given) {
        entries.set(String(id), { at: now, data });
        renewed.delete(String(id));
      }
      const old = [...entries].filter(([, kept]) => now - kept.at >= age * 2);
      for (const [id] of old) entries.delete(id);
      await save();
    },
    renew() {
      renewed = new Set(entries.keys());
    },
    renewing: (id) => renewed.has(String(id)),
    async drop() {
      entries = new Map();
      await storage?.remove(key).catch(() => {});
    },
    size: () => (entries.size ? JSON.stringify(Object.fromEntries(entries)).length : 0),
    ready() {
      loading ??= (async () => {
        const raw = await storage?.read(key).catch(() => undefined);
        entries = new Map([...decodeEntries(raw, decode), ...entries]);
      })();
      return loading;
    },
  };
}

/** Names of outside games: no age. */
export function keptNames(storage: StoragePort | undefined) {
  return perGame<string>(storage, "online-names-v1", Number.POSITIVE_INFINITY, (raw) =>
    typeof raw === "string" && raw ? raw : undefined,
  );
}
