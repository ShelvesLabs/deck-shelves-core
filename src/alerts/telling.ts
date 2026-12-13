// How a counted check's changes are told: one toast per alert and check, never a game another alert
// told in the last hour, at most three toasts in ten minutes; and every change in the history,
// toast or not.
import type { AccountRecords, HistoryEntry } from "./records";
import { withHistory } from "./records";

/** What the screens word as one alert's toast. */
export interface AlertToast {
  readonly alert: string;
  readonly name: string;
  readonly entries: readonly string[];
  readonly exits: readonly string[];
  /** The alert toasts left out since the last one shown. */
  readonly more: number;
}

export interface Change {
  readonly alert: string;
  readonly name: string;
  readonly entries: readonly number[];
  readonly exits: readonly number[];
}

const HOUR = 3_600_000;
const TOAST_WINDOW = 600_000;
const TOASTS = 3;
const FIRST_GAMES = 20;

type Named = (appId: number) => string;

function historyEntry(
  change: Change,
  kind: HistoryEntry["kind"],
  ids: readonly number[],
  at: number,
  name: Named,
) {
  const games = ids.slice(0, FIRST_GAMES).map((appId) => ({ appId, name: name(appId) }));
  return { at, alert: change.alert, name: change.name, kind, count: ids.length, games };
}

function recorded(records: AccountRecords, change: Change, now: number, name: Named) {
  let next = records;
  if (change.exits.length)
    next = withHistory(next, historyEntry(change, "exit", change.exits, now, name));
  if (change.entries.length)
    next = withHistory(next, historyEntry(change, "entry", change.entries, now, name));
  return next;
}

/** The toasts shown lately, and how many were left out since the last one. */
export function toastPace() {
  let shown: number[] = [];
  let missed = 0;
  return {
    /** Whether a toast may show now; one that may not is counted for the next. */
    take(now: number): number | undefined {
      shown = shown.filter((at) => at > now - TOAST_WINDOW);
      if (shown.length >= TOASTS) {
        missed += 1;
        return undefined;
      }
      shown.push(now);
      const more = missed;
      missed = 0;
      return more;
    },
    forget() {
      shown = [];
      missed = 0;
    },
  };
}

export type ToastPace = ReturnType<typeof toastPace>;

/** The records with the change in the history, and the toast to show, if any. */
export function tell(
  records: AccountRecords,
  change: Change,
  o: { readonly now: number; readonly name: Named; readonly pace: ToastPace },
): { records: AccountRecords; toast?: AlertToast } {
  const { now, name } = o;
  const recent = new Set(records.told.filter(([, at]) => at > now - HOUR).map(([id]) => id));
  const entries = change.entries.filter((id) => !recent.has(id));
  const told = [...records.told, ...entries.map((id) => [id, now] as const)];
  const next = { ...recorded(records, change, now, name), told };
  if (entries.length === 0 && change.exits.length === 0) return { records: next };
  const more = o.pace.take(now);
  if (more === undefined) return { records: next };
  const toast = {
    alert: change.alert,
    name: change.name,
    more,
    entries: entries.map(name),
    exits: change.exits.map(name),
  };
  return { records: next, toast };
}
