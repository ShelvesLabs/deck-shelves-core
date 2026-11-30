// The rows the user collapsed by their title or the game menu, kept per shelf on the device.
import type { StoragePort } from "../../ports";

const KEY = "collapsed-shelves-v1";

export interface CollapsedRows {
  has(shelfId: string): boolean;
  set(shelfId: string, collapsed: boolean): void;
  subscribe(listener: () => void): () => void;
}

const kept = new WeakMap<StoragePort, CollapsedRows>();
let unkept: CollapsedRows | undefined;

function made(storage: StoragePort | undefined): CollapsedRows {
  let ids = new Set<string>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  void storage?.read(KEY).then(
    (value) => {
      if (!value || typeof value !== "object") return;
      const read = Object.entries(value as Record<string, unknown>).filter(([, on]) => on === true);
      ids = new Set([...ids, ...read.map(([id]) => id)]);
      tell();
    },
    () => {},
  );
  return {
    has: (id) => ids.has(id),
    set(id, collapsed) {
      if (ids.has(id) === collapsed) return;
      ids = new Set(ids);
      if (collapsed) ids.add(id);
      else ids.delete(id);
      tell();
      void storage
        ?.write(KEY, Object.fromEntries([...ids].map((shelf) => [shelf, true])))
        .catch(() => {});
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The one record of collapsed rows for a place's storage. */
export function collapsedRows(storage: StoragePort | undefined): CollapsedRows {
  if (!storage) {
    unkept ??= made(undefined);
    return unkept;
  }
  let rows = kept.get(storage);
  if (!rows) {
    rows = made(storage);
    kept.set(storage, rows);
  }
  return rows;
}
