// The renderer's settings store: the shown document, its cache, the file read, saves and change
// notifications. The newest change the user made is the one that survives.
import {
  BackendError,
  type BackendPort,
  type EnvironmentPort,
  type Logger,
  type StoragePort,
} from "../ports";
import { canonical, defaultSettings, parseSettings, type SettingsDocument, stamp } from "./model";

export const CACHE_KEY = "settings-cache-v1";
export const LAST_SAVE_KEY = "settings-last-save-ok";
/** The marker a fixture build puts on every document it caches or shares. */
export const FIXTURE_TAG = "fixtureData";

const FIRST_READ_MS = 8_000;
const KEPT_READ_MS = 2_000;
const BACKGROUND_READ_MS = 5_000;
const SAVE_MS = 8_000;
const EARLY_SAVE_WAIT_MS = 10_000;
const RETRY_MS = [500, 1_000, 2_000, 4_000, 4_000, 4_000, 4_000, 4_000, 4_000, 4_000];

type Listener = (doc: SettingsDocument) => void;
type Settle = (ok: boolean) => void;

export interface SettingsStoreOptions {
  readonly backend: BackendPort;
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
  readonly log?: Logger;
  /** Whether this copy is the one that acts in the session, now. */
  readonly isActingCopy: () => boolean;
  /** This device's id, for the game lists' stamps. */
  readonly deviceId: () => string;
  /** A development build that runs on fixture data. */
  readonly fixtureBuild?: boolean;
}

export interface SaveOptions {
  /** The document comes from another device and already carries its clocks. */
  readonly fromAnotherDevice?: boolean;
}

export interface SettingsStore {
  /** The shown document, or undefined before the first one. */
  current(): SettingsDocument | undefined;
  /** Delivers the shown document now, when there is one, and every change after it. */
  subscribe(listener: Listener): () => void;
  /** Shows the cached document and reads the file. */
  start(): Promise<void>;
  /** Reads the file again; the answer is taken only when nothing newer came meanwhile. */
  refresh(): Promise<void>;
  /** Shows the document at once and writes it; true when the write succeeded. */
  save(doc: SettingsDocument, options?: SaveOptions): Promise<boolean>;
  /** Shows a document the backend already holds, as a restore gives it, without writing it. */
  show(doc: SettingsDocument): void;
  /** Asks for a safety snapshot of the given kind with the next write. */
  requestSnapshot(kind: string): void;
  fileRead(): boolean;
  onFileRead(listener: () => void): () => void;
  /** Reads the file now, unless it has been read or is being read. */
  readFile(): void;
  /** Whether the backend recovered the settings from a copy; asked once. */
  wasRecovered(): Promise<boolean>;
  stop(): void;
}

