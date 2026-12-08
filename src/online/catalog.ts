// The store's catalog of a game: its genres and categories, which the client gives for none of
// its games and the store gives for every one.
import type { StoragePort } from "../ports";
import { AGES, type PerGame, perGame } from "./records";
import { at, type StoreApi } from "./store-api";

export interface CatalogEntry {
  readonly genres: readonly string[];
  readonly categories: readonly string[];
  /** Absent in an entry kept without them, which is asked again. */
  readonly categoryIds?: readonly number[];
  readonly vrSupported: boolean;
}

const MAX_ASKED = 60;
const AT_ONCE = 4;
const REQUEST_MS = 5000;
const BUDGET_MS = 8000;
const VR_CATEGORY = 31;

const descriptions = (list: unknown): string[] =>
  Array.isArray(list) ? list.map((x) => String(at(x, "description") ?? "")).filter(Boolean) : [];

const ids = (list: unknown): number[] =>
  Array.isArray(list)
    ? list.map((x) => Number(at(x, "id"))).filter((id) => Number.isInteger(id) && id > 0)
    : [];

/** One answer's entry; VR by the store's VR category or a category named so. */
export function catalogOf(answer: unknown): CatalogEntry {
  const categories = at(answer, "data", "categories");
  const names = descriptions(categories);
  const categoryIds = ids(categories);
  return {
    genres: descriptions(at(answer, "data", "genres")),
    categories: names,
    categoryIds,
    vrSupported: categoryIds.includes(VR_CATEGORY) || names.some((n) => /\bvr\b/i.test(n)),
  };
}

function decode(raw: unknown): CatalogEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  return Array.isArray(r.genres) && Array.isArray(r.categories)
    ? (r as unknown as CatalogEntry)
    : undefined;
}

// One of the requests running at once: takes ids from the shared queue while time is left.
async function drain(
  queue: number[],
  more: () => boolean,
  ask: (id: number) => Promise<boolean>,
  done: number[],
) {
  while (queue.length && more()) {
    const id = queue.shift() as number;
    if (await ask(id)) done.push(id);
  }
}

export interface Catalog {
  readonly record: PerGame<CatalogEntry>;
  entry(id: number): CatalogEntry | undefined;
  /** Asks the store for the ids missing from the record or kept without category ids. */
  load(ids: readonly number[]): Promise<number[]>;
}

export function catalog(
  storage: StoragePort | undefined,
  api: StoreApi,
  now: () => number,
): Catalog {
  const record = perGame(storage, "online-catalog-v1", AGES.catalog, decode);
  // The ids never asked first, then those kept without category ids.
  const wanted = (given: readonly number[]) => {
    const unique = [...new Set(given)];
    const missing = unique.filter((id) => !record.get(id, now()));
    const old = unique.filter((id) => {
      const kept = record.get(id, now());
      return kept !== undefined && !Array.isArray(kept.categoryIds);
    });
    return [...missing, ...old];
  };

  async function ask(id: number): Promise<boolean> {
    const path = `/api/appdetails?appids=${id}&filters=genres,categories&l=english`;
    const fetched = await api.get(path, REQUEST_MS, true);
    if (!("json" in fetched)) return false;
    await record.put([[id, catalogOf(at(fetched.json, String(id)))]], now());
    return true;
  }

  return {
    record,
    entry: (id) => record.get(id, now()),
    async load(given) {
      await record.ready();
      const queue = wanted(given).slice(0, MAX_ASKED);
      const until = now() + BUDGET_MS;
      const more = () => now() <= until && !api.paused();
      const done: number[] = [];
      await Promise.all(Array.from({ length: AT_ONCE }, () => drain(queue, more, ask, done)));
      return done;
    },
  };
}
