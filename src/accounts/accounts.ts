// The signed-in account, known only as a salted key, and the settings kept per account. The id
// the account port gives stays in memory until the key is derived; it is never stored, logged or
// sent.
import type { AccountPort, BackendPort, EnvironmentPort, Logger, StoragePort } from "../ports";
import type { SettingsDocument } from "../settings/model";
import {
  type AccountChoice,
  type AccountQuestion,
  assignOwner,
  chooseForAccount,
  decideAccount,
  isPerAccount,
  otherAccountCount,
  restoreAccount,
  setPerAccount,
} from "./buckets";

export const ACCOUNT_KEY = "account-v1";

const READING_GAP_MS = 5_000;
const READINGS = 4;
const BACKEND_WAIT_MS = 5_000;
const FILE_WAIT_MS = 15_000;
const SALT = /^[0-9a-f]{32}$/;
// Every SteamID64 has these first digits and 17 in all.
const ACCOUNT_ID = /7656119\d{10}/g;

/** The device record of this feature: the salt's mirror, the last key seen, the key last synced. */
interface AccountState {
  readonly salt: string;
  readonly last?: string;
  readonly synced?: string;
  readonly switched?: boolean;
}

/** What the account store needs of the settings store. */
export interface AccountsStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
  requestSnapshot(kind: string): void;
  fileRead(): boolean;
  onFileRead(listener: () => void): () => void;
  readFile(): void;
}

export type AccountEvent =
  /** Another account signed in while the settings are shared by the device. */
  | { readonly kind: "switched" }
  /** The signed-in account's own settings came back. */
  | { readonly kind: "restored" }
  | { readonly kind: "question"; readonly question: AccountQuestion };

export interface AccountsOptions {
  readonly account?: AccountPort;
  readonly storage?: StoragePort;
  readonly backend?: BackendPort;
  readonly environment: EnvironmentPort;
  readonly store: AccountsStore;
  /** Takes the account safety snapshot at once; the switch goes on either way. */
  readonly snapshot: (kind: "account") => Promise<unknown>;
  readonly log?: Logger;
}

export interface Accounts {
  /** Reads the account, and again each time the port tells a switch; the result stops it. */
  start(): () => void;
  /** Resolves when the account is known and its settings decided, or found unknown. */
  settled(): Promise<void>;
  /** The settled round's number; undefined from a change notice until its round settles. */
  round(): number | undefined;
  /** The settled round's key; undefined while unknown and from a change notice until its round
   *  settles. */
  currentKey(): string | undefined;
  /** Hears each change notice and each time the rounds settle; `round()` tells which. */
  subscribeRounds(listener: () => void): () => void;
  syncHeld(): boolean;
  holdSync(): void;
  /** Lifts the hold and marks the current key as synced. */
  resumeSync(): void;
  onSyncResumed(listener: () => void): () => void;
  /** After a pass that wrote or verified the cloud copy. */
  markSynced(): void;
  question(): AccountQuestion | undefined;
  answer(choice: AccountChoice): Promise<boolean>;
  setPerAccount(perAccount: boolean): Promise<boolean>;
  otherAccounts(): number;
  /** Whether a switch was ever seen on this device; never which account. */
  switchSeen(): boolean;
  subscribe(listener: (event: AccountEvent) => void): () => void;
}

/** Replaces each SteamID64 in a text that leaves the device. */
export const redactAccountIds = (text: string): string => text.replace(ACCOUNT_ID, "[steamid]");

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function stateOf(raw: unknown): AccountState | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const salt = (raw as { salt?: unknown }).salt;
  return typeof salt === "string" && SALT.test(salt) ? (raw as AccountState) : undefined;
}

