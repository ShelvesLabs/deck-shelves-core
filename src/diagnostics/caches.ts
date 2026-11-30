// The cache groups the Advanced tab lists, in 3.4.2's order. The core gives the groups whose
// records are its own; an edition gives the rest, and a group nobody gives is empty.

/** What a group's owner gives: its size in characters, and the call that empties it. */
export interface CacheGroup {
  size(): number | Promise<number>;
  clear(): void | Promise<void>;
}

export const CACHE_GROUPS = [
  "images",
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
] as const;

export type CacheGroupId = (typeof CACHE_GROUPS)[number];

export const cacheLabel = (id: string) => `cache_group_${id}`;

/** A size as the section writes it: a dash when empty, then B, KB or MB to one decimal. */
export function sizeText(n: number): string {
  if (n <= 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
