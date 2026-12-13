// The toasts the screens showed in this activation, newest first, for the client's Notifications
// tab to list again.
import type { ToastKind } from "../../ports";
import type { Presentation } from "../facade";

export interface ShownToast {
  readonly title: string;
  readonly body: string;
  readonly kind: ToastKind;
  readonly at: number;
  readonly onActivate?: () => void;
}

const KEPT = 20;

function toastHistory() {
  let entries: readonly ShownToast[] = [];
  const listeners = new Set<() => void>();
  return {
    current: () => entries,
    add(entry: ShownToast) {
      entries = [entry, ...entries].slice(0, KEPT);
      for (const listener of [...listeners]) listener();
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
