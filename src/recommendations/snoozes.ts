// The recommendations the user put off with "Not now", by account: a game from one provider stays
// out until its time is up, or for good. Kept on the device, under the account's key.
import type { AccountPort, EnvironmentPort, StoragePort } from "../ports";

export const SNOOZE_KEY = "recommendations-snoozed-v1";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long "Not now" keeps a game out; 0 is for good. */
export const SNOOZE_SPANS = {
  day: DAY_MS,
  week: 7 * DAY_MS,
  month: 30 * DAY_MS,
  never: 0,
} as const;
export type SnoozeSpan = keyof typeof SNOOZE_SPANS;
export const DEFAULT_SNOOZE: SnoozeSpan = "week";

// Until when each pair stays out, by account key; 0 is for good.
type Kept = Record<string, Record<string, number>>;

export interface Snoozes {
  /** Whether the provider's recommendation of the game is put off now. */
  held(providerId: string, appId: number): boolean;
  /** Puts it off; returns the call that brings it back. */
  put(providerId: string, appId: number, span: SnoozeSpan): () => void;
  /** Hears every change; returns its cancel. */
  subscribe(listener: () => void): () => void;
  /** Settles once the kept record is read. */
  readonly ready: Promise<void>;
}

export interface SnoozesOptions {
  readonly storage: StoragePort;
  readonly clock: EnvironmentPort["clock"];
  readonly account?: AccountPort;
}

const pairOf = (providerId: string, appId: number) => `${providerId}:${appId}`;
const isKept = (raw: unknown): raw is Kept => typeof raw === "object" && raw !== null;

// The record without the spans that ended.
function standing(kept: Kept, now: number): Kept {
  return Object.fromEntries(
    Object.entries(kept).map(([account, pairs]) => [
      account,
      Object.fromEntries(
        Object.entries(isKept(pairs) ? pairs : {}).filter(
          ([, until]) => typeof until === "number" && (until === 0 || until > now),
        ),
      ),
    ]),
  );
}

export function snoozes(o: SnoozesOptions): Snoozes {
  let kept: Kept = {};
  const listeners = new Set<() => void>();
  const accountKey = () => o.account?.current() ?? "";
  const mine = () => kept[accountKey()] ?? {};
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const save = (next: Kept) => {
    kept = standing(next, o.clock.now());
    tell();
    void o.storage.write(SNOOZE_KEY, kept).catch(() => {});
  };
  const ready = o.storage
    .read(SNOOZE_KEY)
    .then((raw) => {
      kept = { ...(isKept(raw) ? standing(raw, o.clock.now()) : {}), ...kept };
      tell();
    })
    .catch(() => {});
  return {
    held(providerId, appId) {
      const until = mine()[pairOf(providerId, appId)];
      return until !== undefined && (until === 0 || until > o.clock.now());
    },
    put(providerId, appId, span) {
      const account = accountKey();
      const pair = pairOf(providerId, appId);
      const until = span === "never" ? 0 : o.clock.now() + SNOOZE_SPANS[span];
      save({ ...kept, [account]: { ...mine(), [pair]: until } });
      return () => {
        const { [pair]: _, ...rest } = kept[account] ?? {};
        save({ ...kept, [account]: rest });
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ready,
  };
}
