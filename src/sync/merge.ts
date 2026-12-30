// Two devices' documents to one: each sync list by id, the newer clock winning; deletions by
// tombstone; the scalar bag whole from the side with the newer preferences clock; and what is local
// to a device always from it. Either order gives the same synced fields.
import { mergeGameLists } from "../game-lists/merge";
import { fieldsOf, type SettingsDocument, TABLE } from "../settings/model";
import { canonical } from "../settings/stamp";

type Doc = Record<string, unknown>;
type Entity = { readonly id: string; readonly updatedAt?: unknown };
type Tombstones = Record<string, number>;

const GAME_LISTS = ["pinnedGames", "gameQueue", "gameTags"] as const;
/** The lists merged entity by entity; the game lists merge entry by entry on their own. */
export const SYNC_LISTS = fieldsOf("syncList").filter(
  (field) => !(GAME_LISTS as readonly string[]).includes(field),
);
const LOCAL_ONLY = fieldsOf("localOnly");
const TOMBSTONE_TTL_MS = (TABLE.limits.tombstoneDays ?? 60) * 86_400_000;
export const GAME_LIST_ENTRY = /^(pin|queue|tags):/;

const clockOf = (e: Entity): number => (typeof e.updatedAt === "number" ? e.updatedAt : 0);

// The backend's sanitizer drops false and empty values, so a copy holding them says the same.
function isBlank(value: unknown): boolean {
  if (value === false || value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.every((x) => x === false);
  return typeof value === "object" && Object.keys(value as object).length === 0;
}

function blankless(e: Entity): string {
  const record = e as Doc;
  return canonical(Object.fromEntries(Object.entries(record).filter(([, v]) => !isBlank(v))));
}

function newer<T extends Entity>(a: T, b: T): T {
  const ca = clockOf(a);
  const cb = clockOf(b);
  if (ca === cb) return tied(a, b);
  return ca > cb ? a : b;
}

// Between equal clocks: of two copies that say the same, the shorter, or the first when only their
// key order differs, so a copy written in another order never replaces this device's own; else the
// greater text.
function tied<T extends Entity>(a: T, b: T): T {
  const ja = JSON.stringify(a);
  const jb = JSON.stringify(b);
  if (blankless(a) === blankless(b)) return jb.length < ja.length ? b : a;
  return ja >= jb ? a : b;
}

function mergeTombstones(a: Tombstones, b: Tombstones, now: number): Tombstones {
  const out: Tombstones = { ...a };
  for (const [id, at] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, at);
  for (const [id, at] of Object.entries(out)) if (now - at > TOMBSTONE_TTL_MS) delete out[id];
  return out;
}

// An edit newer than the delete brings the entity back, and one never deleted stays whatever its
// clock says, or with none.
function deleted(e: Entity, tombstones: Tombstones): boolean {
  const at = tombstones[e.id];
  return at !== undefined && at >= clockOf(e);
}

function inOrder<T extends Entity>(merged: T[], order: readonly string[]): T[] {
  const position = new Map(order.map((id, i) => [id, i] as const));
  const rank = (e: T) => position.get(e.id) ?? Number.MAX_SAFE_INTEGER;
  return merged
    .slice()
    .sort((x, y) => rank(x) - rank(y) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

function mergeList<T extends Entity>(
  a: readonly T[],
  b: readonly T[],
  tombstones: Tombstones,
  order: readonly string[],
): T[] {
  const byId = new Map<string, T>();
  for (const e of a) byId.set(e.id, e);
  for (const e of b) {
    const seen = byId.get(e.id);
    byId.set(e.id, seen ? newer(seen, e) : e);
  }
  return inOrder(
    [...byId.values()].filter((e) => !deleted(e, tombstones)),
    order,
  );
}

const listOf = (doc: Doc, field: string): Entity[] =>
  Array.isArray(doc[field]) ? (doc[field] as Entity[]) : [];
const clockOfDoc = (doc: Doc): number =>
  typeof doc.preferencesUpdatedAt === "number" ? doc.preferencesUpdatedAt : 0;
const tombstonesOf = (doc: Doc): Tombstones =>
  doc.syncTombstones && typeof doc.syncTombstones === "object"
    ? (doc.syncTombstones as Tombstones)
    : {};

// An entity that outlived its tombstone is back, and a save keeps no tombstone for a live id.
function withoutLive(tombstones: Tombstones, doc: Doc): Tombstones {
  const live = new Set(
    fieldsOf("syncList").flatMap((field) => listOf(doc, field).map((e) => e.id)),
  );
  return Object.fromEntries(Object.entries(tombstones).filter(([id]) => !live.has(id)));
}

type PlaceConfig = { values: Doc; updatedAt?: Record<string, number> };

const placeConfigOf = (value: unknown): PlaceConfig | undefined =>
  value && typeof value === "object" && (value as PlaceConfig).values
    ? (value as PlaceConfig)
    : undefined;

// The settings an edition keeps for its place, each value by its own clock.
function mergePlaceConfig(local: unknown, remote: unknown): PlaceConfig | undefined {
  const l = placeConfigOf(local);
  const r = placeConfigOf(remote);
  if (!r || Object.keys(r.values).length === 0) return l;
  if (!l) return r;
  const values = { ...l.values };
  const updatedAt = { ...l.updatedAt };
  for (const [key, value] of Object.entries(r.values)) {
    const at = r.updatedAt?.[key] ?? 0;
    if (!(key in values) || at > (updatedAt[key] ?? 0)) {
      values[key] = value;
      updatedAt[key] = at;
    }
  }
  return { values, updatedAt };
}

export interface MergeOptions {
  /** `keepLocal` keeps the local scalar bag whatever the clocks say. */
  readonly scalars?: "auto" | "keepLocal";
  readonly now: number;
}

export function mergeSettings(
  local: SettingsDocument,
  remote: SettingsDocument,
  options: MergeOptions,
): SettingsDocument {
  const la = local as Doc;
  const rb = remote as Doc;
  const lp = clockOfDoc(la);
  const rp = clockOfDoc(rb);
  const keepLocal = options.scalars === "keepLocal";
  // A tie keeps local, so a stale remote cannot flip this device's own toggles.
  const base = !keepLocal && rp > lp ? rb : la;
  const out: Doc = { ...base };
  const schema = Math.max(Number(la.schemaVersion ?? 0), Number(rb.schemaVersion ?? 0));
  if (schema > 0) out.schemaVersion = schema;
  const tombstones = mergeTombstones(tombstonesOf(la), tombstonesOf(rb), options.now);
  out.syncTombstones = tombstones;
  out.preferencesUpdatedAt = keepLocal ? lp : Math.max(lp, rp);
  for (const field of SYNC_LISTS) {
    const order = listOf(base, field).map((e) => e.id);
    out[field] = mergeList(listOf(la, field), listOf(rb, field), tombstones, order);
  }
  const lists = mergeGameLists(
    { ...pickLists(la), syncTombstones: tombstones },
    { ...pickLists(rb), syncTombstones: tombstones },
  );
  for (const field of GAME_LISTS) out[field] = lists[field];
  out.syncTombstones = withoutLive(tombstones, out);
  const place = mergePlaceConfig(la.hubConfig, rb.hubConfig);
  if (place) out.hubConfig = place;
  else delete out.hubConfig;
  for (const field of LOCAL_ONLY) {
    if (la[field] === undefined) delete out[field];
    else out[field] = la[field];
  }
  return out;
}

function pickLists(doc: Doc): Doc {
  return Object.fromEntries(
    GAME_LISTS.filter((f) => Array.isArray(doc[f])).map((f) => [f, doc[f]]),
  );
}
