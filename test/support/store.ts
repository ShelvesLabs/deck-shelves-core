// An invented store behind the Network port: search results by query, and each app's details by
// filter, with the failures a test asks for.
import {
  NETWORK_HOSTS,
  NetworkError,
  type NetworkFailure,
  type NetworkPort,
  type NetworkResponse,
} from "../../src/ports";

export interface StoreApp {
  readonly name?: string;
  /** Cents. */
  readonly final?: number;
  readonly initial?: number;
  readonly discount?: number;
  readonly currency?: string;
  readonly formatted?: string;
  /** No success for any filter. */
  readonly missing?: boolean;
  /** Success, with no price overview. */
  readonly free?: boolean;
  readonly genres?: readonly string[];
  readonly categories?: readonly { readonly id: number; readonly description: string }[];
  readonly metacritic?: number;
  /** The store's release date text. */
  readonly released?: string;
  readonly platforms?: {
    readonly windows?: boolean;
    readonly mac?: boolean;
    readonly linux?: boolean;
  };
  readonly short?: string;
  readonly reviews?: { readonly total: number; readonly positive: number };
  readonly screenshots?: readonly string[];
}

export interface SearchItem {
  readonly id: number;
  readonly name?: string;
  readonly final?: number;
  readonly original?: number;
}

export interface StoreWorld {
  /** The items each search gives, by the search's query without the country. */
  readonly searches?: Readonly<Record<string, readonly SearchItem[]>>;
  readonly apps?: Readonly<Record<number, StoreApp>>;
  readonly wishlist?: readonly number[] | NetworkFailure;
  readonly country?: string;
  /** The app id a store search for a name finds first, by the name searched. */
  readonly found?: Readonly<Record<string, number>>;
}

/** What an address answers instead: a failure, or a status. */
export type Outcome = NetworkFailure | number;

export interface FakeStore extends NetworkPort {
  readonly sent: string[];
  /** Makes the addresses that hold `part` answer so, until cleared. */
  fail(part: string, outcome: Outcome | undefined): void;
  wishlistCalls: number;
}

const json = (body: unknown, status = 200): NetworkResponse => ({
  status,
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});

function overview(app: StoreApp) {
  return {
    final: app.final ?? 0,
    initial: app.initial ?? app.final ?? 0,
    discount_percent: app.discount ?? 0,
    currency: app.currency ?? "USD",
    ...(app.formatted ? { final_formatted: app.formatted } : {}),
  };
}

const given = (key: string, value: unknown) => (value === undefined ? {} : { [key]: value });

const PARTS: Readonly<Record<string, (app: StoreApp) => Record<string, unknown>>> = {
  price_overview: (app) => (app.free ? {} : { price_overview: overview(app) }),
  genres: (app) => ({ genres: (app.genres ?? []).map((description) => ({ description })) }),
  categories: (app) => ({ categories: app.categories ?? [] }),
  basic: (app) => ({ ...given("name", app.name), ...given("short_description", app.short) }),
  metacritic: (app) => given("metacritic", app.metacritic && { score: app.metacritic }),
  release_date: (app) => given("release_date", app.released && { date: app.released }),
  platforms: (app) => given("platforms", app.platforms),
  screenshots: (app) => ({
    screenshots: (app.screenshots ?? []).map((path_full) => ({ path_full })),
  }),
};

function detailsOf(app: StoreApp | undefined, filters: string, id: number) {
  if (!app || app.missing) return { success: false };
  const parts = filters.split(",").map((filter) => PARTS[filter]?.(app) ?? {});
  return { success: true, data: Object.assign({ steam_appid: id }, ...parts) };
}

function searchQuery(url: URL): string {
  const params = new URLSearchParams(url.search);
  params.delete("cc");
  return params.toString();
}

const item = (i: SearchItem) => ({
  name: i.name,
  logo: `https://shared.example/store_item_assets/steam/apps/${i.id}/capsule_sm_120.jpg`,
  final_price: i.final ?? 0,
  original_price: i.original ?? 0,
});

function reviewsOf(app: StoreApp | undefined) {
  const { total = 0, positive = 0 } = app?.reviews ?? {};
  return { success: 1, query_summary: { total_reviews: total, total_positive: positive } };
}

function foundOf(world: StoreWorld, url: URL) {
  const id = world.found?.[url.searchParams.get("term") ?? ""];
  return { total: id ? 1 : 0, items: id ? [{ id, name: "Found" }] : [] };
}

function appDetails(world: StoreWorld, url: URL) {
  const ids = (url.searchParams.get("appids") ?? "").split(",").map(Number);
  const filters = url.searchParams.get("filters") ?? "";
  return Object.fromEntries(ids.map((id) => [id, detailsOf(world.apps?.[id], filters, id)]));
}

// Each path the store answers, by its first two parts.
const ANSWERS: Readonly<Record<string, (world: StoreWorld, url: URL) => unknown>> = {
  "/search/results": (world, url) => ({
    items: (world.searches?.[searchQuery(url)] ?? []).map(item),
  }),
  "/appreviews": (world, url) => reviewsOf(world.apps?.[Number(url.pathname.split("/")[2])]),
  "/api/storesearch": foundOf,
  "/api/appdetails": appDetails,
};

function answerFor(world: StoreWorld, url: URL): NetworkResponse {
  const path = url.pathname.split("/").slice(0, 3).join("/");
  const answer = ANSWERS[path] ?? ANSWERS[path.split("/").slice(0, 2).join("/")];
  return answer ? json(answer(world, url)) : { status: 404, headers: {}, body: "" };
}

async function answerTo(
  world: StoreWorld,
  outcomeOf: (address: string) => Outcome | undefined,
  address: string,
  sent: string[],
): Promise<NetworkResponse> {
  const url = new URL(address);
  if (url.protocol !== "https:" || !NETWORK_HOSTS.includes(url.hostname))
    throw new NetworkError("refused");
  sent.push(address);
  const outcome = outcomeOf(address);
  if (typeof outcome === "string") throw new NetworkError(outcome);
  if (typeof outcome === "number") return { status: outcome, headers: {}, body: "" };
  return answerFor(world, url);
}

export function fakeStore(world: StoreWorld = {}): FakeStore {
  const sent: string[] = [];
  const failing = new Map<string, Outcome>();
  const outcomeOf = (address: string) => [...failing].find(([part]) => address.includes(part))?.[1];
  const store: FakeStore = {
    sent,
    wishlistCalls: 0,
    fail(part, outcome) {
      if (outcome === undefined) failing.delete(part);
      else failing.set(part, outcome);
    },
    request: async ({ address }) => answerTo(world, outcomeOf, address, sent),
    async wishlist() {
      store.wishlistCalls += 1;
      if (typeof world.wishlist === "string") throw new NetworkError(world.wishlist);
      return world.wishlist ?? [];
    },
    async country() {
      return world.country;
    },
  };
  return store;
}

/** The seven searches the store source asks, by query without the country. */
export const SEARCHES = [
  "specials=1&json=1&count=100&start=0",
  "specials=1&json=1&count=100&start=100",
  "specials=1&json=1&count=100&start=200",
  "maxprice=free&json=1&count=200",
  "specials=1&maxprice=free&json=1&count=200",
  "category2=18&json=1&count=200",
  "json=1&count=100",
] as const;
