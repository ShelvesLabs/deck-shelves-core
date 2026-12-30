// The copies of the settings Deck Shelves keeps in the account's roaming storage: the one this line
// syncs and the ones its earlier versions wrote, each by its exact name, so nothing else in the
// account is ever touched. A copy an earlier version wrote lately may still be in use on another
// device: only one left alone for a month goes without a question.
import type { Logger, RoamingStoragePort } from "../ports";

/** The keys earlier versions of Deck Shelves wrote, by exact name. */
export const EARLIER_COPY_KEYS: readonly string[] = [
  "deck-shelves-settings-sync-v2",
  "deck-shelves-settings-sync-v1",
];

/** How long an earlier copy is left alone before it counts as no longer in use. */
export const QUIET_MS = 30 * 86_400_000;

interface EarlierCopy {
  readonly key: string;
  readonly size: number;
  /** When it was last written, when it says. */
  readonly writtenAt?: number;
}

/** What the account holds of Deck Shelves, in characters, with the earlier copies still there. */
interface Held {
  readonly own: number;
  readonly earlier: readonly EarlierCopy[];
}

/** What a cleaning took: the characters the account held before and holds after. */
export interface Cleaned {
  readonly before: number;
  readonly after: number;
}

export interface CopiesOptions {
  readonly roaming?: RoamingStoragePort;
  /** The key this line syncs. */
  readonly inUse: string;
  readonly now: () => number;
  readonly log?: Logger;
}

function writtenAt(text: string): number | undefined {
  try {
    const at = (JSON.parse(text) as { updatedAt?: unknown } | null)?.updatedAt;
    return typeof at === "number" ? at : undefined;
  } catch {
    return undefined;
  }
}

async function earlierOf(roaming: RoamingStoragePort, key: string): Promise<EarlierCopy[]> {
  const text = await roaming.read(key);
  return text ? [{ key, size: text.length, writtenAt: writtenAt(text) }] : [];
}

async function heldIn(roaming: RoamingStoragePort, inUse: string): Promise<Held> {
  const own = (await roaming.read(inUse))?.length ?? 0;
  const earlier = await Promise.all(EARLIER_COPY_KEYS.map((key) => earlierOf(roaming, key)));
  return { own, earlier: earlier.flat() };
}

const sizeOf = (held: Held) => held.earlier.reduce((total, copy) => total + copy.size, held.own);

export function syncCopies(o: CopiesOptions) {
  const { roaming } = o;
  const remove = roaming?.remove?.bind(roaming);

  // A copy with no date may be anyone's last write.
  const quiet = (copy: EarlierCopy) =>
    copy.writtenAt !== undefined && o.now() - copy.writtenAt >= QUIET_MS;

  async function held(): Promise<Held | undefined> {
    return roaming && remove ? heldIn(roaming, o.inUse) : undefined;
  }

  // None goes while this line has no copy of its own in the account.
  const removable = (all: Held | undefined) => (all && all.own > 0 ? all.earlier : []);

  async function take(copies: readonly EarlierCopy[]) {
    for (const copy of copies) await remove?.(copy.key);
    if (copies.length > 0)
      o.log?.info("sync: earlier copies removed", { keys: copies.map((copy) => copy.key) });
  }

  const failed = (error: unknown) => {
    o.log?.warn("sync: the earlier copies could not be cleaned", { error: String(error) });
    return undefined;
  };

  return {
    /** Whether the place can remove a copy. */
    available: remove !== undefined,
    /** Whether an earlier version wrote a copy within the last month, or one that says not when. */
    async inUse(): Promise<boolean> {
      return removable(await held().catch(failed)).some((copy) => !quiet(copy));
    },
    /** Removes the earlier copies left alone for a month. */
    async removeQuiet(): Promise<void> {
      await take(removable(await held().catch(failed)).filter(quiet)).catch(failed);
    },
    /** Removes every earlier copy; undefined when the place cannot or a read failed. */
    async clean(): Promise<Cleaned | undefined> {
      const before = await held().catch(failed);
      if (!before || !roaming) return undefined;
      await take(removable(before)).catch(failed);
      const after = await heldIn(roaming, o.inUse).catch(failed);
      return after && { before: sizeOf(before), after: sizeOf(after) };
    },
  };
}

export type SyncCopies = ReturnType<typeof syncCopies>;
