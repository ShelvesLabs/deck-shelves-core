// Which stored sources name a registered one. A canonical shelf names it through its source: a
// smart shelf's is its recipes, so it names a recipe alone.
import { MAX_COMPOSITE_DEPTH } from "@santojon/resolver";
import type { Stored } from "../settings/values";
import { recipeModes } from "./reads";

/** A registered source as the stored ones name it: `source`, plain or context-aware, by its id,
 *  and `smartSource` as a mode. */
export type SourceKind = "source" | "smartSource";

// The stored kinds the resolver asks a registered source for, by `sourceId`.
const BY_ID = new Set(["external", "builtin"]);

const NAMES: Readonly<Record<SourceKind, (stored: Stored, id: string) => boolean>> = {
  source: (stored, id) => BY_ID.has(String(stored.type)) && stored.sourceId === id,
  smartSource: (stored, id) => stored.type === "smart" && recipeModes(stored).includes(id),
};

// Whether a stored source names the registered one, itself or at any depth of a composite the
// resolver follows.
export function namesSource(stored: unknown, kind: SourceKind, id: string, depth = 0): boolean {
  if (!stored || typeof stored !== "object" || depth > MAX_COMPOSITE_DEPTH) return false;
  const source = stored as Stored;
  if (source.type !== "composite") return NAMES[kind](source, id);
  return (source.sources ?? []).some((child) => namesSource(child, kind, id, depth + 1));
}
