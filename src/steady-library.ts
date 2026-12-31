// The place's library, telling a change only when something it lists moved. A notice for the whole
// library that finds every app, collection, tab and friend's activity as it was is dropped; one
// that finds only some apps changed names just those. A notice that names apps goes on as it came,
// since their art may have moved, and says which of them the listing moved for.
import type { LibraryApp, LibraryPort } from "./ports";

type Listener = Parameters<LibraryPort["subscribe"]>[0];
export type LibraryChange = Parameters<Listener>[0];

/** Whether a change moved what the library lists: a change of the whole of it does, one that names
 *  apps when the listing of any of them moved. */
export const listingMoved = (change: LibraryChange) =>
  !change.apps || (change.listed ?? change.apps).length > 0;

interface Listed {
  readonly loaded: boolean;
  readonly apps: Map<number, string>;
  /** The collections, tabs and friends' activity, as one text. */
  readonly rest: string;
}

const restOf = (library: LibraryPort) =>
  JSON.stringify([library.collections(), library.tabs(), library.friends?.()]);

function listedOf(library: LibraryPort): Listed {
  const apps = new Map(library.apps().map((app) => [app.appId, JSON.stringify(app)]));
  return { loaded: library.loaded, apps, rest: restOf(library) };
}

// Writes the named apps' listings over the earlier ones, giving those that moved.
function relisted(before: Listed, named: readonly LibraryApp[]): number[] {
  const moved: number[] = [];
  for (const app of named) {
    const text = JSON.stringify(app);
    if (before.apps.get(app.appId) !== text) moved.push(app.appId);
    before.apps.set(app.appId, text);
  }
  return moved;
}

// A notice that names apps changes only those, when the library still lists the same apps; all of
// them moved when it does not, or when its lists or the friends' activity moved.
function withNamed(before: Listed, library: LibraryPort, ids: readonly number[]) {
  const now = library.apps();
  const wanted = new Set(ids);
  const named = now.filter((app) => wanted.has(app.appId));
  const same = now.length === before.apps.size && ids.every((id) => before.apps.has(id));
  if (!same || named.length !== wanted.size || library.loaded !== before.loaded)
    return { listed: listedOf(library), moved: ids };
  const moved = relisted(before, named);
  const rest = restOf(library);
  const listed = { loaded: library.loaded, apps: before.apps, rest };
  return { listed, moved: rest === before.rest ? moved : ids };
}

const sameMembers = (a: Listed, b: Listed) =>
  a.loaded === b.loaded && a.rest === b.rest && a.apps.size === b.apps.size;

const changedApps = (before: Listed, now: Listed): number[] =>
  [...now.apps].filter(([id, text]) => before.apps.get(id) !== text).map(([id]) => id);

// What a notice for the whole library tells: nothing, some apps, or all of it.
function moved(before: Listed, now: Listed): LibraryChange | undefined {
  if (!sameMembers(before, now)) return {};
  const apps = changedApps(before, now);
  if (apps.length === 0) return undefined;
  return apps.length < now.apps.size && apps.every((id) => before.apps.has(id)) ? { apps } : {};
}

/** The library with its notices for the whole of it checked against what it listed before. */
export function steadyLibrary(library: LibraryPort | undefined): LibraryPort | undefined {
  return library && steady(library);
}

function steady(library: LibraryPort): LibraryPort {
  const listeners = new Set<Listener>();
  let listed: Listed | undefined;
  let stop: (() => void) | undefined;

  function tell(change: LibraryChange) {
    for (const listener of [...listeners]) listener(change);
  }

  function heard(change: LibraryChange) {
    const before = listed ?? listedOf(library);
    if (change.apps) {
      const named = withNamed(before, library, change.apps);
      listed = named.listed;
      tell({ apps: change.apps, listed: named.moved });
      return;
    }
    listed = listedOf(library);
    const told = moved(before, listed);
    if (told) tell(told);
  }

  function subscribe(listener: Listener) {
    listeners.add(listener);
    listed ??= listedOf(library);
    stop ??= library.subscribe(heard);
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      stop?.();
      stop = undefined;
      listed = undefined;
    };
  }

  return new Proxy(library, {
    get: (target, key) => (key === "subscribe" ? subscribe : Reflect.get(target, key)),
  });
}