type Doc = Record<string, unknown>;

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const { backend, storage, environment, log } = options;
  const fixture = options.fixtureBuild === true;
  const listeners = new Set<Listener>();
  const fileListeners = new Set<() => void>();
  const cancels = new Set<() => void>();

  let shown: SettingsDocument | undefined;
  let isRead = false;
  // The fields early saves changed; undefined marks a field they removed.
  let early: { fields: Map<string, unknown>; settle: Settle[] } | undefined;
  let snapshot: string | undefined;
  let unconfirmed = false;
  let waiting: { doc: SettingsDocument; settle: Settle[] } | undefined;
  let writing = false;
  let fileReading = false;
  let adoptions = 0;
  let changes = 0;
  let retries = 0;
  let recovered: Promise<boolean> | undefined;
  let stopped = false;
  // Every write names this store and its number, so the backend can refuse one that a later write
  // overtook while the renderer had given up on it.
  const session = (environment.random ?? Math.random)().toString(36).slice(2);
  let sent = 0;

  function later(ms: number, run: () => void): () => void {
    const cancel = environment.timers.set(ms, () => {
      cancels.delete(cancel);
      if (!stopped) run();
    });
    cancels.add(cancel);
    return () => {
      cancels.delete(cancel);
      cancel();
    };
  }

  // The cache is only a shortcut: a read that fails, throws or has no answer within its limit
  // counts as nothing kept, and the file read decides.
  function kept(key: string): Promise<unknown> {
    if (!storage) return Promise.resolve(undefined);
    return new Promise((settle) => {
      const cancel = environment.timers.set(KEPT_READ_MS, () => settle(undefined));
      Promise.resolve()
        .then(() => storage.read(key))
        .then(settle, () => settle(undefined))
        .finally(cancel);
    });
  }

  function within<T>(work: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const cancel = later(ms, () => reject(new BackendError("timed-out")));
      work.then(resolve, reject).finally(cancel);
    });
  }

  // A normal build drops the fixture tag from what it loads and saves; a fixture build adds it.
  function tagged(doc: SettingsDocument): SettingsDocument {
    const { [FIXTURE_TAG]: _tag, ...rest } = doc;
    return fixture ? { ...rest, [FIXTURE_TAG]: true } : rest;
  }

  function show(next: SettingsDocument, standIn = false): void {
    if (shown && canonical(shown) === canonical(next)) return;
    shown = next;
    changes += 1;
    if (!standIn) void storage?.write(CACHE_KEY, tagged(next));
    for (const listener of Array.from(listeners)) {
      if (listeners.has(listener)) deliver(listener, next);
    }
  }

  function deliver(listener: Listener, doc: SettingsDocument): void {
    try {
      listener(doc);
    } catch (error) {
      log?.warn("settings: a change listener failed", { error: String(error) });
    }
  }

  function markRead(): void {
    if (isRead) return;
    isRead = true;
    const called = Array.from(fileListeners);
    fileListeners.clear();
    for (const listener of called) listener();
  }

  function parse(raw: unknown): SettingsDocument {
    const { document, issues } = parseSettings(raw, shown);
    if (issues.length > 0) {
      log?.warn("settings: the document did not fit the model", { issues: issues.slice(0, 5) });
    }
    return tagged(document);
  }

  function argsOf(doc: SettingsDocument, kind: string | undefined) {
    sent += 1;
    const origin = { session, order: sent };
    return kind ? { settings: doc, snapshot: kind, origin } : { settings: doc, origin };
  }

  function logSave(ok: boolean, kind: string | undefined) {
    if (!ok) return log?.warn("settings: the save did not go through");
    log?.debug("settings: saved", { snapshot: kind });
  }

  const logRead = (doc: SettingsDocument) =>
    log?.debug("settings: read", { shelves: Array.isArray(doc.shelves) ? doc.shelves.length : 0 });

  async function send(doc: SettingsDocument): Promise<boolean> {
    const kind = snapshot;
    const ok = await within(backend.call("set_settings", argsOf(doc, kind)), SAVE_MS).then(
      (answer) => answer === true,
      () => false,
    );
    if (ok && snapshot === kind) snapshot = undefined;
    if (!stopped) void storage?.write(LAST_SAVE_KEY, ok);
    logSave(ok, kind);
    return ok;
  }

  async function drain(): Promise<void> {
    while (waiting && !stopped) {
      const { doc, settle } = waiting;
      waiting = undefined;
      writing = true;
      unconfirmed = true;
      const ok = await send(doc);
      writing = false;
      if (!waiting) unconfirmed = !ok;
      for (const done of settle) done(ok);
    }
  }

  // One write in flight; the latest document waits, and every caller it replaced settles with it.
  function write(doc: SettingsDocument): Promise<boolean> {
    return new Promise((settle) => {
      if (waiting) {
        waiting.doc = doc;
        waiting.settle.push(settle);
        return;
      }
      waiting = { doc, settle: [settle] };
      if (!writing) void drain();
    });
  }

  function settleWith(callers: readonly Settle[], outcome: Promise<boolean>): void {
    void outcome.then((ok) => {
      for (const done of callers) done(ok);
    });
  }

  function layOver(doc: SettingsDocument, fields: ReadonlyMap<string, unknown>): SettingsDocument {
    const out: Doc = { ...doc };
    for (const [field, value] of fields) {
      if (value === undefined) delete out[field];
      else out[field] = value;
    }
    return out;
  }

  function adoptFirst(answer: unknown): void {
    const pending = early;
    early = undefined;
    const next = parse(answer);
    show(pending ? layOver(next, pending.fields) : next);
    logRead(next);
    markRead();
    if (pending && shown) settleWith(pending.settle, write(shown));
  }

  function adoptLate(answer: unknown): boolean {
    const next = parse(answer);
    if (unconfirmed && shown && canonical(next) !== canonical(shown)) return false;
    show(next);
    return true;
  }

  function retry(ms: number): void {
    if (retries >= RETRY_MS.length) return;
    later(RETRY_MS[retries++] ?? 0, () => void readNow(ms));
  }

  // The first answer of the session is the file read; a later one is taken only when no other
  // answer was taken and the shown document did not change while it was on its way.
  function adopt(answer: unknown, asked: { adoptions: number; changes: number }): boolean {
    if (!isRead) adoptFirst(answer);
    else if (asked.adoptions !== adoptions || asked.changes !== changes) return false;
    else if (!adoptLate(answer)) return false;
    adoptions += 1;
    return true;
  }

  async function readNow(ms: number): Promise<boolean> {
    const asked = { adoptions, changes };
    const first = !isRead;
    if (first) fileReading = true;
    try {
      const answer = await within(backend.call("get_settings", {}), ms);
      return !stopped && adopt(answer, asked);
    } catch (error) {
      if (!stopped && error instanceof BackendError && error.reason === "not-ready") retry(ms);
      return false;
    } finally {
      if (first) fileReading = false;
    }
  }

  function requestRead(): void {
    if (!isRead && !fileReading) void readNow(FIRST_READ_MS);
  }

  function earlySave(next: SettingsDocument): Promise<boolean> {
    const before: Doc = shown ?? {};
    const first = !early;
    const recorded = early ?? { fields: new Map<string, unknown>(), settle: [] };
    early = recorded;
    for (const field of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (canonical(next[field]) !== canonical(before[field]))
        recorded.fields.set(field, next[field]);
    }
    const outcome = new Promise<boolean>((settle) => recorded.settle.push(settle));
    if (first) {
      requestRead();
      later(EARLY_SAVE_WAIT_MS, giveUpWaiting);
    }
    show(next);
    return outcome;
  }

  // The file did not answer in time: it counts as read without a document.
  function giveUpWaiting(): void {
    if (isRead || !early) return;
    const callers = early.settle;
    early = undefined;
    markRead();
    if (shown) settleWith(callers, write(shown));
  }

  async function startFromCache(cached: SettingsDocument, lastSaveOk: unknown): Promise<void> {
    show(cached);
    if (lastSaveOk === false) {
      // The last save of an earlier start failed: the cache is newer than the file.
      markRead();
      unconfirmed = true;
      void write(cached);
    }
    await readNow(BACKGROUND_READ_MS);
  }

  return {
    current: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      if (shown) deliver(listener, shown);
      return () => listeners.delete(listener);
    },
    async start() {
      const [cached, lastSaveOk] = await Promise.all([kept(CACHE_KEY), kept(LAST_SAVE_KEY)]);
      if (stopped) return;
      const usable = cached != null && (fixture || (cached as Doc)[FIXTURE_TAG] !== true);
      if (usable) return startFromCache(parse(cached), lastSaveOk);
      if (!(await readNow(FIRST_READ_MS)) && !shown && !stopped) show(defaultSettings(), true);
    },
    async refresh() {
      await readNow(FIRST_READ_MS);
    },
    save(doc, saveOptions) {
      if (stopped) return Promise.resolve(false);
      const now = environment.clock.now();
      const stamped = saveOptions?.fromAnotherDevice
        ? doc
        : stamp(shown, doc, now, options.deviceId());
      const next = tagged(stamped);
      if (fixture || !options.isActingCopy()) {
        show(next);
        return Promise.resolve(true);
      }
      if (!isRead) return earlySave(next);
      show(next);
      return write(next);
    },
    show(doc) {
      if (!stopped) show(doc);
    },
    requestSnapshot(kind) {
      snapshot = kind;
    },
    fileRead: () => isRead,
    onFileRead(listener) {
      if (isRead) {
        listener();
        return () => {};
      }
      fileListeners.add(listener);
      return () => fileListeners.delete(listener);
    },
    readFile: requestRead,
    wasRecovered() {
      recovered ??= backend.call("was_settings_recovered", {}).then(
        (answer) => answer === true,
        () => false,
      );
      return recovered;
    },
    stop() {
      stopped = true;
      for (const cancel of cancels) cancel();
      cancels.clear();
      listeners.clear();
      fileListeners.clear();
      const unsettled = [...(waiting?.settle ?? []), ...(early?.settle ?? [])];
      waiting = undefined;
      early = undefined;
      for (const done of unsettled) done(false);
    },
  };
}
