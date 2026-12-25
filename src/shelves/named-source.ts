// Which shelf of the document an id means, and which shelves name a registered source.
import { MAX_COMPOSITE_DEPTH } from "@santojon/resolver";
import type { Stored } from "../settings/values";
import { recipeModes } from "./reads";

/** A registered source as the stored ones name it: `source`, plain or context-aware, by its id,
 *  and `smartSource` as a mode. */
export type SourceKind = "source" | "smartSource";

export interface Found {
  readonly shelf: Stored;
  readonly smart: boolean;
}

/** The document's shelf of that id, else its smart shelf of that id. */
export function shelfOf(doc: Stored, id: string): Found | undefined {
  const shelf = (doc.shelves ?? []).find((s) => s?.id === id);
  if (shelf) return { shelf, smart: false };
  const smart = (doc.smartShelves ?? []).find((s) => s?.id === id);
  return smart && { shelf: smart, smart: true };
}

// The stored kinds the resolver asks a registered source for, by `sourceId`.
const BY_ID = new Set(["external", "builtin"]);

const NAMES: Readonly<Record<SourceKind, (stored: Stored, id: string) => boolean>> = {
  source: (stored, id) => BY_ID.has(String(stored.type)) && stored.sourceId === id,
  smartSource: (stored, id) => stored.type === "smart" && recipeModes(stored).includes(id),
};

/** Whether a stored source names the registered one, itself or at any depth of a composite the
 *  resolver follows. */
export function namesSource(stored: unknown, kind: SourceKind, id: string, depth = 0): boolean {
  if (!stored || typeof stored !== "object" || depth > MAX_COMPOSITE_DEPTH) return false;
  const source = stored as Stored;
  if (source.type !== "composite") return NAMES[kind](source, id);
  return (source.sources ?? []).some((child) => namesSource(child, kind, id, depth + 1));
}

/** Whether a shelf names the registered source in its stored source, or a smart shelf among its
 *  modes. */
export function shelfNames(found: Found, kind: SourceKind, id: string): boolean {
  if (!found.smart) return namesSource(found.shelf.source, kind, id);
  return kind === "smartSource" && recipeModes(found.shelf).includes(id);
}
