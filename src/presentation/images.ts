// The user's own images for the decoration cards: the pictures folder, and an image file read
// through the backend as a data address, since the client draws no path of the user's disk. The
// last 24 read are kept.
import type { BackendPort } from "../ports";

const KEPT = 24;
const ADDRESS = /^(https?:\/\/|data:)/i;

export interface LocalImages {
  /** Where browsing for an image starts. */
  folder(): Promise<string>;
  /** What to draw for a stored image: an address as it is, a path once the backend read it;
   *  undefined meanwhile and for one it cannot read. */
  address(value: string | undefined): string | undefined;
  /** Hears an image arrive. */
  subscribe(listener: () => void): () => void;
  /** The kept images' size, in characters. */
  size(): number;
  /** Forgets the kept images; they are read again when drawn. */
  clear(): void;
}

export function localImages(backend: BackendPort | undefined): LocalImages {
  const kept = new Map<string, string>();
  const reading = new Set<string>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  function read(path: string) {
    if (!backend || reading.has(path)) return;
    reading.add(path);
    void backend
      .call("read_image", { path })
      .then(
        (answer) => {
          const url = (answer as { ok?: boolean; dataUrl?: unknown } | undefined)?.dataUrl;
          if (typeof url !== "string") return;
          if (kept.size >= KEPT) kept.delete(kept.keys().next().value as string);
          kept.set(path, url);
          tell();
        },
        () => {},
      )
      .finally(() => reading.delete(path));
  }

  return {
    async folder() {
      if (!backend) return "~/Pictures";
      const found = await backend.call("pictures_folder").catch(() => undefined);
      return typeof found === "string" && found ? found : "~/Pictures";
    },
    address(value) {
      const raw = String(value ?? "").trim();
      if (!raw) return undefined;
      if (ADDRESS.test(raw) || !raw.startsWith("/")) return raw;
      const found = kept.get(raw);
      if (found === undefined) read(raw);
      return found;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    size: () => [...kept.values()].reduce((total, url) => total + url.length, 0),
    clear() {
      kept.clear();
      tell();
    },
  };
}
