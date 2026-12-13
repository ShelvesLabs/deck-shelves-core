// When each alert is due and which one checks next: each at most once in 15 minutes unless asked or
// changed, none in the first two minutes of an activation, 60 checks an hour in all, the one
// checked longest ago first.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The least time between two checks of one alert, unless asked or changed. */
const GAP = 15 * MINUTE;
/** No check in the first two minutes of an activation. */
export const WARM_UP = 2 * MINUTE;
const PER_HOUR = 60;

export interface ScheduleOptions {
  readonly startedAt: number;
  /** When the alert was last checked; minus infinity for never. */
  readonly lastAt: (id: string) => number;
}

/** What to do now: check one alert, wait some time, or nothing until something is due. */
export type Next = { readonly id: string } | { readonly wait: number } | undefined;

export function dueBook(o: ScheduleOptions) {
  const due = new Map<string, number>();
  const forced = new Set<string>();
  let runs: number[] = [];

  function readyAt(id: string): number {
    const gap = forced.has(id) ? -Infinity : o.lastAt(id) + GAP;
    return Math.max(due.get(id) ?? Infinity, gap, o.startedAt + WARM_UP);
  }

  function budgetAt(at: number): number {
    runs = runs.filter((t) => t > at - HOUR);
    return runs.length < PER_HOUR ? at : (runs[0] ?? at) + HOUR;
  }

  const oldestFirst = (a: string, b: string) => o.lastAt(a) - o.lastAt(b);

  return {
    /** Due from `at`, or earlier when it already was. */
    mark(id: string, at: number) {
      due.set(id, Math.min(due.get(id) ?? Infinity, at));
    },
    /** Asked by the user, or changed: past the gap. */
    force: (id: string) => forced.add(id),
    /** Checked, or no longer to check. */
    drop(id: string) {
      due.delete(id);
      forced.delete(id);
    },
    keepOnly(ids: ReadonlySet<string>) {
      for (const id of [...due.keys()]) if (!ids.has(id)) this.drop(id);
    },
    isDue: (id: string, at: number) => (due.get(id) ?? Infinity) <= at,
    dueNow: (at: number) => [...due].filter(([, t]) => t <= at).map(([id]) => id),
    /** Due for more than an hour. */
    behind: (id: string, at: number) => (due.get(id) ?? Infinity) <= at - HOUR,
    ran: (at: number) => void runs.push(at),
    next(at: number): Next {
      const times = [...due.keys()].map((id) => [id, readyAt(id)] as const);
      const earliest = Math.max(Math.min(...times.map(([, t]) => t)), budgetAt(at));
      if (!Number.isFinite(earliest)) return undefined;
      if (earliest > at) return { wait: earliest - at };
      const ready = times.filter(([, t]) => t <= at).map(([id]) => id);
      return { id: ready.sort(oldestFirst)[0] as string };
    },
  };
}

export type DueBook = ReturnType<typeof dueBook>;
