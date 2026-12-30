// Gathers the history's records in memory and writes them together, 4 s after the last one, at
// once when a thousand are queued, before a screen reads them and at the teardown, where the write
// starts in the turn of the close. Nothing is kept for an account that is not settled: counts wait
// while it is read and go when it settles unknown. Only the copy holding the `history` effect
// counts, and only while the history is on.
import type { Clock, Data } from "@shelveslabs/data";
import {
  type Entry,
  type HistoryDataset,
  localDay,
  type Origin,
  recordWriter,
} from "@shelveslabs/data/history";
import { nextDay } from "../local-time";
import type { EnvironmentPort, Logger } from "../ports";
import { SEGMENTED } from "./datasets";

export const WRITE_MS = 4_000;
/** The records that start a write at once; while writes fail, the most kept for the next, the
 *  oldest going first. */
export const WAITING_MAX = 1_000;

/** The account the history is kept under: undefined while it is read, "" once it settled
 *  unknown. */
export interface HistoryAccount {
  current(): string | undefined;
  subscribe(listener: () => void): () => void;
}

export interface CollectorOptions {
  readonly data: Data;
  readonly clock: Clock;
  readonly timers: EnvironmentPort["timers"];
  readonly account: HistoryAccount;
  /** This writer; undefined until the device id is read. */
  readonly origin: () => Origin | undefined;
  /** Whether this copy holds the `history` effect and the user keeps the history on. */
  readonly counting: () => boolean;
  /** Hears each write that had something to write. */
  readonly written?: () => void;
  readonly log?: Logger;
}

interface Waiting {
  readonly dataset: HistoryDataset;
  readonly account: string;
  readonly entry: Entry;
}

interface Deferred {
  readonly account: string;
  readonly change: DocumentWrite;
  readonly document?: string;
}

/** A change of a document of the history, run at the next write, answering whether it was kept. */
export type DocumentWrite = (
  account: string,
) => Promise<{ readonly ok: boolean; readonly code?: string }>;

export interface Collector {
  /** Gathers one value; dropped while this copy does not count. */
  record(dataset: HistoryDataset, entry: Entry): void;
  /** Gathers a document change for the settled account; false when dropped, as `record` drops.
   *  The changes of one `document` are written in the order they were made. */
  defer(change: DocumentWrite, document?: string): boolean;
  /** Marks today as collected for the settled account, once a day. */
  touch(): void;
  /** The settled account's key; undefined while none is. */
  account(): string | undefined;
  /** Writes what waits now. */
  flush(): Promise<void>;
  /** How many records wait for a write. */
  waiting(): number;
  /** Stops, and writes what waits: in this turn unless a write runs, so a place that ends the
   *  view once the teardown returns still gets it. */
  close(): Promise<void>;
}

interface Part {
  readonly dataset: HistoryDataset;
  readonly account: string;
  readonly items: readonly Waiting[];
  readonly days: readonly string[];
}

function write(o: Pick<CollectorOptions, "data" | "clock">, origin: Origin, part: Part) {
  const writer = recordWriter(o.data, part.dataset, {
    origin,
    account: () => part.account,
    delay: 0,
    clock: o.clock,
  });
  for (const { entry } of part.items) writer.record(entry);
  for (const day of part.days) writer.cover({ from: day, to: nextDay(day) });
  return writer.close();
}

/** One part per account and dataset that has records or days to mark. */
function partsOf(queue: readonly Waiting[], days: ReadonlyMap<string, Set<string>>): Part[] {
  const accounts = new Set([...queue.map((w) => w.account), ...days.keys()]);
  return [...accounts].flatMap((account) =>
    SEGMENTED.map((dataset) => ({
      dataset,
      account,
      items: queue.filter((w) => w.account === account && w.dataset === dataset),
      days: [...(days.get(account) ?? [])],
    })).filter((part) => part.items.length > 0 || part.days.length > 0),
  );
}

const RECORDS_WAIT = "history: a write failed; its records wait for the next";
const DOCUMENTS_WAIT = "history: a document was not written; it waits for the next write";
const FAILED = { ok: false, code: "failed" };

