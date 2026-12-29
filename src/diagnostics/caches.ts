// The cache groups the Advanced tab lists, in this order: the card artwork, the store's art, then
// the records. The core gives the groups whose records are its own; an edition gives the rest, and a
// group nobody gives is empty. The earlier versions' records come last, only from an edition that
// lists them.

/** What a group's owner gives: its size in characters, in bytes for the store's art, and the call
 *  that empties it. */
export interface CacheGroup {
  size(): number | Promise<number>;
  clear(): void | Promise<void>;
}

export const CACHE_GROUPS = [
  "images",
  "store_art",
  "store",
  "wishlist",
  "metadata",
  "update",
  "smart_shelves",
  "catalog",
  "screenshots",
  "tabs",
  "theme_discovery",
  "adaptive_timeout",
  "languages",
] as const;

export type CacheGroupId = (typeof CACHE_GROUPS)[number];

/** The groups an edition may give: the thirteen, and after them the records its earlier versions
 *  kept that this version neither reads nor migrates, each named exactly. */
export type EditionCacheId = CacheGroupId | "earlier";

export const cacheLabel = (id: string) => `cache_group_${id}`;

/** A size as the section writes it: a dash when empty, then B, KB or MB to one decimal. */
export function sizeText(n: number): string {
  if (n <= 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
