// The wishlist, read by the place with the user's session: its record, one call at a time, and
// a pause after a call fails.
import { type EnvironmentPort, type Logger, NetworkError, type NetworkPort } from "../ports";
import { AGES, keptIds, type Whole } from "./records";
import type { Failure } from "./store-api";

const CALL_MS = 35_000;
const TIMED_OUT_PAUSE = 2 * 60_000;
const FAILED_PAUSE = 10 * 60_000;

export type WishlistAnswer = { readonly ids: readonly number[] } | { readonly failure: Failure };

export const decodeIds = (raw: unknown): readonly number[] | undefined =>
  Array.isArray(raw) ? raw.map(Number).filter(Number.isFinite) : undefined;

const timedOut = (error: unknown) => error instanceof NetworkError && error.reason === "timed-out";
const offline = (error: unknown) => error instanceof NetworkError && error.reason === "offline";
const failureOf = (error: unknown): Failure =>
  timedOut(error) || offline(error) ? "offline" : "error";

interface Reader {
  readonly network: NetworkPort | undefined;
  readonly record: Whole<readonly number[]>;
  readonly environment: EnvironmentPort;
  readonly log?: Logger;
  /** Until when calls wait after a failure, which failure, and the pause already logged. */
  pause: { until: number; failure: Failure; logged: number };
}

const now = (r: Reader) => r.environment.clock.now();

// The place's call within its time, rejecting as a time-out past it.
function call(r: Reader, read: () => Promise<readonly number[]>): Promise<readonly number[]> {
  return new Promise((resolve, reject) => {
    const stop = r.environment.timers.set(CALL_MS, () =>
      reject(new NetworkError("timed-out", "the wishlist took too long")),
    );
    read().then(resolve, reject).finally(stop);
  });
}

async function orKept(r: Reader, failure: Failure): Promise<WishlistAnswer> {
  const kept = await r.record.read(now(r));
  return kept ? { ids: kept } : { failure };
}

function failed(r: Reader, failure: Failure, reason: string): Promise<WishlistAnswer> {
  r.log?.warn("the wishlist gave no games", { reason });
  return orKept(r, failure);
}

// A paused wishlist tells the log once per pause.
function paused(r: Reader): Promise<WishlistAnswer> {
  if (r.pause.logged !== r.pause.until)
    r.log?.warn("the wishlist gave no games", { reason: "paused" });
  r.pause.logged = r.pause.until;
  return orKept(r, r.pause.failure);
}

function rejected(r: Reader, error: unknown): Promise<WishlistAnswer> {
  const until = now(r) + (timedOut(error) ? TIMED_OUT_PAUSE : FAILED_PAUSE);
  r.pause = { until, failure: failureOf(error), logged: until };
  return failed(r, r.pause.failure, String(error));
}

async function answered(r: Reader, ids: readonly number[]): Promise<WishlistAnswer> {
  if (!ids.length) return failed(r, "error", "the wishlist answered no games");
  await r.record.write([...ids], now(r));
  return { ids };
}

function read(r: Reader): Promise<WishlistAnswer> {
  const wishlist = r.network?.wishlist?.bind(r.network);
  if (!wishlist) return failed(r, "error", "no wishlist where the plugin runs");
  return call(r, wishlist).then(
    (ids) => answered(r, ids),
    (error: unknown) => rejected(r, error),
  );
}

export function wishlistReader(o: Omit<Reader, "pause">) {
  const r: Reader = { ...o, pause: { until: 0, failure: "error", logged: 0 } };
  let running: Promise<WishlistAnswer> | undefined;
  return {
    /** What the record of any age holds, without a call. */
    kept: () => keptIds(r.record, now(r), AGES.wishlist, (ids) => ids),
    async ids(): Promise<WishlistAnswer> {
      const kept = await r.record.read(now(r), AGES.wishlist);
      if (kept) return { ids: kept };
      if (now(r) < r.pause.until) return paused(r);
      running ??= read(r).finally(() => {
        running = undefined;
      });
      return running;
    },
  };
}

export type WishlistReader = ReturnType<typeof wishlistReader>;
