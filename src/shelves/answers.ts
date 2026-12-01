// The recipes' answers, kept per shelf for the shelf's refresh interval and across restarts.
import type { ItemId } from "@santojon/resolver";
import type { EnvironmentPort, StoragePort } from "../ports";

export const ANSWERS_KEY = "smart-answers-v1";
const MAX_KEPT = 200;

export interface AnswerKey {
  readonly account: string;
  /** The shelf, or `<shelf>:<mode>` for one recipe of a shelf with several. */
  readonly shelfId: string;
  readonly mode: string;
  readonly limit: number;
  readonly params: Readonly<Record<string, number>>;
}

export interface RecipeAnswers {
  /** Settles once the stored answers are read. */
  readonly ready: Promise<void>;
  reuse(key: AnswerKey, maxAge: number): readonly ItemId[] | undefined;
  keep(key: AnswerKey, apps: readonly ItemId[]): void;
  /** Drops every answer of a shelf, its recipes' included. */
  drop(shelfId: string): void;
  /** The size of the kept answers as they are written, in characters. */
  size(): number;
  /** How often a recipe found its answer kept, and how often it did not. */
  reuses(): { readonly hits: number; readonly misses: number };
  /** Forgets every answer, kept and written. */
  clear(): void;
  teardown(): void;
}

type Kept = { at: number; apps: ItemId[] };

const textOf = (k: AnswerKey) => {
  const params = Object.keys(k.params)
    .sort()
    .map((name) => [name, k.params[name]]);
  return JSON.stringify([k.account, k.shelfId, k.mode, k.limit, params]);
};
const shelfOf = (text: string) => (JSON.parse(text) as [string, string])[1];

export function recipeAnswers(o: {
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
}): RecipeAnswers {
  const kept = new Map<string, Kept>();
  let ended = false;
  let hits = 0;
  let misses = 0;
  let cancelWrite: (() => void) | undefined;

  const ready = (async () => {
    try {
      const stored = await o.storage?.read(ANSWERS_KEY);
      if (ended || !Array.isArray(stored)) return;
      for (const entry of stored) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
        const [text, at, apps] = entry;
        if (typeof at === "number" && Array.isArray(apps) && !kept.has(text))
          kept.set(text, { at, apps: apps.filter(Number.isFinite) });
      }
    } catch {
      // A record that cannot be read starts empty.
    }
  })();

  // The most recent answers only, written once per turn.
  function trimmed(): [string, number, ItemId[]][] {
    return [...kept]
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_KEPT)
      .map(([text, k]) => [text, k.at, k.apps]);
  }
  function write() {
    cancelWrite = undefined;
    const entries = trimmed();
    kept.clear();
    for (const [text, at, apps] of entries) kept.set(text, { at, apps });
    o.storage?.write(ANSWERS_KEY, entries).catch(() => {});
  }
  function persist() {
    if (!o.storage) {
      if (kept.size > MAX_KEPT) write();
      return;
    }
    cancelWrite ??= o.environment.timers.set(0, write);
  }

  return {
    ready,
    reuse(key, maxAge) {
      const found = kept.get(textOf(key));
      const fresh = found && o.environment.clock.now() - found.at < maxAge ? found.apps : undefined;
      if (fresh) hits++;
      else misses++;
      return fresh;
    },
    reuses: () => ({ hits, misses }),
    keep(key, apps) {
      if (ended) return;
      kept.set(textOf(key), { at: o.environment.clock.now(), apps: [...apps] });
      persist();
    },
    drop(shelfId) {
      let dropped = false;
      for (const text of [...kept.keys()]) {
        const shelf = shelfOf(text);
        if (shelf === shelfId || shelf.startsWith(`${shelfId}:`))
          dropped = kept.delete(text) || dropped;
      }
      if (dropped) persist();
    },
    size: () => (kept.size ? JSON.stringify(trimmed()).length : 0),
    clear() {
      kept.clear();
      cancelWrite?.();
      cancelWrite = undefined;
      o.storage?.remove(ANSWERS_KEY).catch(() => {});
    },
    teardown() {
      if (ended) return;
      ended = true;
      if (cancelWrite) {
        cancelWrite();
        write();
      }
    },
  };
}
