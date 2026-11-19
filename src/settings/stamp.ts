// The stamping rule a save applies: entity clocks, tombstones and the preferences clock.
import { ENTRY_PREFIX } from "./game-lists";
import { fieldsOf, TABLE } from "./table";
import { type Doc, isFiniteNumber, isRecord } from "./values";

const DAY = 86_400_000;
const GAME_LISTS = new Set(Object.keys(ENTRY_PREFIX));

const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  a < b ? -1 : a > b ? 1 : 0;

// JSON with every object's keys in sorted order, for comparing documents by content.
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    isRecord(v) ? Object.fromEntries(Object.entries(v).sort(byKey)) : v,
  );
}

// What a save compares: the entity without its clock, and a game-list entry without its device.
function content(entity: Doc, gameList: boolean): string {
  const { updatedAt: _clock, ...rest } = entity;
  if (gameList) delete rest.deviceId;
  return canonical(rest);
}

// Every top-level field outside the sync lists, the bookkeeping and the local-only fields.
export function scalarBag(doc: Doc): Doc {
  const left = new Set([...fieldsOf("syncList"), ...fieldsOf("localOnly"), "syncTombstones"]);
  left.add("preferencesUpdatedAt");
  return Object.fromEntries(Object.entries(doc).filter(([name]) => !left.has(name)));
}

// A game-list stamp never goes back: one past the entry's last stamp or its tombstone's, so a
// device whose clock is behind can still change what it sees.
function later(now: number, ...times: unknown[]): number {
  return Math.max(now, ...times.filter(isFiniteNumber).map((time) => time + 1));
}

function stampList(
  list: string,
  before: unknown,
  after: readonly unknown[],
  tombstones: Doc,
  context: { now: number; deviceId: string },
): unknown[] {
  const gameList = GAME_LISTS.has(list);
  const previous = new Map<unknown, Doc>();
  for (const entity of Array.isArray(before) ? before : []) {
    if (isRecord(entity)) previous.set(entity.id, entity);
  }
  const stamped = after.map((entity) => {
    if (!isRecord(entity)) return entity;
    const id = String(entity.id);
    const prior = previous.get(entity.id);
    previous.delete(entity.id);
    const tombstone = tombstones[id];
    delete tombstones[id];
    if (prior && content(prior, gameList) === content(entity, gameList)) {
      const kept = { ...entity, updatedAt: prior.updatedAt ?? entity.updatedAt };
      return gameList ? { ...kept, deviceId: prior.deviceId } : kept;
    }
    if (!gameList) return { ...entity, updatedAt: context.now };
    const updatedAt = later(context.now, prior?.updatedAt, tombstone);
    return { ...entity, updatedAt, deviceId: context.deviceId };
  });
  for (const [id, prior] of previous) {
    const key = String(id);
    tombstones[key] = gameList ? later(context.now, prior.updatedAt, tombstones[key]) : context.now;
  }
  return stamped;
}

function pruned(tombstones: Doc, next: Doc, now: number): Doc {
  const horizon = now - TABLE.limits.tombstoneDays * DAY;
  const syncing = next.cloudSyncEnabled === true;
  const synced = isFiniteNumber(next.cloudSyncLastSyncedAt) ? next.cloudSyncLastSyncedAt : 0;
  return Object.fromEntries(
    Object.entries(tombstones).filter(
      ([, time]) => isFiniteNumber(time) && (time >= horizon || (syncing && time > synced)),
    ),
  );
}

// The next document as a save stores it, stamped against the previous one at `now`.
export function stamp(previous: Doc | undefined, next: Doc, now: number, deviceId: string): Doc {
  const tombstones: Doc = { ...(isRecord(next.syncTombstones) ? next.syncTombstones : {}) };
  const out: Doc = { ...next };
  for (const list of fieldsOf("syncList")) {
    const entities = next[list];
    if (Array.isArray(entities)) {
      out[list] = stampList(list, previous?.[list], entities, tombstones, { now, deviceId });
    }
  }
  out.syncTombstones = pruned(tombstones, next, now);
  const changed = !previous || canonical(scalarBag(previous)) !== canonical(scalarBag(next));
  const clock = changed ? now : (next.preferencesUpdatedAt ?? previous?.preferencesUpdatedAt);
  if (clock !== undefined) out.preferencesUpdatedAt = clock;
  return out;
}
