// The place's library, telling a change only when something it lists moved. A notice for the whole
// library that finds every app, collection, tab and friend's activity as it was is dropped; one
// that finds only some apps changed names just those.
import type { LibraryPort } from "./ports";

type Change = { readonly apps?: readonly number[] };
type Listener = (change: Change) => void;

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

// A notice that names apps changes only those, when the library still lists the same apps.
function withNamed(before: Listed, library: LibraryPort, ids: readonly number[]): Listed {
  const now = library.apps();
  const wanted = new Set(ids);
  const named = now.filter((app) => wanted.has(app.appId));
  const same = now.length === before.apps.size && ids.every((id) => before.apps.has(id));
  if (!same || named.length !== wanted.size) return listedOf(library);
  for (const app of named) before.apps.set(app.appId, JSON.stringify(app));
  return { loaded: library.loaded, apps: before.apps, rest: restOf(library) };
}

const sameMembers = (a: Listed, b: Listed) =>
  a.loaded === b.loaded && a.rest === b.rest && a.apps.size === b.apps.size;

const changedApps = (before: Listed, now: Listed): number[] =>
  [...now.apps].filter(([id, text]) => before.apps.get(id) !== text).map(([id]) => id);

// What a notice for the whole library tells: nothing, some apps, or all of it.
function moved(before: Listed, now: Listed): Change | undefined {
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

  function tell(change: Change) {
    for (const listener of [...listeners]) listener(change);
  }

  function heard(change: Change) {
    const before = listed ?? listedOf(library);
    if (change.apps) {
      listed = withNamed(before, library, change.apps);
      tell(change);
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
