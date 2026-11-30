// Two devices' game lists to one, each game decided on its own: the later stamp wins, then the
// greater device id, and a tombstone at least as recent as the winner removes the game.
import {
  compareNewest,
  compareRanked,
  type RankedEntry,
  type TagEntry,
} from "../settings/game-lists";
import { TABLE } from "../settings/table";

export interface GameListParts {
  readonly pinnedGames?: readonly RankedEntry[];
  readonly gameQueue?: readonly RankedEntry[];
  readonly gameTags?: readonly TagEntry[];
  /** Removal stamps by entry id; other entities' tombstones pass through. */
  readonly syncTombstones?: Readonly<Record<string, number>>;
}

type Entry = RankedEntry | TagEntry;

const stampOf = (e: Entry) => e.updatedAt ?? 0;

function winner<T extends Entry>(a: T | undefined, b: T | undefined): T | undefined {
  if (!a || !b) return a ?? b;
  if (stampOf(a) !== stampOf(b)) return stampOf(a) > stampOf(b) ? a : b;
  return a.deviceId >= b.deviceId ? a : b;
}

function mergeList<T extends Entry>(
  a: readonly T[] = [],
  b: readonly T[] = [],
  tombstones: Readonly<Record<string, number>>,
): T[] {
  const ours = new Map(a.map((e) => [e.id, e]));
  const theirs = new Map(b.map((e) => [e.id, e]));
  const out: T[] = [];
  for (const id of new Set([...ours.keys(), ...theirs.keys()])) {
    const won = winner(ours.get(id), theirs.get(id));
    const removed = tombstones[id];
    if (won && !(removed !== undefined && removed >= stampOf(won))) out.push(won);
  }
  return out;
}

// Past a cap the first in rank order stay, and for tags the newest stamps.
function cappedTags(entries: TagEntry[]): TagEntry[] {
  const { total } = TABLE.limits.gameTags;
  const max = TABLE.fields.gameTags?.maxItems ?? Number.POSITIVE_INFINITY;
  const kept = new Set<TagEntry>();
  let count = 0;
  for (const entry of [...entries].sort(compareNewest)) {
    if (kept.size === max || count + entry.tags.length > total) break;
    kept.add(entry);
    count += entry.tags.length;
  }
  return entries.filter((e) => kept.has(e)).sort((x, y) => x.appId - y.appId);
}

/** The game lists of two documents merged; the same whichever comes first, and again. */
export function mergeGameLists(a: GameListParts, b: GameListParts): Required<GameListParts> {
  const tombstones: Record<string, number> = { ...a.syncTombstones };
  for (const [id, at] of Object.entries(b.syncTombstones ?? {}))
    tombstones[id] = Math.max(at, tombstones[id] ?? at);
  const ranked = (list: "pinnedGames" | "gameQueue") =>
    mergeList(a[list], b[list], tombstones)
      .sort(compareRanked)
      .slice(0, TABLE.fields[list]?.maxItems);
  return {
    pinnedGames: ranked("pinnedGames"),
    gameQueue: ranked("gameQueue"),
    gameTags: cappedTags(mergeList(a.gameTags, b.gameTags, tombstones)),
    syncTombstones: tombstones,
  };
}
