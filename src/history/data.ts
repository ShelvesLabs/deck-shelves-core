// Where the history lives: files in the data folder through the backend when the data library
// keeps them there, else the Storage port, else memory until the teardown.
import {
  type Data,
  fileStore,
  keyValueStore,
  memoryStore,
  openData,
  type Store,
} from "@shelveslabs/data";
import { localClock } from "../local-time";
import type { BackendPort, EnvironmentPort, StoragePort } from "../ports";
import { HISTORY_DATASETS } from "./datasets";

export const PRODUCT = "deck-shelves";

/** `files` through the backend, `storage` in the Storage port, `memory` until the teardown. */
export type HistoryPlace = "files" | "storage" | "memory";

export interface HistoryData {
  readonly data: Data;
  readonly place: HistoryPlace;
}

export interface HistoryDataOptions {
  readonly backend?: BackendPort;
  /** Whether the data library keeps files in the data folder. */
  readonly filesOn: boolean;
  readonly storage?: StoragePort;
  readonly clock: EnvironmentPort["clock"];
}

// The backend runs each operation in its own data folder: the folder named here only marks the
// store as the backend's.
const backendStore = (backend: BackendPort): Store =>
  fileStore(async (method, args) => backend.call("data_call", { method, args }), "history");

const storageStore = (storage: StoragePort): Store =>
  keyValueStore(
    {
      kind: "persistent",
      read: (key) => storage.read(key),
      write: (key, value) => storage.write(key, value),
      remove: (key) => storage.remove(key),
    },
    "history-v1",
  );

function placeOf(o: HistoryDataOptions): [Store, HistoryPlace] {
  if (o.backend && o.filesOn) return [backendStore(o.backend), "files"];
  if (o.storage) return [storageStore(o.storage), "storage"];
  return [memoryStore(), "memory"];
}

export async function openHistoryData(o: HistoryDataOptions): Promise<HistoryData> {
  const [store, place] = placeOf(o);
  const { data } = await openData({ store, product: PRODUCT, clock: localClock(o.clock) });
  for (const dataset of HISTORY_DATASETS) data.registerDataset(dataset);
  return { data, place };
}
