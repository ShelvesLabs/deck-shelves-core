// Prices from the store: the price record, filled by price requests and by the store search's
// hints, which a price request replaces. Prices are kept in cents, as the store sends them.
import type { StoragePort } from "../ports";
import { AGES, type PerGame, perGame } from "./records";
import { at, countryParam, type StoreApi } from "./store-api";

export interface PriceEntry {
  /** Cents; 0 when free. */
  readonly price: number;
  readonly originalPrice: number;
  /** From 0 to 100. */
  readonly discount: number;
  /** Absent in a store search's hint, whose currency the search does not say. */
  readonly currency?: string;
  readonly isFree: boolean;
  /** The sale price as the store writes it in the user's currency. */
  readonly formatted?: string;
  /** The store gave no price; kept so it is not asked again. */
  readonly unpriced?: boolean;
}

/** A store search item's prices, in cents. */
export interface PriceHint {
  readonly id: number;
  readonly original: number;
  readonly final: number;
}

const MAX_ASKED = 800;
const GROUP_SIZE = 50;
const REQUEST_MS = 5000;
const BUDGET_MS = 8000;
const FREE: PriceEntry = { price: 0, originalPrice: 0, discount: 0, currency: "USD", isFree: true };
const NO_PRICE: PriceEntry = { ...FREE, isFree: false, unpriced: true };

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

function decode(raw: unknown): PriceEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  return typeof r.price === "number" ? (r as unknown as PriceEntry) : undefined;
}

/** One answer's entry: none without success, free at 0 without a price overview. */
export function entryOf(answer: unknown): PriceEntry {
  if (at(answer, "success") !== true) return NO_PRICE;
  const overview = at(answer, "data", "price_overview");
  return typeof overview === "object" && overview !== null ? priced(overview) : FREE;
}

function priced(overview: object): PriceEntry {
  const final = num(at(overview, "final"));
  const formatted = text(at(overview, "final_formatted"));
  return {
    price: final,
    originalPrice: num(at(overview, "initial") ?? final),
    discount: num(at(overview, "discount_percent")),
    currency: text(at(overview, "currency")) ?? "USD",
    isFree: false,
    ...(formatted ? { formatted } : {}),
  };
}

/** A hint's entry, without a currency as the search gives none; none without an original price. */
export function hintEntry(h: PriceHint): PriceEntry | undefined {
  if (!(h.id > 0) || !(h.original > 0)) return undefined;
  const discount = Math.round(((h.original - h.final) / h.original) * 100);
  return {
    price: h.final,
    originalPrice: h.original,
    discount: Math.max(0, Math.min(100, discount)),
    isFree: false,
  };
}

// Sends the ids in groups, stopping at the first group that fails or when `more()` says no; the ids sent.
async function inGroups(
  ids: readonly number[],
  more: () => boolean,
  send: (group: readonly number[]) => Promise<boolean>,
): Promise<number[]> {
  const done: number[] = [];
  for (let i = 0; i < ids.length; i += GROUP_SIZE) {
    const group = ids.slice(i, i + GROUP_SIZE);
    if (!more() || !(await send(group))) break;
    done.push(...group);
  }
  return done;
}

const isHint = (e: PriceEntry | undefined) => e !== undefined && e.currency === undefined;
// A price a price request gave, which no hint replaces within the price age.
const fromStore = (e: PriceEntry | undefined) => e !== undefined && !e.unpriced && !isHint(e);

export interface Prices {
  readonly record: PerGame<PriceEntry>;
  /** The entry within the price age. */
  entry(id: number): PriceEntry | undefined;
  /** Asks the store for the ids missing from the record, kept as a hint or to be renewed. */
  load(ids: readonly number[]): Promise<number[]>;
  /** Puts a store search's hints in the record; `warm` when the search answered from its own.
   *  Gives the ids it wrote. */
  hints(given: readonly PriceHint[], warm: boolean): Promise<number[]>;
}

export function prices(
  storage: StoragePort | undefined,
  api: StoreApi,
  now: () => number,
  country: () => string | undefined,
): Prices {
  const record = perGame(storage, "online-prices-v1", AGES.prices, decode);

  // A hint leaves alone a store price within the age, and a warm search what is under half of it.
  const keeps = (id: number, warm: boolean) => {
    const written = record.writtenAt(id);
    if (written === undefined) return false;
    const age = now() - written;
    return (
      (warm && age < AGES.prices / 2) || (age < AGES.prices && fromStore(record.get(id, now())))
    );
  };
  const takes = (id: number, warm: boolean) => record.renewing(id) || !keeps(id, warm);
  const wanted = (id: number) => {
    const kept = record.get(id, now());
    return !kept || isHint(kept) || record.renewing(id);
  };

  async function askGroup(ids: readonly number[]): Promise<boolean> {
    const path = `/api/appdetails?appids=${ids.join(",")}&filters=price_overview${countryParam(country())}`;
    const fetched = await api.get(path, REQUEST_MS, true);
    if (!("json" in fetched)) return false;
    await record.put(
      ids.map((id) => [id, entryOf(at(fetched.json, String(id)))] as const),
      now(),
    );
    return true;
  }

  return {
    record,
    entry: (id) => record.get(id, now()),
    async load(ids) {
      await record.ready();
      const missing = [...new Set(ids)].filter(wanted);
      const until = now() + BUDGET_MS;
      const more = () => now() <= until && !api.paused();
      return inGroups(missing.slice(0, MAX_ASKED), more, askGroup);
    },
    async hints(given, warm) {
      await record.ready();
      const entries = given.flatMap((h) => {
        const entry = hintEntry(h);
        return entry && takes(h.id, warm) ? [[h.id, entry] as const] : [];
      });
      if (entries.length) await record.put(entries, now());
      return entries.map(([id]) => id);
    },
  };
}
