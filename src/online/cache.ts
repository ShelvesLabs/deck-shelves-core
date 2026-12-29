// The cache of public game data that is slow to ask for and can be asked for again: one for the
// activation, under a place of its own in the Storage port, in memory without one.
import { keyValueStore, memoryStore, type Store } from "@shelveslabs/data";
import { type DataCache, openCache } from "@shelveslabs/data/cache";
import type { EnvironmentPort, StoragePort } from "../ports";

const PLACE = "cache";

const storageStore = (storage: StoragePort): Store =>
  keyValueStore(
    {
      kind: "persistent",
      read: (key) => storage.read(key),
      write: (key, value) => storage.write(key, value),
      remove: (key) => storage.remove(key),
    },
    PLACE,
  );

export function openDataCache(
  storage: StoragePort | undefined,
  environment: EnvironmentPort,
): DataCache {
  return openCache({
    store: storage ? storageStore(storage) : memoryStore(),
    clock: { now: () => environment.clock.now() },
    schedule: (task, delay) => environment.timers.set(delay, task),
  });
}
