// The store's screenshots of the games a caller names, for the screensaver: one game to a request,
// as the store answers no more with screenshots, a few requests at a time, under the store pause.
import type { StoragePort } from "../ports";
import { AGES, type PerGame, perGame } from "./records";
import { at, type StoreApi } from "./store-api";

const MOST = 60;
const AT_ONCE = 3;
const REQUEST_MS = 5000;

const decode = (raw: unknown) =>
  Array.isArray(raw) && raw.every((x) => typeof x === "string") ? (raw as string[]) : undefined;

/** The full-size addresses in one game's answer; none is an answer too. */
export function addressesOf(answer: unknown, id: number): string[] {
  const rows = at(answer, String(id), "data", "screenshots");
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => at(row, "path_full"))
    .filter((u): u is string => typeof u === "string" && !!u);
}

const kept = (shots: readonly string[] | undefined, id: number) =>
  shots ? [[id, shots] as const] : [];

export interface Screenshots {
  readonly record: PerGame<readonly string[]>;
  /** The kept addresses of each game named, asking first for those with none kept. */
  of(ids: readonly number[]): Promise<ReadonlyMap<number, readonly string[]>>;
}

export function storeScreenshots(
  storage: StoragePort | undefined,
  api: StoreApi,
  now: () => number,
): Screenshots {
  const record = perGame<readonly string[]>(
    storage,
    "online-screenshots-v1",
    AGES.screenshots,
    decode,
  );

  // A failed request keeps nothing, so its game is asked again on a later call.
  async function ask(id: number) {
    const fetched = await api.get(
      `/api/appdetails?appids=${id}&filters=screenshots`,
      REQUEST_MS,
      true,
    );
    if ("json" in fetched) await record.put([[id, addressesOf(fetched.json, id)]], now());
  }

  // One of the requests running at once: takes games from the shared queue while the pause allows.
  async function drain(queue: number[]) {
    while (queue.length && !api.paused()) await ask(queue.shift() as number);
  }

  return {
    record,
    async of(ids) {
      await record.ready();
      const missing = ids.filter((id) => record.get(id, now()) === undefined).slice(0, MOST);
      await Promise.all(Array.from({ length: AT_ONCE }, () => drain(missing)));
      return new Map(ids.flatMap((id) => kept(record.get(id, now()), id)));
    },
  };
}
