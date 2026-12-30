// A mount's own reads, over the ones every view shares: it refreshes the sources it registered,
// and neither refreshes, reads, follows nor explains a result while the user has its integration
// off.
import type { Registry } from "../registry/registry";
import type { SourceKind } from "../shelves/named-source";
import type { Reads } from "./api";
import type { ShelfResults } from "./results";

export interface MountReadsOptions {
  // The owner the mount registers under.
  readonly owner: string;
  readonly registry: Registry;
  readonly reads: Reads;
  // Whether the user left the mount's integration on.
  readonly on: () => boolean;
  // Resolves again the shelves on show that name a registered source.
  readonly refreshSource: (kind: SourceKind, id: string) => void;
  // Follows a shelf's result while its last argument holds.
  readonly followResult: ShelfResults["follow"];
}

const KINDS: readonly SourceKind[] = ["source", "smartSource"];

export function mountReads(o: MountReadsOptions): Reads {
  // A source is the mount's while the registration it made under the id stands.
  const owns = (kind: SourceKind, id: string) => o.registry.find(kind, id)?.owner === o.owner;
  return {
    ...o.reads,
    refreshShelfSource(sourceId) {
      if (!o.on()) return;
      for (const kind of KINDS.filter((k) => owns(k, sourceId))) o.refreshSource(kind, sourceId);
    },
    getShelfResult: (shelfId, page) => (o.on() ? o.reads.getShelfResult(shelfId, page) : null),
    subscribeShelfResult: (shelfId, listener) => o.followResult(shelfId, listener, o.on),
    explainShelfGame: (shelfId, appid, signal) =>
      o.on() ? o.reads.explainShelfGame(shelfId, appid, signal) : Promise.resolve(null),
  };
}
