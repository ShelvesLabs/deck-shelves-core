// The game lists as a feature: the commands that change them, their reads in order, the device id
// and the play history kept per account on this device, and the session queue of the activation.
import type { AccountPort, AppEventsPort, EnvironmentPort, StoragePort } from "../ports";
import {
  cleanTags,
  compareRanked,
  ENTRY_PREFIX,
  type RankedEntry,
  type TagEntry,
} from "../settings/game-lists";
import type { SettingsDocument } from "../settings/model";
import type { SettingsStore } from "../settings/store";
import { TABLE } from "../settings/table";

export const DEVICE_ID_KEY = "device-id-v1";
export const HISTORY_KEY = "play-history-v1";
/** The account keys a play history was written under. */
export const HISTORY_KEYS_KEY = "play-history-keys-v1";
const HISTORY_MAX = 100;
const DEVICE_ID = /^[0-9a-f]{16}$/;

/** The official list sources' ids; `custom_tags` names a change of a game's tags. */
export type ListId =
  | "pinned_games"
  | "temporary_queue_source"
  | "session_queue_source"
  | "history_source"
  | "custom_tags";

export const LIST_IDS: readonly ListId[] = [
  "pinned_games",
  "temporary_queue_source",
  "session_queue_source",
  "history_source",
  "custom_tags",
];

/** `full` when a cap leaves the list as it was. */
export type Outcome = "changed" | "unchanged" | "full";

export interface GameListsOptions {
  readonly store: Pick<SettingsStore, "current" | "save" | "subscribe">;
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
  readonly appEvents?: AppEventsPort;
  /** The key the history is kept under: undefined while the account is being read, "" when none
   *  is known; the subscription hears each change. Every history is under "" without it. */
  readonly account?: AccountPort;
  /** The history is read once this settles: the account known, the earlier records copied. */
  readonly historyAfter?: PromiseLike<unknown>;
}

export interface GameLists {
  /** Settles once the device id is read; the commands on the synced lists wait only for it. */
  readonly idRead: Promise<void>;
  /** Settles once the device id and the history are read. */
  readonly ready: Promise<void>;
  readonly deviceId: () => string;
  pin(appId: number): Promise<Outcome>;
  unpin(appId: number): Promise<Outcome>;
  queue(appId: number): Promise<Outcome>;
  unqueue(appId: number): Promise<Outcome>;
  queueForSession(appId: number): Outcome;
  unqueueForSession(appId: number): Outcome;
  /** Moves a pinned or queued game to a place in the list's order, from 0. */
  move(list: "pinned" | "queue", appId: number, place: number): Promise<Outcome>;
  setTags(appId: number, tags: readonly string[]): Promise<Outcome>;
  noteLaunch(appId: number): Promise<void>;
  /** Empties the history and removes every account's history record. */
  forgetHistory(): Promise<void>;
  /** A list source's apps in the order the source gives them. */
  list(id: string): readonly number[] | undefined;
  tagsOf(appId: number): readonly string[];
  subscribe(listener: (lists: readonly ListId[]) => void): () => void;
  teardown(): void;
}

type Doc = Record<string, unknown>;
type Ranked = "pinnedGames" | "gameQueue";

const isAppId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;
const LIST_OF: Readonly<Record<Ranked, ListId>> = {
  pinnedGames: "pinned_games",
  gameQueue: "temporary_queue_source",
};

async function historyKeys(storage: StoragePort): Promise<string[]> {
  const stored = await storage.read(HISTORY_KEYS_KEY).catch(() => undefined);
  return Array.isArray(stored)
    ? stored.filter((key): key is string => typeof key === "string")
    : [];
}

/** Lists an account key a history is kept under, so forgetting the history finds it. */
export async function listHistoryKey(storage: StoragePort, key: string): Promise<void> {
  const keys = await historyKeys(storage);
  if (!keys.includes(key)) await storage.write(HISTORY_KEYS_KEY, [...keys, key]).catch(() => {});
}

async function removeHistories(storage: StoragePort, also: readonly string[]): Promise<void> {
  for (const key of new Set([...(await historyKeys(storage)), ...also]))
    await storage.remove(`${HISTORY_KEY}:${key}`).catch(() => {});
  await storage.remove(HISTORY_KEYS_KEY).catch(() => {});
}

async function storedHistory(storage: StoragePort | undefined, key: string): Promise<number[]> {
  try {
    const stored = await storage?.read(`${HISTORY_KEY}:${key}`);
    return Array.isArray(stored) ? [...new Set(stored.filter(isAppId))] : [];
  } catch {
    return [];
  }
}

const sameIds = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

function hex16(random: () => number): string {
  let out = "";
  for (let i = 0; i < 16; i++) out += Math.floor(random() * 16).toString(16);
  return out;
}

