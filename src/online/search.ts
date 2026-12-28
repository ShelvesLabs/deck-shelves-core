// The store search: seven searches of the store's results, which give the store source's games,
// their names and price hints.
import type { Logger } from "../ports";
import type { PriceHint, Prices } from "./prices";
import { AGES, keptIds, type PerGame, type Whole } from "./records";
import {
  at,
  countryParam,
  decodeEntities,
  type Failure,
  type Fetched,
  type StoreApi,
} from "./store-api";

// No one search catches every game on sale or free.
const SEARCHES = [
  "specials=1&json=1&count=100&start=0",
  "specials=1&json=1&count=100&start=100",
  "specials=1&json=1&count=100&start=200",
  "maxprice=free&json=1&count=200",
  "specials=1&maxprice=free&json=1&count=200",
  "category2=18&json=1&count=200",
  "json=1&count=100",
] as const;
const REQUEST_MS = 6000;

export interface Searched {
  readonly ids: readonly number[];
  readonly hints: readonly PriceHint[];
}

/** The store's games and the ids whose prices it wrote, or why it found none. */
export type SearchAnswer =
  | { readonly ids: readonly number[]; readonly priced: readonly number[] }
  | { readonly failure: Failure };

interface Harvest {
  readonly ids: Set<number>;
  readonly names: Map<number, string>;
  readonly hints: PriceHint[];
}

const price = (value: unknown) => (typeof value === "number" ? value : 0);

// The app id in an item's logo address, or 0.
function idOf(item: unknown): number {
  const id = Number(/\/apps\/(\d+)\//.exec(String(at(item, "logo") ?? ""))?.[1]);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

function harvest(item: unknown, h: Harvest): void {
  const id = idOf(item);
  if (!id) return;
  h.ids.add(id);
  const name = at(item, "name");
  if (typeof name === "string" && name) h.names.set(id, decodeEntities(name));
  const original = price(at(item, "original_price"));
  if (original > 0) h.hints.push({ id, original, final: price(at(item, "final_price")) });
}

function itemsOf(answer: Fetched): unknown[] {
  const items = "json" in answer ? at(answer.json, "items") : undefined;
  return Array.isArray(items) ? items : [];
}

function harvestAll(answers: readonly Fetched[]): Harvest {
  const h: Harvest = { ids: new Set(), names: new Map(), hints: [] };
  for (const item of answers.flatMap(itemsOf)) harvest(item, h);
  return h;
}

interface SearchParts {
  readonly api: StoreApi;
  readonly record: Whole<Searched>;
  readonly prices: Prices;
  readonly names: PerGame<string>;
  readonly now: () => number;
  readonly country: () => string | undefined;
  readonly log?: Logger;
}

// The store found nothing: the games of the last search, of any age, answer in its place.
async function orKept(o: SearchParts, failure: Failure): Promise<SearchAnswer> {
  const kept = await o.record.read(o.now());
  if (!kept) return { failure };
  o.log?.warn("the store gave no games", { reason: failure });
  return { ids: kept.ids, priced: [] };
}

async function search(o: SearchParts): Promise<SearchAnswer> {
  const answers = await Promise.all(
    SEARCHES.map((q) => o.api.get(`/search/results/?${q}${countryParam(o.country())}`, REQUEST_MS)),
  );
  const h = harvestAll(answers);
  if (!h.ids.size) return orKept(o, failureOf(answers));
  const ids = [...h.ids];
  await o.record.write({ ids, hints: h.hints }, o.now());
  const priced = await o.prices.hints(h.hints, false);
  if (h.names.size) await o.names.put(h.names, o.now());
  return { ids, priced };
}

export function decodeSearched(raw: unknown): Searched | undefined {
  const ids = at(raw, "ids");
  if (!Array.isArray(ids)) return undefined;
  const hints = at(raw, "hints");
  return { ids: ids.filter(Number.isFinite), hints: Array.isArray(hints) ? hints : [] };
}

export function storeSearch(o: SearchParts) {
  let running: Promise<SearchAnswer> | undefined;
  return {
    /** What the record of any age holds, without a search. */
    kept: () => keptIds(o.record, o.now(), AGES.search, (found) => found.ids),
    async ids(): Promise<SearchAnswer> {
      const kept = await o.record.read(o.now(), AGES.search);
      if (kept) return { ids: kept.ids, priced: await o.prices.hints(kept.hints, true) };
      running ??= search(o).finally(() => {
        running = undefined;
      });
      return running;
    },
  };
}

// Offline only when no search got through to the store.
const failureOf = (answers: readonly Fetched[]): Failure =>
  answers.every((a) => "failure" in a && a.failure === "offline") ? "offline" : "error";

export type StoreSearch = ReturnType<typeof storeSearch>;
