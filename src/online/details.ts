// The store details of a library game, for what the place does not give: metacritic, the share of
// positive reviews and the release for the sorts, the platforms for the system's compatibility, and
// the short description. A shortcut is looked up by its name first.
import type { LibraryApp, StoragePort, SystemName } from "../ports";
import { AGES, type PerGame, perGame } from "./records";
import { at, type StoreApi } from "./store-api";

export interface Platforms {
  readonly windows: boolean;
  readonly mac: boolean;
  readonly linux: boolean;
}

export interface StoreDetails {
  readonly metacritic?: number;
  readonly reviewPercent?: number;
  /** Milliseconds since the epoch, to the second. */
  readonly released?: number;
  readonly platforms?: Platforms;
  /** As the store sends it, with its HTML entities. */
  readonly short?: string;
}

/** The games a request asks about: an id, and a shortcut's name. */
export type Asked = Pick<LibraryApp, "appId" | "name" | "kind">;

const REQUEST_MS = 6000;

const shortcut = (app: Asked) => app.kind === "shortcut";
const nameKey = (name: string) => name.trim().toLowerCase();

/** Where a game's details are kept: by id, or by name for a shortcut. */
export const detailsKey = (app: Asked) =>
  shortcut(app) ? `name:${nameKey(app.name)}` : `app:${app.appId}`;

const numberOf = (value: unknown) => (typeof value === "number" ? value : undefined);

function releasedOf(data: unknown): number | undefined {
  const date = at(data, "release_date", "date");
  const ms = typeof date === "string" && date ? Date.parse(date) : Number.NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) * 1000 : undefined;
}

function platformsOf(data: unknown): Platforms | undefined {
  const given = at(data, "platforms");
  if (typeof given !== "object" || given === null) return undefined;
  return { windows: !!at(given, "windows"), mac: !!at(given, "mac"), linux: !!at(given, "linux") };
}

function shortOf(data: unknown): string | undefined {
  const text = at(data, "short_description");
  return typeof text === "string" && text ? text : undefined;
}

/** The details in one app's answer; none without its data. */
export function detailsOf(answer: unknown, id: number): StoreDetails {
  const data = at(answer, String(id), "data");
  if (!data) return {};
  return {
    metacritic: numberOf(at(data, "metacritic", "score")),
    released: releasedOf(data),
    platforms: platformsOf(data),
    short: shortOf(data),
  };
}

/** The share of positive reviews, as a whole percent; none without reviews. */
export function reviewShare(answer: unknown): number | undefined {
  const total = Number(at(answer, "query_summary", "total_reviews") ?? 0);
  const positive = Number(at(answer, "query_summary", "total_positive") ?? 0);
  return total > 0 ? Math.round((positive / total) * 100) : undefined;
}

function firstId(items: unknown): number {
  const id = Number(Array.isArray(items) ? at(items, 0, "id") : 0);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

const decodeDetails = (raw: unknown) =>
  typeof raw === "object" && raw !== null ? (raw as StoreDetails) : undefined;
const decodeId = (raw: unknown) => (typeof raw === "number" ? raw : undefined);

/** The platform the store names for a system; Linux for SteamOS and without one. */
export function platformOf(system: SystemName | undefined): keyof Platforms {
  if (system === "windows") return "windows";
  return system === "macos" ? "mac" : "linux";
}

interface Parts {
  readonly api: StoreApi;
  readonly record: PerGame<StoreDetails, string>;
  readonly ids: PerGame<number, string>;
  readonly now: () => number;
}

// Both answers, or none when either gets no answer.
async function askStore(api: StoreApi, id: number): Promise<StoreDetails | undefined> {
  const [details, reviews] = await Promise.all([
    api.get(
      `/api/appdetails?appids=${id}&filters=metacritic,release_date,platforms,basic&l=en&cc=us`,
      REQUEST_MS,
    ),
    api.get(`/appreviews/${id}?json=1&language=all&purchase_type=all&num_per_page=0`, REQUEST_MS),
  ]);
  if (!("json" in details) || !("json" in reviews)) return undefined;
  return { ...detailsOf(details.json, id), reviewPercent: reviewShare(reviews.json) };
}

// A shortcut's store id from its name: 0 when the store has none, undefined without an answer.
async function lookUp(p: Parts, name: string): Promise<number | undefined> {
  const key = nameKey(name);
  if (!key) return 0;
  const kept = p.ids.get(key, p.now());
  if (kept !== undefined) return kept;
  const path = `/api/storesearch/?term=${encodeURIComponent(name)}&cc=us&l=en`;
  const fetched = await p.api.get(path, REQUEST_MS);
  if (!("json" in fetched)) return undefined;
  const found = firstId(at(fetched.json, "items"));
  await p.ids.put([[key, found]], p.now());
  return found;
}

async function ask(p: Parts, app: Asked): Promise<StoreDetails | undefined> {
  const id = shortcut(app) ? await lookUp(p, app.name) : app.appId;
  if (id === undefined) return undefined;
  const found = id ? await askStore(p.api, id) : {};
  if (found) await p.record.put([[detailsKey(app), found]], p.now());
  return found;
}

export interface Details {
  readonly record: PerGame<StoreDetails, string>;
  readonly ids: PerGame<number, string>;
  /** The details kept for a game within their age. */
  entry(app: Asked): StoreDetails | undefined;
  /** Asks, all at once, the details of the games with none kept; the ids of those it kept. */
  load(apps: readonly Asked[]): Promise<number[]>;
  /** A game's details, kept or asked; none without an answer. */
  of(app: Asked): Promise<StoreDetails | undefined>;
  ready(): Promise<void>;
}

export function storeDetails(
  storage: StoragePort | undefined,
  api: StoreApi,
  now: () => number,
): Details {
  const record = perGame<StoreDetails, string>(
    storage,
    "online-details-v1",
    AGES.details,
    decodeDetails,
  );
  const ids = perGame<number, string>(storage, "online-store-ids-v1", AGES.storeIds, decodeId);
  const parts: Parts = { api, record, ids, now };
  // A game asked again while its requests run joins them.
  const asking = new Map<string, Promise<StoreDetails | undefined>>();
  const entry = (app: Asked) => record.get(detailsKey(app), now());
  function of(app: Asked): Promise<StoreDetails | undefined> {
    const kept = entry(app);
    if (kept) return Promise.resolve(kept);
    const key = detailsKey(app);
    const running = asking.get(key) ?? ask(parts, app).finally(() => asking.delete(key));
    asking.set(key, running);
    return running;
  }
  const ready = async () => {
    await Promise.all([record.ready(), ids.ready()]);
  };
  return {
    record,
    ids,
    entry,
    of,
    ready,
    async load(apps) {
      await ready();
      const asked = apps.filter((app) => !entry(app));
      const found = await Promise.all(asked.map(of));
      return asked.flatMap((app, i) => (found[i] ? [app.appId] : []));
    },
  };
}
