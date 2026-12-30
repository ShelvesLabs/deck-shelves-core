// The alerts feature: they run only while the switch, the plugin, the account, this copy and an
// enabled alert allow it, one session per account; their states, their history and their commands.
import type { StoragePort } from "../ports";
import type { SettingsDocument } from "../settings/model";
import { type AccountRecords, EMPTY_RECORDS, type HistoryEntry, recordBook } from "./records";
import {
  type Alert,
  type AlertTarget,
  alertsOf,
  needsOnline,
  requestOf,
  targetOf,
} from "./requests";
import { alertSession, type Session, type SessionOptions } from "./session";
import { toastPace } from "./telling";

type Doc = Record<string, unknown>;

interface Reading<T> {
  current(): T;
  subscribe(listener: () => void): () => void;
}

/** Why the alerts do not run, in the order they are asked. */
export type StopReason = "switch" | "plugin" | "safe_mode" | "account" | "copy" | "storage";

/** What an alert shows, never saved. */
export type AlertState =
  | { readonly kind: "off" | "waiting" | "behind" | "needs_online" | "too_many" | "target_missing" }
  | { readonly kind: "stopped"; readonly reason: StopReason }
  | { readonly kind: "checked"; readonly at: number }
  | { readonly kind: "unavailable"; readonly state: string; readonly reason?: string };

export interface AlertsOptions
  extends Omit<SessionOptions, "account" | "book" | "pace" | "reenabled" | "changed" | "document"> {
  readonly document: Reading<SettingsDocument | undefined>;
  readonly storage?: StoragePort;
  /** The account's key; none while it is unknown. */
  readonly account: Reading<string | undefined>;
  readonly safeMode: Reading<boolean>;
  /** Whether this copy holds the `alerts` effect. */
  readonly held: Reading<boolean>;
}

const doc = (o: AlertsOptions) => o.document.current() as Doc | undefined;

const enabledIds = (d: Doc | undefined) =>
  new Set(
    alertsOf(d)
      .filter((a) => a.enabled !== false)
      .map((a) => a.id),
  );

const GATES: readonly (readonly [StopReason, (o: AlertsOptions) => boolean])[] = [
  ["switch", (o) => doc(o)?.alertsEnabled !== false],
  ["plugin", (o) => doc(o)?.enabled === true],
  ["safe_mode", (o) => !o.safeMode.current()],
  // The account is never known without storage, so the storage says why first.
  ["storage", (o) => o.storage !== undefined],
  ["account", (o) => !!o.account.current()],
  ["copy", (o) => o.held.current()],
];

/** Why the alerts do not run now; none while they run or while no alert is enabled. */
export const stopReason = (o: AlertsOptions): StopReason | undefined =>
  GATES.find(([, open]) => !open(o))?.[0];

function keptState(records: AccountRecords, id: string): AlertState {
  const last = records.alerts[id]?.last;
  if (!last) return { kind: "waiting" };
  if (last.state === "checked") return { kind: "checked", at: last.at };
  if (last.state === "too_many") return { kind: "too_many" };
  return {
    kind: "unavailable",
    state: last.state,
    ...(last.reason ? { reason: last.reason } : {}),
  };
}

function heardBy() {
  const listeners = new Set<() => void>();
  return {
    add(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    tell() {
      for (const listener of [...listeners]) listener();
    },
  };
}

export function createAlerts(o: AlertsOptions) {
  const heard = heardBy();
  const pace = toastPace();
  const reenabled = new Set<string>();
  const book = o.storage && recordBook(o.storage);
  let session: Session | undefined;
  let sessionKey = "";
  let wasEnabled = enabledIds(doc(o));
  let shown: AccountRecords | undefined;
  let ended = false;

  // Alerts enabled again start from their set at their next check.
  function noteEnabled() {
    const now = enabledIds(doc(o));
    for (const id of now) if (!wasEnabled.has(id)) reenabled.add(id);
    wasEnabled = now;
  }

  function keyNow(): string {
    if (ended || stopReason(o) || enabledIds(doc(o)).size === 0) return "";
    return o.account.current() ?? "";
  }

  function startSession(account: string): Session | undefined {
    if (!book) return undefined;
    return alertSession({
      ...o,
      document: () => doc(o),
      account,
      book,
      pace,
      reenabled,
      changed: heard.tell,
    });
  }

  function follow() {
    noteEnabled();
    const key = keyNow();
    if (key === sessionKey) {
      session?.refresh();
      return heard.tell();
    }
    session?.end();
    pace.forget();
    sessionKey = key;
    session = key ? startSession(key) : undefined;
    heard.tell();
  }

  const stops = [o.document, o.account, o.safeMode, o.held].map((r) => r.subscribe(follow));
  follow();

  const recordsNow = () => session?.records() ?? shown ?? EMPTY_RECORDS;

  const readsOnline = (alert: Alert) => {
    const request = requestOf(doc(o), alert);
    return request !== undefined && needsOnline(request) && !o.online();
  };

  // The first that holds says the state; the last check's otherwise.
  const STATES: readonly ((alert: Alert, at: number) => AlertState | undefined)[] = [
    (alert) => (alert.enabled === false ? { kind: "off" } : undefined),
    (alert) => (targetOf(doc(o), alert.target) ? undefined : { kind: "target_missing" }),
    () => {
      const reason = stopReason(o);
      return reason ? { kind: "stopped", reason } : undefined;
    },
    (alert) => (readsOnline(alert) ? { kind: "needs_online" } : undefined),
    (alert, at) => (session?.behind(alert.id, at) ? { kind: "behind" } : undefined),
  ];

  const stateOf = (alert: Alert, at: number): AlertState =>
    STATES.reduce<AlertState | undefined>((found, test) => found ?? test(alert, at), undefined) ??
    keptState(recordsNow(), alert.id);

  // While the alerts do not run, the history read for the tab is cleared in place.
  function clearShown() {
    const account = o.account.current();
    if (!shown || !book || !account) return;
    shown = { ...shown, history: [] };
    void book.write(account, shown);
    heard.tell();
  }

  return {
    /** Each alert's state now. */
    states(): ReadonlyMap<string, AlertState> {
      const at = o.environment.clock.now();
      return new Map(alertsOf(doc(o)).map((a) => [a.id, stateOf(a, at)]));
    },
    /** The account's history, newest first. */
    history: (): readonly HistoryEntry[] => recordsNow().history,
    /** Reads the history once while the alerts do not run, for the Alerts tab. */
    async load(): Promise<void> {
      const account = o.account.current();
      if (session || !book || !account) return;
      shown = await book.read(account);
      heard.tell();
    },
    /** Why the alerts do not run; none while they may. */
    stopped: () => stopReason(o),
    checkNow: (id: string) => session?.checkNow(id),
    clearHistory: () => (session ? session.clearHistory() : clearShown()),
    subscribe: heard.add,
    teardown() {
      ended = true;
      for (const stop of stops) stop();
      session?.end();
      session = undefined;
    },
  };
}

export type Alerts = ReturnType<typeof createAlerts>;
export type { Alert, AlertTarget };
