// The game lists as account fields of the document: the shape of their entries, their order and
// bounds; entries of the wrong shape left out, each id once, the tags cleaned and each list within
// its caps.
import { type FieldRule, TABLE } from "./table";
import {
  type Doc,
  dropped,
  type Issues,
  isAppId,
  isFiniteNumber,
  isRecord,
  readClock,
} from "./values";

export type GameListName = "pinnedGames" | "gameQueue" | "gameTags";

/** A game in the pinned games or the queue. */
export interface RankedEntry {
  /** `pin:<app id>` or `queue:<app id>`. */
  readonly id: string;
  readonly appId: number;
  readonly rank: number;
  /** The entry's stamp, in milliseconds since the epoch. */
  readonly updatedAt?: number;
  /** The device that stamped the entry last. */
  readonly deviceId: string;
}

/** A game's custom tags, as one entry. */
export interface TagEntry {
  /** `tags:<app id>`. */
  readonly id: string;
  readonly appId: number;
  readonly tags: readonly string[];
  readonly updatedAt?: number;
  readonly deviceId: string;
}

export interface TagBounds {
  readonly tagLength: number;
  readonly perGame: number;
}

export const ENTRY_PREFIX: Readonly<Record<GameListName, string>> = {
  pinnedGames: "pin:",
  gameQueue: "queue:",
  gameTags: "tags:",
};

// 16 lowercase hexadecimal characters, made at random once per device.
const DEVICE_ID = /^[0-9a-f]{16}$/;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Rank order: lowest rank first, then the device id, then the app id.
export function compareRanked(a: RankedEntry, b: RankedEntry): number {
  return a.rank - b.rank || byText(a.deviceId, b.deviceId) || a.appId - b.appId;
}

// The newest stamp first, ties as in rank order.
export function compareNewest(a: TagEntry, b: TagEntry): number {
  return (
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || byText(a.deviceId, b.deviceId) || a.appId - b.appId
  );
}

// Trimmed, cut, each once without regard to case (the first spelling kept), and at most a few.
export function cleanTags(tags: readonly unknown[], bounds: TagBounds): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const text = Array.from(tag.trim()).slice(0, bounds.tagLength).join("").trim();
    const folded = text.toLowerCase();
    if (text === "" || seen.has(folded)) continue;
    seen.add(folded);
    clean.push(text);
    if (clean.length === bounds.perGame) break;
  }
  return clean;
}

function readEntry(
  value: unknown,
  list: GameListName,
  at: string,
  issues: Issues,
): Doc | undefined {
  const fits =
    isRecord(value) &&
    isAppId(value.appId) &&
    value.id === `${ENTRY_PREFIX[list]}${value.appId}` &&
    typeof value.deviceId === "string" &&
    DEVICE_ID.test(value.deviceId);
  if (!fits) {
    issues.push(at);
    return undefined;
  }
  const entry: Doc = { id: value.id, appId: value.appId, deviceId: value.deviceId };
  const clock = readClock(value.updatedAt, `${at}.updatedAt`, issues);
  if (clock !== undefined) entry.updatedAt = clock;
  return entry;
}

function firstOfEach<T extends { id: string }>(entries: readonly T[]): T[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

function readEntries<T extends { id: string }>(
  value: unknown,
  at: string,
  issues: Issues,
  read: (item: unknown, at: string) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const entries = value.flatMap((item, i) => read(item, `${at}.${i}`) ?? []);
  const unique = firstOfEach(entries);
  if (unique.length !== entries.length) issues.push(at);
  return unique;
}

// The pinned games or the queue, in rank order and within the list's cap.
export function rankedList(list: "pinnedGames" | "gameQueue") {
  return (value: unknown, rule: FieldRule | undefined, at: string, issues: Issues) => {
    const entries = readEntries(value, at, issues, (item, itemAt) => {
      const entry = readEntry(item, list, itemAt, issues);
      if (!entry || !isRecord(item) || !isFiniteNumber(item.rank))
        return dropped(entry, itemAt, issues);
      return { ...entry, rank: item.rank } as unknown as RankedEntry;
    });
    return entries?.sort(compareRanked).slice(0, rule?.maxItems);
  };
}

// The custom tags: past a cap, the games with the newest stamps keep theirs.
export function readTagList(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): TagEntry[] | undefined {
  const bounds = TABLE.limits.gameTags;
  const entries = readEntries(value, at, issues, (item, itemAt) => {
    const entry = readEntry(item, "gameTags", itemAt, issues);
    const tags = isRecord(item) && Array.isArray(item.tags) ? cleanTags(item.tags, bounds) : [];
    if (!entry || tags.length === 0) return dropped(entry, itemAt, issues);
    return { ...entry, tags } as unknown as TagEntry;
  });
  if (!entries) return undefined;
  const kept = new Set<TagEntry>();
  let total = 0;
  for (const entry of [...entries].sort(compareNewest)) {
    if (kept.size === rule?.maxItems || total + entry.tags.length > bounds.total) break;
    kept.add(entry);
    total += entry.tags.length;
  }
  return entries.filter((entry) => kept.has(entry));
}
