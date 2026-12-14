// The toasts the screens showed in this activation, newest first, for the client's Notifications
// tab to list again.
import type { ToastKind } from "../../ports";
import type { Presentation } from "../facade";

export interface ShownToast {
  readonly id: number;
  readonly title: string;
  readonly body: string;
  readonly kind: ToastKind;
  readonly at: number;
  readonly seen: boolean;
  readonly onActivate?: () => void;
}

export type NewToast = Omit<ShownToast, "id" | "seen">;

const KEPT = 20;

function toastHistory() {
  let entries: readonly ShownToast[] = [];
  let next = 1;
  const listeners = new Set<() => void>();
  const keep = (now: readonly ShownToast[]) => {
    entries = now;
    for (const listener of [...listeners]) listener();
  };
  return {
    current: () => entries,
    add(entry: NewToast) {
      keep([{ ...entry, id: next++, seen: false }, ...entries].slice(0, KEPT));
    },
    remove(id: number) {
      keep(entries.filter((entry) => entry.id !== id));
    },
    clear() {
      if (entries.length > 0) keep([]);
    },
    markSeen() {
      if (entries.some((entry) => !entry.seen))
        keep(entries.map((entry) => ({ ...entry, seen: true })));
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ToastHistory = ReturnType<typeof toastHistory>;

const histories = new WeakMap<Presentation, ToastHistory>();

/** The activation's history: one per facade, made at its first toast or read. */
export function historyOf(facade: Presentation): ToastHistory {
  let history = histories.get(facade);
  if (!history) {
    history = toastHistory();
    histories.set(facade, history);
  }
  return history;
}