export function accounts(options: AccountsOptions): Accounts {
  const { account, storage, backend, environment, store, log } = options;
  const listeners = new Set<(event: AccountEvent) => void>();
  const resumeListeners = new Set<() => void>();
  const roundListeners = new Set<() => void>();
  let state: AccountState | undefined;
  let key: string | undefined;
  let held = false;
  let pending: { key: string; question: AccountQuestion } | undefined;
  let unkeptSalt: string | undefined;
  let ready: Promise<void> = Promise.resolve();
  let rounds = 0;
  let unsettled = 0;
  let recordRead = false;
  let stopped = false;
  const cancels = new Set<() => void>();

  function later(ms: number, run: () => void): () => void {
    const cancel = environment.timers.set(ms, () => {
      cancels.delete(cancel);
      run();
    });
    cancels.add(cancel);
    return () => {
      cancels.delete(cancel);
      cancel();
    };
  }

  const wait = (ms: number) => new Promise<void>((resolve) => later(ms, resolve));

  function emit(event: AccountEvent): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener(event);
      } catch (error) {
        log?.warn("accounts: a listener failed", { error: String(error) });
      }
    }
  }

  function keep(next: AccountState): void {
    state = next;
    void storage?.write(ACCOUNT_KEY, next).catch(() => {});
  }

  async function keepInBackend(candidate: string): Promise<string | undefined> {
    if (!backend) return undefined;
    const answer = await Promise.race([
      backend.call("keep_account_salt", { salt: candidate }).catch(() => undefined),
      wait(BACKEND_WAIT_MS).then(() => undefined),
    ]);
    const salt = (answer as { salt?: unknown } | undefined)?.salt;
    return typeof salt === "string" && SALT.test(salt) ? salt : undefined;
  }

  // The backend's salt wins; without a mirror the backend is asked once more before a new salt
  // is used, and a new one is made only when neither side has one.
  async function resolveSalt(local: AccountState | undefined): Promise<AccountState | undefined> {
    const candidate = local?.salt ?? newSalt();
    if (!candidate) return undefined;
    let kept = await keepInBackend(candidate);
    if (!kept && !local) {
      await wait(READING_GAP_MS);
      kept = await keepInBackend(candidate);
    }
    unkeptSalt = kept ? undefined : candidate;
    const salt = kept ?? candidate;
    if (local?.salt === salt) return local;
    const next: AccountState = local?.switched ? { salt, switched: true } : { salt };
    keep(next);
    return next;
  }

  function newSalt(): string | undefined {
    try {
      const bytes = environment.randomBytes?.(16);
      return bytes?.length === 16 ? hex(bytes) : undefined;
    } catch {
      return undefined;
    }
  }

  async function keyOf(id: string, salt: string): Promise<string | undefined> {
    try {
      const digest = await environment.digest?.(salt + id);
      return typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest)
        ? digest.slice(0, 16)
        : undefined;
    } catch {
      return undefined;
    }
  }

  // Known only after two equal readings in a row, 5 s apart, within four readings.
  async function steadyId(): Promise<string | undefined> {
    const read = () => {
      try {
        return account?.current() || undefined;
      } catch {
        return undefined;
      }
    };
    let previous = read();
    for (let reading = 1; reading < READINGS; reading += 1) {
      await wait(READING_GAP_MS);
      const now = read();
      if (now && now === previous) return now;
      previous = now;
    }
    return undefined;
  }

  async function record(current: AccountState, known: string): Promise<void> {
    key = known;
    held = !!current.synced && current.synced !== known;
    if (current.last && current.last !== known) {
      log?.info("accounts: the account changed on this device");
      await options.snapshot("account").catch(() => {});
      keep({ ...current, last: known, switched: true });
      if (!isPerAccount(store.current())) emit({ kind: "switched" });
      return;
    }
    if (current.last !== known) keep({ ...current, last: known });
  }

  function fileRead(): Promise<void> {
    if (store.fileRead()) return Promise.resolve();
    return new Promise((resolve) => {
      let off = () => {};
      const cancel = later(FILE_WAIT_MS, () => {
        off();
        resolve();
      });
      off = store.onFileRead(() => {
        cancel();
        resolve();
      });
      store.readFile();
    });
  }

  async function saveSwitched(next: SettingsDocument): Promise<void> {
    store.requestSnapshot("account");
    await store.save(next);
  }

  async function decide(known: string, previous: string | undefined): Promise<void> {
    await fileRead();
    if (stopped) return;
    const doc = store.current();
    const decision = decideAccount(doc, known, previous);
    if (!doc || decision === "none") {
      if (doc && isPerAccount(doc)) resumeSync();
      return;
    }
    if (decision === "assign") {
      await store.save(assignOwner(doc, known));
      resumeSync();
      return;
    }
    if (decision === "restore") {
      await saveSwitched(restoreAccount(doc, known));
      resumeSync();
      emit({ kind: "restored" });
      return;
    }
    held = true;
    pending = { key: known, question: decision };
    emit({ kind: "question", question: decision });
  }

  async function settle(local: AccountState | undefined): Promise<void> {
    const [id, current] = await Promise.all([steadyId(), resolveSalt(local)]);
    const known = id && current && !stopped ? await keyOf(id, current.salt) : undefined;
    if (!known || !current || stopped) return;
    await record(current, known);
    if (!stopped) await decide(known, current.last);
  }

  function resumeSync(): void {
    if (!held) return;
    held = false;
    markSynced();
    for (const listener of Array.from(resumeListeners)) {
      try {
        listener();
      } catch {}
    }
  }

  function markSynced(): void {
    if (!key || held || !state || state.synced === key) return;
    keep({ ...state, synced: key });
  }

  function tellRounds(): void {
    for (const listener of Array.from(roundListeners)) {
      try {
        listener();
      } catch {}
    }
  }

  // A round counts from the notice that starts it, so work begun before it can tell it changed.
  function counted(round: Promise<void>): Promise<void> {
    rounds += 1;
    unsettled += 1;
    return round
      .catch(() => {})
      .finally(() => {
        unsettled -= 1;
        if (unsettled === 0 && !stopped) tellRounds();
      });
  }

  // From a notice until its round settles the account is not known, so nothing done meanwhile is
  // kept under the key of the account that left.
  function noticed(): void {
    if (stopped) return;
    key = undefined;
    ready = counted(ready.then(nextRound));
    tellRounds();
  }

  async function firstRound(from: StoragePort): Promise<void> {
    let raw: unknown;
    try {
      raw = await from.read(ACCOUNT_KEY);
    } catch {
      return;
    }
    recordRead = true;
    state = stateOf(raw);
    await settle(state);
    if (!stopped && unkeptSalt && (await keepInBackend(unkeptSalt))) unkeptSalt = undefined;
  }

  const nextRound = () => (recordRead && !stopped ? settle(state) : undefined);

  return {
    start() {
      if (!account || !storage) return () => {};
      ready = counted(firstRound(storage));
      // A switch the port tells starts another round once the current one is done.
      const stopNotices = account.subscribe(noticed);
      return () => {
        stopNotices();
        stopped = true;
        for (const cancel of Array.from(cancels)) cancel();
        listeners.clear();
        resumeListeners.clear();
        roundListeners.clear();
      };
    },
    settled: () => ready,
    round: () => (unsettled > 0 ? undefined : rounds),
    currentKey: () => (unsettled > 0 ? undefined : key),
    subscribeRounds(listener) {
      roundListeners.add(listener);
      return () => roundListeners.delete(listener);
    },
    syncHeld: () => held,
    holdSync() {
      held = true;
    },
    resumeSync,
    onSyncResumed(listener) {
      resumeListeners.add(listener);
      return () => resumeListeners.delete(listener);
    },
    markSynced,
    question: () => pending?.question,
    async answer(choice) {
      const doc = store.current();
      if (!pending || !doc) return false;
      await saveSwitched(chooseForAccount(doc, pending.key, choice));
      pending = undefined;
      resumeSync();
      return true;
    },
    async setPerAccount(perAccount) {
      const doc = store.current();
      return doc ? store.save(setPerAccount(doc, perAccount, key)) : false;
    },
    otherAccounts: () => otherAccountCount(store.current()),
    switchSeen: () => state?.switched === true,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