export function historyCollector(o: CollectorOptions): Collector {
  let queue: Waiting[] = [];
  let changes: Deferred[] = [];
  // Counts made while the account is read, each with the instant it was made.
  let early: Omit<Waiting, "account">[] = [];
  // The days to mark as collected by account, and the last day marked for each.
  let days = new Map<string, Set<string>>();
  const marked = new Map<string, string>();
  let cancel: (() => void) | undefined;
  let writing: Promise<void> = Promise.resolve();
  // A write is chained and has not taken the queue yet: it takes what comes meanwhile.
  let queued = false;
  let running = false;
  let closed = false;
  // Why the last write of the records and of the documents failed, each told in the log once until
  // it changes or a write goes through.
  const failures = new Map<string, string | undefined>();

  const settled = () => o.account.current() || undefined;

  // Only a failed write drops records.
  function trim() {
    const over = queue.length - WAITING_MAX;
    if (over <= 0) return;
    queue = queue.slice(over);
    o.log?.warn("history: records dropped while writes fail", { dropped: over });
  }

  function soon() {
    cancel?.();
    cancel = closed ? undefined : o.timers.set(WRITE_MS, () => void flush());
  }

  function markDay(account: string, day: string) {
    days.set(account, new Set([...(days.get(account) ?? []), day]));
  }

  /** True when today was not marked yet. */
  function cover(account: string): boolean {
    const today = localDay(o.clock, o.clock.now());
    if (marked.get(account) === today) return false;
    marked.set(account, today);
    markDay(account, today);
    return true;
  }

  function add(items: readonly Waiting[]) {
    queue.push(...items);
    for (const account of new Set(items.map((w) => w.account))) cover(account);
    if (full()) void flush();
    else soon();
  }

  const full = () => queue.length >= WAITING_MAX && o.origin() !== undefined;

  function settle() {
    const key = o.account.current();
    if (key === undefined) return;
    const moved = early;
    early = [];
    if (key) keep(key, moved);
    else dropped(moved.length);
  }

  function dropped(count: number) {
    if (count > 0) o.log?.info("history: account unknown, counts dropped");
  }

  function keep(account: string, items: readonly Omit<Waiting, "account">[]) {
    if (o.counting()) add(items.map((item) => ({ ...item, account })));
  }

  function take(item: Omit<Waiting, "account">) {
    const key = o.account.current();
    if (key === undefined) early.push(item);
    else keep(key, [item]);
  }

  // A part that fails waits for the next write, ahead of what came since.
  async function writePart(origin: Origin, part: Part): Promise<string | undefined> {
    const written = await write(o, origin, part);
    if (written.ok) return undefined;
    queue = [...part.items, ...queue];
    trim();
    for (const day of part.days) markDay(part.account, day);
    return written.code;
  }

  function told(line: string, code: string | undefined) {
    if (code && code !== failures.get(line)) o.log?.warn(line, { code });
    failures.set(line, code);
  }

  const documentOf = (deferred: Deferred) => `${deferred.account}/${deferred.document}`;

  /** Why the change was not kept; nothing when it was. One behind a change of its document that
   *  failed waits, for the same reason. */
  async function writeChange(deferred: Deferred, held: ReadonlyMap<string, string>) {
    const ahead = held.get(documentOf(deferred));
    if (ahead) return ahead;
    const kept = await deferred.change(deferred.account).catch(() => FAILED);
    return kept.ok ? undefined : kept.code || FAILED.code;
  }

  // A change that fails holds back the later ones of its document, so none of them is written
  // ahead of it; they wait for the next write, before what came since.
  async function writeChanges(taken: readonly Deferred[]) {
    const held = new Map<string, string>();
    const left: Deferred[] = [];
    for (const deferred of taken) {
      const failed = await writeChange(deferred, held);
      if (!failed) continue;
      held.set(documentOf(deferred), failed);
      left.push(deferred);
    }
    changes = [...left, ...changes].slice(-WAITING_MAX);
    return [...held.values()].at(-1);
  }

  async function writeAll(origin: Origin) {
    const parts = partsOf(queue, days);
    const taken = changes;
    queue = [];
    days = new Map();
    changes = [];
    const started = o.clock.now();
    await writeEach(origin, parts, taken);
    if (parts.length + taken.length === 0) return;
    o.log?.debug("history: records written", {
      records: parts.reduce((sum, part) => sum + part.items.length, 0),
      changes: taken.length,
      ms: o.clock.now() - started,
    });
    o.written?.();
  }

  /** Why the last part that failed did; nothing when each went through. Every part is handed
   *  over before the first answer. */
  async function writeParts(origin: Origin, parts: readonly Part[]) {
    const sent = parts.map((part) => writePart(origin, part));
    let code: string | undefined;
    for (const answer of sent) code = (await answer) ?? code;
    return code;
  }

  async function writeEach(origin: Origin, parts: readonly Part[], taken: readonly Deferred[]) {
    if (parts.length > 0) told(RECORDS_WAIT, await writeParts(origin, parts));
    if (taken.length > 0) told(DOCUMENTS_WAIT, await writeChanges(taken));
  }

  async function run(origin: Origin) {
    running = true;
    await writeAll(origin).catch(() => {});
    running = false;
  }

  function flush(): Promise<void> {
    cancel?.();
    cancel = undefined;
    const origin = o.origin();
    if (!origin || queued) return writing;
    queued = true;
    writing = writing.then(() => {
      queued = false;
      return run(origin);
    });
    return writing;
  }

  function lastWrite(): Promise<void> {
    const origin = o.origin();
    if (!origin || queued || running) return flush();
    cancel?.();
    cancel = undefined;
    writing = run(origin);
    return writing;
  }

  const unheard = o.account.subscribe(() => {
    void flush();
    settle();
  });
  settle();

  return {
    record(dataset, entry) {
      if (closed || !o.counting()) return;
      take({ dataset, entry: { ...entry, at: entry.at ?? o.clock.now() } });
    },
    defer(change, document) {
      const key = settled();
      if (!key || closed || !o.counting()) return false;
      changes.push({ account: key, change, document });
      soon();
      return true;
    },
    touch() {
      const key = settled();
      if (key && !closed && o.counting() && cover(key)) soon();
    },
    account: settled,
    flush,
    waiting: () => queue.length + early.length + changes.length,
    close() {
      unheard();
      closed = true;
      return lastWrite();
    },
  };
}
