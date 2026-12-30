// The recipes' answers, kept per shelf for the shelf's refresh interval and across restarts.
import type { ItemId } from "@santojon/resolver";
import type { EnvironmentPort, StoragePort } from "../ports";

export const ANSWERS_KEY = "smart-answers-v2";
// The earlier record named the account by the port's id: its answers are dropped, never moved.
const EARLIER_KEY = "smart-answers-v1";
const MAX_KEPT = 200;

export interface AnswerKey {
  /** The account's key, "" while none is known. */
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
  /** When the answer kept for the key was given, if one is kept. */
  keptAt(key: AnswerKey): number | undefined;
  keep(key: AnswerKey, apps: readonly ItemId[]): void;
  /** Drops every answer of a shelf, its recipes' included. */
  drop(shelfId: string): void;
  /** Drops every shelf's answers of a recipe. */
  dropRecipe(mode: string): void;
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

// Whether a kept answer, by its key as text, is one to drop.
type Dropped = (text: string) => boolean;

const namedIn = (text: string) =>
  JSON.parse(text) as [account: string, shelf: string, mode: string];

function ofShelf(shelfId: string): Dropped {
  return (text) => {
    const [, shelf] = namedIn(text);
    return shelf === shelfId || shelf.startsWith(`${shelfId}:`);
  };
}

function ofRecipe(mode: string): Dropped {
  return (text) => namedIn(text)[2] === mode;
}

// A stored entry, taken unless a newer answer or a drop made before the read already decided it.
function takeStored(kept: Map<string, Kept>, entry: unknown, drops: readonly Dropped[]): void {
  if (!Array.isArray(entry) || typeof entry[0] !== "string") return;
  const [text, at, apps] = entry;
  const dropped = drops.some((gone) => gone(text));
  if (typeof at === "number" && Array.isArray(apps) && !kept.has(text) && !dropped)
    kept.set(text, { at, apps: apps.filter(Number.isFinite) });
}

function loadStored(kept: Map<string, Kept>, stored: unknown, drops: readonly Dropped[]): void {
  if (!Array.isArray(stored)) return;
  for (const entry of stored) takeStored(kept, entry, drops);
}

// Removes the answers to drop; true when there were some.
function dropKept(kept: Map<string, Kept>, dropped: Dropped): boolean {
  const gone = [...kept.keys()].filter(dropped);
  for (const text of gone) kept.delete(text);
  return gone.length > 0;
}

export function recipeAnswers(o: {
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
}): RecipeAnswers {
  const kept = new Map<string, Kept>();
  let ended = false;
  let hits = 0;
  let misses = 0;
  let cancelWrite: (() => void) | undefined;
  // Drops and a forget made before the stored answers come back win over them.
  let drops: Dropped[] | undefined = [];
  let forgotten = false;
  // Writes and removals land one after another, so a forget is never undone by an earlier write.
  let storing: Promise<unknown> = Promise.resolve();
  const inOrder = (change: () => Promise<unknown> | undefined) => {
    storing = storing.then(change).catch(() => {});
  };

  function load(stored: unknown): void {
    if (!ended && !forgotten) loadStored(kept, stored, drops ?? []);
  }

  const ready = (async () => {
    try {
      load(await o.storage?.read(ANSWERS_KEY));
    } catch {
      // A record that cannot be read starts empty.
    }
    drops = undefined;
  })();
  inOrder(() => o.storage?.remove(EARLIER_KEY));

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
    inOrder(() => o.storage?.write(ANSWERS_KEY, entries));
  }
  function persist() {
    if (!o.storage) {
      if (kept.size > MAX_KEPT) write();
      return;
    }
    cancelWrite ??= o.environment.timers.set(0, write);
  }

  function drop(dropped: Dropped) {
    drops?.push(dropped);
    if (dropKept(kept, dropped)) persist();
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
    keptAt: (key) => kept.get(textOf(key))?.at,
    reuses: () => ({ hits, misses }),
    keep(key, apps) {
      if (ended) return;
      kept.set(textOf(key), { at: o.environment.clock.now(), apps: [...apps] });
      persist();
    },
    drop: (shelfId) => drop(ofShelf(shelfId)),
    dropRecipe: (mode) => drop(ofRecipe(mode)),
    size: () => (kept.size ? JSON.stringify(trimmed()).length : 0),
    clear() {
      forgotten = true;
      kept.clear();
      cancelWrite?.();
      cancelWrite = undefined;
      inOrder(() => o.storage?.remove(ANSWERS_KEY));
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
