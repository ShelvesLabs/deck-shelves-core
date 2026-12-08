// The apps' art as the Library port gives it: asked once per app, asked again after each change the
// port tells, and the last answer kept for a read that cannot wait. The port is heard from the
// first ask until the end.
import type { AppArt, LibraryPort } from "../ports";

export const NO_ART: AppArt = { portrait: [], header: [], hero: [], logo: [], icon: [] };

export interface ArtBook {
  /** The app's art, asked of the port the first time and again after a change; none without the
   *  art member. */
  ask(appId: number): Promise<AppArt> | undefined;
  /** What the port last answered for the app, without asking. */
  known(appId: number): AppArt | undefined;
  /** Hears each change the port tells, once the asked art is dropped. */
  subscribe(listener: () => void): () => void;
  end(): void;
}

export function artBook(library: LibraryPort | undefined): ArtBook {
  const asked = new Map<number, Promise<AppArt>>();
  const answered = new Map<number, AppArt>();
  const heard = new Set<() => void>();
  let stop: (() => void) | undefined;
  let ended = false;

  const follow = (port: LibraryPort) => {
    stop ??= port.subscribe(() => {
      asked.clear();
      for (const listener of [...heard]) listener();
    });
  };
  // An answer a newer ask has replaced is not kept.
  const fetch = (port: LibraryPort, appId: number) => {
    const made: Promise<AppArt> = (port.art?.(appId) ?? Promise.resolve(NO_ART))
      .catch(() => NO_ART)
      .then((art) => {
        if (!ended && (asked.get(appId) ?? made) === made) answered.set(appId, art);
        return art;
      });
    return made;
  };

  return {
    ask(appId) {
      if (!library?.art || ended) return undefined;
      follow(library);
      const art = asked.get(appId) ?? fetch(library, appId);
      asked.set(appId, art);
      return art;
    },
    known: (appId) => answered.get(appId),
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    end() {
      ended = true;
      stop?.();
      stop = undefined;
      asked.clear();
      answered.clear();
      heard.clear();
    },
  };
}
