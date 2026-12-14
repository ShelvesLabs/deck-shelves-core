// What the core measures of its own cost for the performance section: the start, the Home's
// mount, and counts per minute of what it resolves and draws.
const MINUTE = 60_000;

export interface MeasuresSnapshot {
  readonly startMs?: number;
  readonly mountMs?: number;
  /** The Home's first draw: when it began after the start began, and how long it took. */
  readonly firstMount?: { readonly atMs: number; readonly ms: number };
  readonly mountCards: number;
  readonly mountShelves: number;
  readonly remounts: number;
  readonly subscriptions: number;
  readonly resolutionsPerMinute: number;
  readonly rendersPerMinute: number;
}

export function measures(now: () => number) {
  let startMs: number | undefined;
  let mountMs: number | undefined;
  let firstMount: MeasuresSnapshot["firstMount"];
  const born = now();
  let mountCards = 0;
  let mountShelves = 0;
  let remounts = 0;
  let subscriptions = 0;
  const resolutions: number[] = [];
  const renders: number[] = [];
  const inLastMinute = (times: number[]) => {
    const since = now() - MINUTE;
    while (times.length && (times[0] as number) < since) times.shift();
    return times.length;
  };
  return {
    started(ms: number) {
      startMs = ms;
    },
    mounted(ms: number, cards: number, shelves: number) {
      mountMs = ms;
      firstMount ??= { atMs: Math.max(0, now() - born - ms), ms };
      mountCards = cards;
      mountShelves = shelves;
    },
    remounted() {
      remounts++;
    },
    resolved() {
      resolutions.push(now());
    },
    drawn() {
      renders.push(now());
    },
    /** One more live listener, and the call that takes it away. */
    listening(): () => void {
      subscriptions++;
      let gone = false;
      return () => {
        if (!gone) subscriptions--;
        gone = true;
      };
    },
    snapshot: (): MeasuresSnapshot => ({
      startMs,
      mountMs,
      firstMount,
      mountCards,
      mountShelves,
      remounts,
      subscriptions,
      resolutionsPerMinute: inLastMinute(resolutions),
      rendersPerMinute: inLastMinute(renders),
    }),
  };
}

export type Measures = ReturnType<typeof measures>;
