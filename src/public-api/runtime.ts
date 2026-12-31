// The runtime global: judges each integration a plugin registers, mounts the accepted ones with an
// API of their own, and ends them at their cancel or at the teardown. Registrations live in the
// shared queue, which outlives every activation, so each new one judges them again. Only the copy
// that holds the global installs it; one that loses it ends its mounts as at teardown.
import type { DeckShelvesGlobal, DeckShelvesIntegration } from "@deck-shelves/api";
import type { EnvironmentPort, Logger } from "../ports";
import type { Registry } from "../registry/registry";
import { type OwnedApi, ownedApi, type Reads } from "./api";
import { isRange, satisfies } from "./range";

const QUEUE = Symbol.for("deck-shelves/pending");
const READY = "deck-shelves:ready";
const TEARDOWN = "deck-shelves:teardown";
const WAIT = 5_000;
const MESSAGE = 200;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Entry {
  integration: DeckShelvesIntegration;
  unsub?: () => void;
  canceled?: boolean;
}

/** The global object: a window in the client, anything with these members in a test. */
export interface Host {
  /** The public API's global, once installed. */
  deckShelves?: DeckShelvesGlobal;
  /** Sends an event on the host, as `window` does. */
  dispatchEvent?(event: Event): boolean;
  /** The registrations made before the runtime started, which it takes up. */
  [QUEUE]?: Entry[];
}

export type Refusal = "invalid" | "no-range" | "out-of-range" | "duplicate";
export type RegistrationState = "mounting" | "mounted" | "refused" | "failed" | "unmounted";

export interface RegistrationRecord {
  readonly id: string;
  readonly name: string;
  readonly displayName?: string;
  readonly version?: string;
  readonly range?: string;
  readonly state: RegistrationState;
  readonly reason?: Refusal;
  readonly message?: string;
  readonly inertCalls: number;
}

/** What the core has judged since the page loaded, across activations. */
export interface Journal {
  readonly records: Mutable<RegistrationRecord>[];
  next: number;
}

const pageJournal: Journal = { records: [], next: 1 };

/** The journal a runtime keeps: the one given, else the page's. */
export const journalOf = (journal?: Journal): Journal => journal ?? pageJournal;
// The current activation's way to end each entry's mount, so a cancel kept from an earlier one
// still reaches it.
const live = new WeakMap<Entry, () => void>();

export interface RuntimeOptions {
  readonly host: Host;
  readonly registry: Registry;
  readonly reads: Reads;
  readonly environment: EnvironmentPort;
  readonly contractVersion: string;
  readonly journal?: Journal;
  readonly log?: Logger;
  /** Whether this copy holds the global now, and its changes; held throughout without it. */
  readonly held?: { current(): boolean; subscribe(listener: () => void): () => void };
  /** Hears a registration judged or changing state. */
  readonly changed?: () => void;
  /** The reads of one mount, by its owner and its integration's name; `reads` without it. */
  readonly mountReads?: (owner: string, name: string) => Reads;
  /** Each owner's integration name, which the public lists tell; each mount adds its own. */
  readonly ownerNames?: Map<string, string>;
}

export interface Runtime {
  readonly global: DeckShelvesGlobal;
  /** The registrations judged since the page loaded, in the order received. */
  diagnostics(): readonly RegistrationRecord[];
  teardown(): Promise<void>;
}

// The integration is the plugin's own object, which may throw as it is read.
function memberOf(i: DeckShelvesIntegration, key: keyof DeckShelvesIntegration): unknown {
  try {
    return i?.[key];
  } catch {
    return undefined;
  }
}

// What the integration says of itself, each where it is text.
const textsOf = (i: DeckShelvesIntegration): Partial<RegistrationRecord> =>
  Object.fromEntries(
    Object.entries({
      displayName: memberOf(i, "displayName") || undefined,
      version: memberOf(i, "version"),
      range: memberOf(i, "apiRange"),
    }).filter(([, text]) => typeof text === "string"),
  );

const messageOf = (error: unknown) => {
  try {
    return String(error instanceof Error ? error.message : error).slice(0, MESSAGE);
  } catch {
    return "";
  }
};

// The integration's standing entry in the queue, or a new one put there.
function entryOf(queue: Entry[], integration: DeckShelvesIntegration): Entry {
  const standing = queue.find((e) => e.integration === integration && !e.canceled);
  if (standing) return standing;
  const entry: Entry = { integration };
  queue.push(entry);
  return entry;
}

