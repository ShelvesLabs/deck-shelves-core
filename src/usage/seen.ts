// The suggestions the user has seen, so a new one carries its mark and the start toasts only for
// one not seen yet. The newest 100 are kept.
import type { StoragePort } from "../ports";

export const SEEN_KEY = "suggestions-seen-v1";
const KEPT = 100;

async function readSeen(storage: StoragePort, after?: Promise<void>): Promise<string[]> {
  await after;
  const stored = await storage.read(SEEN_KEY).catch(() => undefined);
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
}

/** The seen marks, read once `readAfter` settles: after the earlier line's copy reached them. */
export function seenSuggestions(storage: StoragePort | undefined, readAfter?: Promise<void>) {
  let seen: string[] = [];
  const loaded = storage
    ? readSeen(storage, readAfter).then((stored) => {
        seen = [...new Set([...stored, ...seen])];
      })
    : Promise.resolve();
  return {
    loaded,
    isNew: (id: string) => !seen.includes(id),
    /** Marks these seen; nothing is written when all were, and nothing before the read. */
    mark(ids: readonly string[]) {
      const fresh = ids.filter((id) => !seen.includes(id));
      if (!fresh.length) return;
      seen = [...seen, ...fresh].slice(-KEPT);
      if (storage) void loaded.then(() => storage.write(SEEN_KEY, seen)).catch(() => {});
    },
  };
}

export type SeenSuggestions = ReturnType<typeof seenSuggestions>;
