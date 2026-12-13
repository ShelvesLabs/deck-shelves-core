// The discoveries resolved as smart shelves through the resolver the Home uses, with the reason
// each game is in its set. They read the library's fields, the providers' and the clock, and
// write nothing of their own: only the resolver keeps its answers.
import type { Cell, Clock, ItemId, Result, Snapshot } from "@santojon/resolver";
import { mostPlayedLike } from "../providers/most-played-like";
import type { Gather } from "../shelves/gather";
import type { ShelfResolver } from "../shelves/resolve";
import {
  AVERAGE_SESSION,
  BATTERY_PER_HOUR,
  DISCOVERIES,
  type Discovery,
  PLAYED_OFFLINE,
  type ReasonPart,
  smartFieldsOf,
} from "./catalog";

const PREFIX = "discovery:";
const LIMIT = 20;
const HEAD = 3;

export interface Found {
  readonly discovery: Discovery;
  /** The list: its head first, the first games no earlier discovery leads with. */
  readonly ids: readonly ItemId[];
  /** Whether the resolution matched more games than the list holds. */
  readonly more: boolean;
}

/** One part of a game's reason: a text key, its values, and a time to say as how long ago. */
export interface Reason {
  readonly key: string;
  readonly values?: Readonly<Record<string, string | number>>;
  readonly ago?: number;
}

export interface DiscoveryOptions {
  readonly resolver: ShelfResolver;
  readonly gather: Gather;
  /** The library's apps, in library order. */
  readonly apps: () => readonly ItemId[];
  readonly clock: () => Clock;
}

export interface Discoveries {
  readonly catalog: readonly Discovery[];
  /** Every discovery with games, in order; the empty, the failed and those on an absent
   *  provider left out. */
  resolve(signal?: AbortSignal): Promise<readonly Found[]>;
  /** The reasons of these games of a discovery. */
  reasons(
    found: Found,
    ids: readonly ItemId[],
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<ItemId, readonly Reason[]>>;
  /** The smart shelf a discovery resolves as. */
  shelfOf(discovery: Discovery): Record<string, unknown>;
}

const shelfOf = (d: Discovery): Record<string, unknown> => ({
  id: `${PREFIX}${d.id}`,
  title: "",
  limit: LIMIT,
  ...smartFieldsOf(d),
});

const usable = (r: Result) => r.state === "ready" && r.ids.length > 0 && r.absent.length === 0;

// A game leads at most one discovery: the head leaves out the games an earlier head holds, and
// the list keeps them after it.
function withHeads(results: readonly (Result | undefined)[]): Found[] {
  const led = new Set<ItemId>();
  const out: Found[] = [];
  DISCOVERIES.forEach((discovery, i) => {
    const r = results[i];
    if (!r) return;
    const head = r.ids.filter((id) => !led.has(id)).slice(0, HEAD);
    for (const id of head) led.add(id);
    const rest = r.ids.filter((id) => !head.includes(id));
    out.push({ discovery, ids: [...head, ...rest], more: (r.total ?? 0) > r.ids.length });
  });
  return out;
}

const readCell = (cell: Cell | undefined) =>
  cell && (cell.state === "known" || cell.state === "stale") ? cell.value : undefined;

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const ago =
  (key: string) =>
  (v: unknown): Reason | undefined =>
    isNumber(v) && v > 0 ? { key, ago: v } : undefined;

const whole =
  (key: string, name: string, round: (v: number) => number) =>
  (v: unknown): Reason | undefined =>
    isNumber(v) ? { key, values: { [name]: round(v) } } : undefined;

type Plain = Exclude<ReasonPart, "like">;

const PARTS: Readonly<Record<Plain, { field: string; read: (v: unknown) => Reason | undefined }>> =
  {
    played: { field: "game.lastPlayed", read: ago("discovery_reason_played") },
    added: { field: "game.added", read: ago("discovery_reason_added") },
    hours: {
      field: "game.playtime",
      read: whole("discovery_reason_hours", "hours", (m) => Math.floor(m / 60)),
    },
    compatibility: {
      field: "game.deviceCompatibility",
      // An unknown rating says nothing of the game.
      read: (v) => (typeof v === "string" && v !== "unknown" ? { key: `compat_${v}` } : undefined),
    },
    session: {
      field: AVERAGE_SESSION,
      read: whole("discovery_reason_session", "minutes", Math.round),
    },
    battery: {
      field: BATTERY_PER_HOUR,
      read: whole("discovery_reason_battery", "percent", Math.round),
    },
    offline: {
      field: PLAYED_OFFLINE,
      read: (v) => (v === true ? { key: "discovery_reason_offline" } : undefined),
    },
  };

const LIKE_FIELDS = [
  "game.playtime",
  "game.lastPlayed",
  "game.storeCategoryIds",
  "game.deviceCompatibility",
  "game.kind",
  "game.name",
  "game.sortName",
];

const plainParts = (d: Discovery) => d.reason.filter((p): p is Plain => p !== "like");

function plainReasons(snapshot: Snapshot, d: Discovery, id: ItemId): Reason[] {
  return plainParts(d).flatMap((part) => {
    const { field, read } = PARTS[part];
    const reason = read(readCell(snapshot.cells.get(field)?.get(id)));
    return reason ? [reason] : [];
  });
}

export function discoveries(o: DiscoveryOptions): Discoveries {
  async function resolveOne(d: Discovery, signal?: AbortSignal) {
    try {
      const r = await o.resolver.resolveSmartShelf(shelfOf(d), { signal });
      return usable(r) ? r : undefined;
    } catch {
      return undefined;
    }
  }

  // The most played game each one is like, by its name.
  async function likes(d: Discovery, signal?: AbortSignal): Promise<Map<ItemId, Reason>> {
    const apps = o.apps();
    const { snapshot } = await o.gather(apps, signal, new Set(LIKE_FIELDS));
    const name = (id: ItemId) => readCell(snapshot.cells.get("game.name")?.get(id));
    const liked = mostPlayedLike(snapshot, apps, o.clock(), d.smartParams ?? {});
    return new Map(
      liked.map(({ id, like }) => [
        id,
        { key: "discovery_reason_like", values: { name: String(name(like) ?? "") } },
      ]),
    );
  }

  async function reasons(found: Found, ids: readonly ItemId[], signal?: AbortSignal) {
    const d = found.discovery;
    const fields = new Set(plainParts(d).map((part) => PARTS[part].field));
    const [{ snapshot }, like] = await Promise.all([
      o.gather(ids, signal, fields),
      d.reason.includes("like") ? likes(d, signal) : new Map<ItemId, Reason>(),
    ]);
    const of = (id: ItemId): Reason[] => {
      const liked = like.get(id);
      return [...plainReasons(snapshot, d, id), ...(liked ? [liked] : [])];
    };
    return new Map(ids.map((id) => [id, of(id)] as const));
  }

  return {
    catalog: DISCOVERIES,
    async resolve(signal) {
      const results = await Promise.all(DISCOVERIES.map((d) => resolveOne(d, signal)));
      return withHeads(results);
    },
    reasons,
    shelfOf,
  };
}
