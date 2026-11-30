// The suggestions the user has seen, so a new one carries its mark and the start toasts only for
// one not seen yet. The newest 100 are kept.
import type { StoragePort } from "../ports";

export const SEEN_KEY = "suggestions-seen-v1";
const KEPT = 100;

export function seenSuggestions(storage: StoragePort | undefined) {
  let seen: string[] = [];
  const loaded = (
    storage?.read(SEEN_KEY).then(
      (stored) => {
        if (Array.isArray(stored))
          seen = [...stored.filter((id) => typeof id === "string"), ...seen];
      },
      () => {},
    ) ?? Promise.resolve()
  ).then(() => {});
  return {
    loaded,
    isNew: (id: string) => !seen.includes(id),
    /** Marks these seen; nothing is written when all were. */
    mark(ids: readonly string[]) {
      const fresh = ids.filter((id) => !seen.includes(id));
      if (!fresh.length) return;
      seen = [...seen, ...fresh].slice(-KEPT);
      void storage?.write(SEEN_KEY, seen).catch(() => {});
    },
  };
}

export type SeenSuggestions = ReturnType<typeof seenSuggestions>;