export function gameLists(o: GameListsOptions): GameLists {
  const listeners = new Set<(lists: readonly ListId[]) => void>();
  const random = o.environment.random ?? Math.random;
  const keyNow = () => (o.account ? o.account.current() : "");
  let device = "";
  let history: number[] = [];
  // The key the shown history was read under, and the keys this activation listed.
  let historyKey: string | undefined;
  const listed = new Set<string>();
  let session: number[] = [];
  let ended = false;
  let firstRead = false;
  // Launches wait at the gate while the history of the account they belong to is not read.
  let opened: Promise<void> = Promise.resolve();
  let openGate: (() => void) | undefined;
  const stops: (() => void)[] = [];

  function closeGate() {
    if (openGate) return;
    opened = new Promise((resolve) => {
      openGate = resolve;
    });
  }

  function open() {
    const release = openGate;
    openGate = undefined;
    release?.();
  }

  const doc = () => (o.store.current() ?? {}) as Doc;
  const ranked = (list: Ranked, from: Doc = doc()) =>
    [...((from[list] as RankedEntry[] | undefined) ?? [])].sort(compareRanked);
  const tags = (from: Doc = doc()) => (from.gameTags as TagEntry[] | undefined) ?? [];

  function tell(lists: ListId[]) {
    if (ended || lists.length === 0) return;
    for (const listener of [...listeners]) {
      try {
        listener(lists);
      } catch {
        // A listener that throws stops only itself.
      }
    }
  }

  // The key the history can be read under now: none before the first read, after the teardown
  // or while the account is being read.
  const readable = () => (firstRead && !ended ? keyNow() : undefined);

  function show(key: string, read: number[]) {
    const moved = !sameIds(read, history);
    history = read;
    historyKey = key;
    open();
    if (moved) tell(["history_source"]);
  }

  // The history of the account the key names, once it is known; then the launches waiting go in.
  async function follow() {
    const key = readable();
    if (key === undefined) return;
    const read = await storedHistory(o.storage, key);
    if (readable() === key) show(key, read);
  }

  async function keepHistory(key: string) {
    await o.storage?.write(`${HISTORY_KEY}:${key}`, history).catch(() => {});
    if (!o.storage || listed.has(key)) return;
    listed.add(key);
    await listHistoryKey(o.storage, key);
  }

  const idRead = (async () => {
    try {
      const stored = await o.storage?.read(DEVICE_ID_KEY);
      if (typeof stored === "string" && DEVICE_ID.test(stored)) device = stored;
    } catch {
      // A record that cannot be read gets a new id.
    }
    if (!device) {
      device = hex16(random);
      await o.storage?.write(DEVICE_ID_KEY, device).catch(() => {});
    }
  })();
  closeGate();
  const ready = (async () => {
    await idRead;
    await o.historyAfter;
    firstRead = true;
    await follow();
    await opened;
  })();

  // The store shows the saved document at once, and its listener below tells what moved.
  async function save(next: Doc): Promise<Outcome> {
    await o.store.save(next as SettingsDocument);
    return "changed";
  }

  const entryOf = (list: Ranked, appId: number, rank: number): RankedEntry => ({
    id: `${ENTRY_PREFIX[list]}${appId}`,
    appId,
    rank,
    deviceId: device,
  });

  async function add(list: Ranked, appId: number): Promise<Outcome> {
    await idRead;
    const entries = ranked(list);
    if (!isAppId(appId) || entries.some((e) => e.appId === appId)) return "unchanged";
    if (entries.length >= (TABLE.fields[list]?.maxItems ?? Number.POSITIVE_INFINITY)) return "full";
    const rank = entries.length ? Math.max(...entries.map((e) => e.rank)) + 1 : 1;
    return save({ ...doc(), [list]: [...entries, entryOf(list, appId, rank)] });
  }

  async function remove(list: Ranked, appId: number): Promise<Outcome> {
    await idRead;
    const entries = ranked(list);
    if (!entries.some((e) => e.appId === appId)) return "unchanged";
    return save({ ...doc(), [list]: entries.filter((e) => e.appId !== appId) });
  }

  async function move(name: "pinned" | "queue", appId: number, place: number): Promise<Outcome> {
    await idRead;
    const list: Ranked = name === "pinned" ? "pinnedGames" : "gameQueue";
    let entries = ranked(list);
    const from = entries.findIndex((e) => e.appId === appId);
    if (from < 0) return "unchanged";
    const to = Math.max(0, Math.min(entries.length - 1, Math.trunc(place)));
    if (to === from) return "unchanged";
    const rankAt = (all: RankedEntry[]): number | undefined => {
      const others = all.filter((e) => e.appId !== appId);
      const before = others[to - 1];
      const after = others[to];
      if (!before) return (after?.rank ?? 1) - 1;
      if (!after) return before.rank + 1;
      const mid = (before.rank + after.rank) / 2;
      return mid > before.rank && mid < after.rank ? mid : undefined;
    };
    let rank = rankAt(entries);
    if (rank === undefined) {
      // No number lies between the two neighbours: renumber the list first.
      entries = entries.map((e, i) => ({ ...e, rank: i + 1 }));
      rank = rankAt(entries) as number;
    }
    const moved = entries.map((e) => (e.appId === appId ? { ...e, rank } : e));
    return save({ ...doc(), [list]: moved.sort(compareRanked) });
  }

  async function setTags(appId: number, given: readonly string[]): Promise<Outcome> {
    await idRead;
    if (!isAppId(appId)) return "unchanged";
    const clean = cleanTags(given, TABLE.limits.gameTags);
    const all = tags();
    const earlier = all.find((e) => e.appId === appId);
    if (JSON.stringify(earlier?.tags ?? []) === JSON.stringify(clean)) return "unchanged";
    const rest = all.filter((e) => e.appId !== appId);
    if (clean.length) {
      const total = rest.reduce((n, e) => n + e.tags.length, 0) + clean.length;
      const games = rest.length + 1;
      if (total > TABLE.limits.gameTags.total || games > (TABLE.fields.gameTags?.maxItems ?? games))
        return "full";
    }
    const entry: TagEntry = {
      id: `${ENTRY_PREFIX.gameTags}${appId}`,
      appId,
      tags: clean,
      deviceId: device,
    };
    const next = clean.length ? [...rest, entry].sort((a, b) => a.appId - b.appId) : rest;
    return save({ ...doc(), gameTags: next });
  }

  function sessionChange(change: (q: number[]) => number[]): Outcome {
    const next = change(session);
    if (next.length === session.length && next.every((id, i) => id === session[i]))
      return "unchanged";
    session = next;
    tell(["session_queue_source"]);
    return "changed";
  }

  async function launchFirst(appId: number) {
    history = [appId, ...history.filter((id) => id !== appId)].slice(0, HISTORY_MAX);
    if (historyKey !== undefined) await keepHistory(historyKey);
  }

  // A launched game leaves the session queue and the temporary one.
  async function leaveQueues(appId: number): Promise<ListId[]> {
    const changed: ListId[] = [];
    if (session.includes(appId)) {
      session = session.filter((id) => id !== appId);
      changed.push("session_queue_source");
    }
    if (ranked("gameQueue").some((e) => e.appId === appId)) await remove("gameQueue", appId);
    return changed;
  }

  async function noteLaunch(appId: number) {
    await opened;
    if (ended || !isAppId(appId)) return;
    await launchFirst(appId);
    tell(["history_source", ...(await leaveQueues(appId))]);
  }

  async function forgetHistory() {
    history = [];
    if (o.storage) await removeHistories(o.storage, historyKey === undefined ? [] : [historyKey]);
    listed.clear();
    tell(["history_source"]);
  }

  // Another account: the session queue empties, and the history waits until the account is known.
  function accountChanged() {
    session = [];
    closeGate();
    tell(["session_queue_source", "pinned_games", "temporary_queue_source"]);
    void follow();
  }

  // A document from another device or a profile: tell which lists it moved.
  let seen = doc();
  stops.push(
    o.store.subscribe((next) => {
      const now = next as unknown as Doc;
      const moved: ListId[] = [];
      for (const list of ["pinnedGames", "gameQueue"] as const) {
        const ids = (d: Doc) => JSON.stringify(ranked(list, d).map((e) => e.appId));
        if (ids(seen) !== ids(now)) moved.push(LIST_OF[list]);
      }
      if (JSON.stringify(tags(seen)) !== JSON.stringify(tags(now))) moved.push("custom_tags");
      seen = now;
      tell(moved);
    }),
  );
  if (o.appEvents)
    stops.push(
      o.appEvents.subscribe((event) => {
        if (event.kind === "start" && event.appId !== undefined) void noteLaunch(event.appId);
      }),
    );
  if (o.account) stops.push(o.account.subscribe(accountChanged));

  return {
    idRead,
    ready,
    deviceId: () => device,
    pin: (appId) => add("pinnedGames", appId),
    unpin: (appId) => remove("pinnedGames", appId),
    queue: (appId) => add("gameQueue", appId),
    unqueue: (appId) => remove("gameQueue", appId),
    queueForSession: (appId) =>
      isAppId(appId) ? sessionChange((q) => (q.includes(appId) ? q : [...q, appId])) : "unchanged",
    unqueueForSession: (appId) => sessionChange((q) => q.filter((id) => id !== appId)),
    move,
    setTags,
    noteLaunch,
    forgetHistory,
    list(id) {
      switch (id) {
        case "pinned_games":
          return ranked("pinnedGames")
            .map((e) => e.appId)
            .reverse();
        case "temporary_queue_source":
          return ranked("gameQueue").map((e) => e.appId);
        case "session_queue_source":
          return [...session];
        case "history_source":
          return [...history];
        default:
          return undefined;
      }
    },
    tagsOf: (appId) => tags().find((e) => e.appId === appId)?.tags ?? [],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    teardown() {
      if (ended) return;
      ended = true;
      session = [];
      for (const stop of stops) stop();
      listeners.clear();
      open();
    },
  };
}
