// The copies of the settings Deck Shelves keeps in the account's roaming storage: the one this line
// syncs and the ones its earlier versions wrote, each by its exact name, so nothing else in the
// account is ever touched. By itself the cleaning takes one only when it was left alone for a month
// and this line's copy holds all it holds, both read again; any other goes on the user's word
// alone. A read that fails says nothing of the copy, so nothing is removed on it.
import type { Logger, RoamingStoragePort } from "../ports";

/** The keys earlier versions of Deck Shelves wrote, by exact name. */
export const EARLIER_COPY_KEYS: readonly string[] = [
  "deck-shelves-settings-sync-v2",
  "deck-shelves-settings-sync-v1",
];

/** How long an earlier copy is left alone before it counts as no longer in use. */
export const QUIET_MS = 30 * 86_400_000;

// Before the first version that synced, a date is a wrong clock's or in another unit.
const FIRST_DATE = Date.UTC(2020, 0, 1);

interface EarlierCopy {
  readonly key: string;
  readonly text: string;
}

/** What the account holds of Deck Shelves: this line's copy and the earlier ones still there. */
interface Held {
  readonly own: string;
  readonly earlier: readonly EarlierCopy[];
}

/** What a cleaning took: the characters the account held before and holds after. */
export interface Cleaned {
  readonly before: number;
  readonly after: number;
}

/** Why the user is asked before a copy goes: an earlier version wrote it within the last month, or
 *  it may hold what this line's copy does not. */
export type CleanQuestion = "recent" | "unsure";

/** The earlier copies as they were read, and their cleaning. */
export interface CopiesFound {
  readonly question?: CleanQuestion;
  /** Removes the copies as they were read; undefined when one could not be read again. */
  clean(): Promise<Cleaned | undefined>;
}

export interface CopiesOptions {
  readonly roaming?: RoamingStoragePort;
  /** The key this line syncs. */
  readonly inUse: string;
  readonly now: () => number;
  /** Whether a text is a copy a sync can read. */
  readonly readable: (text: string) => boolean;
  /** Whether this line's copy is the newer one and holds all an earlier copy holds. */
  readonly holds: (own: string, earlier: string) => boolean;
  /** Whether this line's copy says the user keeps the earlier ones. */
  readonly kept: (own: string) => boolean;
  readonly log?: Logger;
}

function writtenAt(text: string): number | undefined {
  try {
    const at = (JSON.parse(text) as { updatedAt?: unknown } | null)?.updatedAt;
    return typeof at === "number" && at >= FIRST_DATE ? at : undefined;
  } catch {
    return undefined;
  }
}

async function earlierIn(roaming: RoamingStoragePort, key: string): Promise<EarlierCopy[]> {
  const text = await roaming.read(key);
  return text ? [{ key, text }] : [];
}

async function heldIn(roaming: RoamingStoragePort, inUse: string): Promise<Held> {
  const own = (await roaming.read(inUse)) ?? "";
  const earlier = await Promise.all(EARLIER_COPY_KEYS.map((key) => earlierIn(roaming, key)));
  return { own, earlier: earlier.flat() };
}

const sizeOf = ({ own, earlier }: Held) =>
  earlier.reduce((total, { text }) => total + text.length, own.length);

export function syncCopies(o: CopiesOptions) {
  const { roaming } = o;
  const remove = roaming?.remove?.bind(roaming);

  const unread = (error: unknown) => {
    o.log?.warn("sync: the earlier copies could not be read", { error: String(error) });
    return undefined;
  };

  const whole = (held: Held) => (o.readable(held.own) ? held : undefined);

  // Undefined where the place cannot remove, a read failed or this line has no copy to keep.
  async function look(): Promise<Held | undefined> {
    if (!remove || !roaming) return undefined;
    return heldIn(roaming, o.inUse).then(whole, unread);
  }

  // A copy with no date may be anyone's last write.
  function quiet({ text }: EarlierCopy) {
    const at = writtenAt(text);
    return at !== undefined && o.now() - at >= QUIET_MS;
  }

  function doubtOf(own: string, copy: EarlierCopy): CleanQuestion | undefined {
    if (writtenAt(copy.text) === undefined || !o.holds(own, copy.text)) return "unsure";
    return quiet(copy) ? undefined : "recent";
  }

  function questionOf({ own, earlier }: Held): CleanQuestion | undefined {
    const doubts = earlier.map((copy) => doubtOf(own, copy));
    return doubts.find((doubt) => doubt === "unsure") ?? doubts.find(Boolean);
  }

  // Only the text that was judged goes: one written since stays.
  async function take({ key, text }: EarlierCopy): Promise<string[]> {
    if (!remove || (await roaming?.read(key)) !== text) return [];
    await remove(key);
    return [key];
  }

  async function takeAll(copies: readonly EarlierCopy[]) {
    const keys: string[] = [];
    for (const copy of copies) keys.push(...(await take(copy)));
    if (keys.length > 0) o.log?.info("sync: earlier copies removed", { keys });
  }

  const failed = (error: unknown) => {
    o.log?.warn("sync: the earlier copies could not be cleaned", { error: String(error) });
  };

  async function clean(seen: Held): Promise<Cleaned | undefined> {
    const now = await look();
    if (!now) return undefined;
    await takeAll(seen.earlier).catch(failed);
    const after = await look();
    return after && { before: sizeOf(now), after: sizeOf(after) };
  }

  return {
    /** Whether the place can remove a copy. */
    available: remove !== undefined,
    /** The earlier copies there are; undefined when they, or this line's own, cannot be read. */
    async find(): Promise<CopiesFound | undefined> {
      const seen = await look();
      return seen && { question: questionOf(seen), clean: () => clean(seen) };
    },
    /** Removes the earlier copies left alone for a month that this line's copy holds whole, unless
     *  it says the user keeps them. */
    async removeHeld(): Promise<void> {
      const seen = await look();
      if (!seen || o.kept(seen.own)) return;
      const held = seen.earlier.filter((copy) => quiet(copy) && o.holds(seen.own, copy.text));
      await takeAll(held).catch(failed);
    },
  };
}

export type SyncCopies = ReturnType<typeof syncCopies>;
