// The runtime global: judges each integration a plugin registers, mounts the accepted ones with an
// API of their own, and ends them at their cancel or at the teardown. Registrations live in the
// shared queue, which outlives every activation, so each new one judges them again.
import type { DeckShelvesGlobal, DeckShelvesIntegration } from "@deck-shelves/api";
import type { EnvironmentPort } from "../ports";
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
  deckShelves?: DeckShelvesGlobal;
  dispatchEvent?(event: Event): boolean;
  [QUEUE]?: Entry[];
}

export type Refusal = "invalid" | "no-range" | "out-of-range" | "duplicate";
export type RegistrationState = "mounting" | "mounted" | "refused" | "failed" | "unmounted";

export interface RegistrationRecord {
  readonly id: string;
  readonly name: string;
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
  readonly log?: (message: string, fields: Record<string, unknown>) => void;
}

export interface Runtime {
  readonly global: DeckShelvesGlobal;
  /** The registrations judged since the page loaded, in the order received. */
  diagnostics(): readonly RegistrationRecord[];
  teardown(): Promise<void>;
}

const messageOf = (error: unknown) => {
  try {
    return String(error instanceof Error ? error.message : error).slice(0, MESSAGE);
  } catch {
    return "";
  }
};

function dispatch(host: Host, type: string) {
  try {
    host.dispatchEvent?.(new Event(type));
  } catch {}
}

export function startRuntime(options: RuntimeOptions): Runtime {
  const { host, registry, reads, environment, contractVersion } = options;
  const journal = options.journal ?? pageJournal;
  const timers = environment.timers;
  const judged = new Set<Entry>();
  const mounts = new Map<Entry, Mount>();
  const ownApi = ownedApi("activation", registry, reads);
  let ended = false;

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
    const read = (key: keyof DeckShelvesIntegration) => {
      try {
        return i?.[key];
      } catch {
        return undefined;
      }
    };
    const r: Mutable<RegistrationRecord> = {
      id: `r${journal.next++}`,
      name: String(read("name") ?? ""),
      ...(typeof read("version") === "string" ? { version: read("version") as string } : {}),
      ...(typeof read("apiRange") === "string" ? { range: read("apiRange") as string } : {}),
      state,
      inertCalls: 0,
      ...extra,
    };
    journal.records.push(r);
    return r;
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
    const owned = ownedApi(`mount:${journal.next}`, registry, reads);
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
    settled.then((ok) => {
      if (m.end) return;
      if (ok) {
        r.state = "mounted";
        return;
      }
      release(m);
      r.state = "failed";
      r.message = failure ?? "";
      options.log?.("integration failed", { name: r.name, message: r.message });
    });
  }

  // Ends a mount once: its unmount callback, then the release of what it registered.
  function end(entry: Entry): Promise<void> {
    const m = mounts.get(entry);
    if (!m) return Promise.resolve();
    if (m.end) return m.end;
    m.owned.invalidate();
    m.end = m.settled.then(async (ok) => {
      if (ok && m.record.state !== "failed") {
        const unmount = entry.integration.onUnmount;
        if (typeof unmount === "function")
          await bounded(() => unmount.call(entry.integration), WAIT);
      }
      release(m);
      if (m.record.state !== "failed") m.record.state = "unmounted";
    });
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
      options.log?.("integration refused", { reason });
      return cancel;
    }
    live.set(entry, () => void end(entry));
    mount(entry);
    return cancel;
  }

  const global: DeckShelvesGlobal = {
    version: Number.parseInt(contractVersion, 10),
    contractVersion,
    api: ownApi.api,
    register(integration) {
      if (ended) return () => {};
      const standing = queue().find((e) => e.integration === integration && !e.canceled);
      if (standing?.unsub && judged.has(standing)) return standing.unsub;
      const entry = standing ?? { integration };
      if (!standing) queue().push(entry);
      return judge(entry);
    },
  };

  host.deckShelves = global;
  for (const entry of [...queue()]) {
    if (entry.canceled || entry.unsub) continue;
    judge(entry);
  }
  dispatch(host, READY);

  return {
    global,
    diagnostics() {
      for (const m of mounts.values()) m.record.inertCalls = m.owned.inertCalls;
      return journal.records.map((r) => ({ ...r }));
    },
    async teardown() {
      if (ended) return;
      ended = true;
      await bounded(() => Promise.all([...mounts.keys()].map(end)), WAIT);
      for (const m of mounts.values()) release(m);
      for (const entry of judged) {
        if (entry.unsub && live.has(entry)) live.delete(entry);
        entry.unsub = undefined;
      }
      ownApi.invalidate();
      ownApi.release();
      if (host.deckShelves === global) delete host.deckShelves;
      dispatch(host, TEARDOWN);
    },
  };
}