const drainable = (entry: Entry) => !entry.canceled && !entry.unsub;

function dispatch(host: Host, type: string) {
  try {
    host.dispatchEvent?.(new Event(type));
  } catch {}
}

export function startRuntime(options: RuntimeOptions): Runtime {
  const { host, registry, reads, environment, contractVersion } = options;
  const journal = journalOf(options.journal);
  const timers = environment.timers;
  const judged = new Set<Entry>();
  const mounts = new Map<Entry, Mount>();
  const names = options.ownerNames ?? new Map<string, string>();
  const nameOf = (owner: string) => names.get(owner);
  const ownApi = ownedApi("activation", registry, reads, nameOf);
  let ended = false;
  let installed = false;

  interface Mount {
    record: Mutable<RegistrationRecord>;
    owned: OwnedApi;
    settled: Promise<boolean>;
    end?: Promise<void>;
  }

  const queue = (): Entry[] => {
    const found = host[QUEUE];
    if (Array.isArray(found)) return found;
    const fresh: Entry[] = [];
    host[QUEUE] = fresh;
    return fresh;
  };

  function record(
    i: DeckShelvesIntegration,
    state: RegistrationState,
    extra: Partial<RegistrationRecord> = {},
  ): Mutable<RegistrationRecord> {
    const r: Mutable<RegistrationRecord> = {
      id: `r${journal.next++}`,
      name: String(memberOf(i, "name") ?? ""),
      ...textsOf(i),
      state,
      inertCalls: 0,
      ...extra,
    };
    journal.records.push(r);
    options.changed?.();
    return r;
  }

  function moved(r: Mutable<RegistrationRecord>, state: RegistrationState) {
    r.state = state;
    options.changed?.();
  }

  function reasonFor(i: DeckShelvesIntegration): Refusal | undefined {
    if (!i || typeof i !== "object") return "invalid";
    const { name, onMount, apiRange } = i;
    if (typeof name !== "string" || name === "" || typeof onMount !== "function") return "invalid";
    if (apiRange !== undefined && (typeof apiRange !== "string" || !isRange(apiRange)))
      return "invalid";
    if (apiRange === undefined) return "no-range";
    if (!satisfies(apiRange, contractVersion)) return "out-of-range";
    for (const [entry, m] of mounts) {
      const standing = m.record.state === "mounting" || m.record.state === "mounted";
      if (standing && entry.integration !== i && m.record.name === name) return "duplicate";
    }
    return undefined;
  }

  function release(m: Mount) {
    m.owned.invalidate();
    m.owned.release();
    m.record.inertCalls = m.owned.inertCalls;
  }

  // Waits for `work` at most `ms`, never throwing.
  const bounded = (work: () => unknown, ms: number) =>
    new Promise<boolean>((resolve) => {
      const stop = timers.set(ms, () => resolve(false));
      let result: unknown;
      try {
        result = work();
      } catch {
        stop();
        resolve(false);
        return;
      }
      Promise.resolve(result).then(
        () => {
          stop();
          resolve(true);
        },
        () => {
          stop();
          resolve(false);
        },
      );
    });

  function mount(entry: Entry) {
    const i = entry.integration;
    const owner = `mount:${journal.next}`;
    names.set(owner, String(i.name));
    const owned = ownedApi(owner, registry, options.mountReads?.(owner, i.name) ?? reads, nameOf);
    const r = record(i, "mounting");
    let failure: string | undefined;
    const settled = new Promise<boolean>((resolve) => {
      const stop = timers.set(WAIT, () => {
        failure = "mount did not settle within 5 s";
        resolve(false);
      });
      let result: unknown;
      try {
        result = i.onMount(owned.api);
      } catch (error) {
        stop();
        failure = messageOf(error);
        resolve(false);
        return;
      }
      Promise.resolve(result).then(
        () => {
          stop();
          resolve(true);
        },
        (error) => {
          stop();
          failure = messageOf(error);
          resolve(false);
        },
      );
    });
    const m: Mount = { record: r, owned, settled };
    mounts.set(entry, m);
    settled.then((ok) => settle(m, ok, failure));
  }

  function settle(m: Mount, ok: boolean, failure: string | undefined) {
    if (m.end) return;
    if (ok) {
      options.log?.info("api: an integration mounted", { name: m.record.name });
      return moved(m.record, "mounted");
    }
    release(m);
    m.record.message = failure ?? "";
    moved(m.record, "failed");
    options.log?.warn("api: an integration failed", {
      name: m.record.name,
      message: m.record.message,
    });
  }

  // The unmount callback runs only for a mount that completed.
  async function unmountOf(entry: Entry, m: Mount, ok: boolean) {
    if (!ok || m.record.state === "failed") return;
    const unmount = entry.integration.onUnmount;
    if (typeof unmount === "function") await bounded(() => unmount.call(entry.integration), WAIT);
  }

  async function finish(entry: Entry, m: Mount, ok: boolean) {
    await unmountOf(entry, m, ok);
    release(m);
    if (m.record.state !== "failed") moved(m.record, "unmounted");
  }

  // Ends a mount once: its unmount callback, then the release of what it registered.
  function end(entry: Entry): Promise<void> {
    const m = mounts.get(entry);
    if (!m) return Promise.resolve();
    if (m.end) return m.end;
    m.owned.invalidate();
    m.end = m.settled.then((ok) => finish(entry, m, ok));
    return m.end;
  }

  // What the core returns for a registration: it cancels it wherever it stands.
  function cancelFor(entry: Entry): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      entry.canceled = true;
      const q = queue();
      const at = q.indexOf(entry);
      if (at >= 0) q.splice(at, 1);
      live.get(entry)?.();
    };
  }

  function judge(entry: Entry): () => void {
    const cancel = cancelFor(entry);
    entry.unsub = cancel;
    judged.add(entry);
    const reason = reasonFor(entry.integration);
    if (reason) {
      record(entry.integration, "refused", { reason });
      options.log?.warn("api: an integration was refused", { reason });
      return cancel;
    }
    live.set(entry, () => void end(entry));
    mount(entry);
    return cancel;
  }

  // A registration through this global while another copy holds it waits in the queue.
  function queued(integration: DeckShelvesIntegration): () => void {
    const entry = entryOf(queue(), integration);
    return entry.unsub ?? cancelFor(entry);
  }

  const global: DeckShelvesGlobal = {
    version: Number.parseInt(contractVersion, 10),
    contractVersion,
    api: ownApi.api,
    register(integration) {
      if (ended) return () => {};
      return installed ? judgedNow(integration) : queued(integration);
    },
  };

  function judgedNow(integration: DeckShelvesIntegration): () => void {
    const entry = entryOf(queue(), integration);
    return entry.unsub && judged.has(entry) ? entry.unsub : judge(entry);
  }

  function install() {
    installed = true;
    host.deckShelves = global;
    for (const entry of [...queue()]) if (drainable(entry)) judge(entry);
    dispatch(host, READY);
  }

  function forgetUnsubscribes() {
    for (const entry of judged) {
      live.delete(entry);
      entry.unsub = undefined;
    }
    judged.clear();
  }

  // Ends every mount and clears each entry's live unsubscribe, so the next drain judges it again.
  async function endMounts() {
    if (mounts.size > 0) await bounded(() => Promise.all([...mounts.keys()].map(end)), WAIT);
    for (const m of mounts.values()) release(m);
    mounts.clear();
    forgetUnsubscribes();
  }

  function takeAway() {
    if (host.deckShelves === global) delete host.deckShelves;
    dispatch(host, TEARDOWN);
  }

  async function lose() {
    installed = false;
    await endMounts();
    takeAway();
  }

  const holdsGlobal = () => !ended && options.held?.current() !== false;

  async function follow() {
    const wanted = holdsGlobal();
    if (wanted === installed) return;
    if (wanted) install();
    else await lose();
  }

  // Each change waits for the one before, so a global lost and held again ends its mounts first.
  let turn = Promise.resolve();
  const stopHeld = options.held?.subscribe(() => {
    turn = turn.then(follow).catch(() => {});
  });
  if (options.held?.current() !== false) install();

  return {
    global,
    diagnostics() {
      for (const m of mounts.values()) m.record.inertCalls = m.owned.inertCalls;
      return journal.records.map((r) => ({ ...r }));
    },
    async teardown() {
      if (ended) return;
      ended = true;
      stopHeld?.();
      const held = installed;
      installed = false;
      await endMounts();
      ownApi.invalidate();
      ownApi.release();
      if (held) takeAway();
    },
  };
}
