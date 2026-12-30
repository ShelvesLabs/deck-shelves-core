// The links between shelves and the Steam collections made from them, on this device under each
// account's key. A link says the collection was made here, so it never goes into the settings
// document, where a file from elsewhere could claim any collection.
import type { SteamCollectionFilter, StoragePort } from "../ports";

export const LINKS_KEY = "steam-collections-v1";

/** The games a static copy takes: all the shelf finds, or those its row shows. */
export type CopyScope = "all" | "shown";

/** A shelf's link to the collection made from it. */
export interface CollectionLink {
  /** The collection's id, as the place answered it. */
  readonly id: string;
  readonly kind: "static" | "dynamic";
  readonly scope: CopyScope;
  /** The games put in from here that the collection held at the last write. */
  readonly written: readonly number[];
  /** When it was last written from here. */
  readonly at: number;
  /** The filter a dynamic collection was made with. */
  readonly filter?: SteamCollectionFilter;
}

/** One account's links, by shelf id. */
export type Links = Readonly<Record<string, CollectionLink>>;

/** A shelf's own link; an imported shelf may have any text for its id. */
export const linkOf = (links: Links | undefined, shelf: string): CollectionLink | undefined =>
  links && Object.hasOwn(links, shelf) ? links[shelf] : undefined;

type Doc = Record<string, unknown>;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((n): n is number => Number.isInteger(n)) : [];

const isChoice = (value: unknown) =>
  isRecord(value) && (Array.isArray(value.all) || Array.isArray(value.any));

// The filter as it was kept, whole or not at all: a part of it would ask for other games.
function filterOf(value: unknown): SteamCollectionFilter | undefined {
  if (!isRecord(value) || !Object.values(value).every(isChoice)) return undefined;
  return value as SteamCollectionFilter;
}

function dynamicPart(value: Doc) {
  if (value.kind !== "dynamic") return { kind: "static" as const };
  const filter = filterOf(value.filter);
  return { kind: "dynamic" as const, ...(filter && { filter }) };
}

function readLink(value: unknown): CollectionLink | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") return undefined;
  return {
    id: value.id,
    scope: value.scope === "shown" ? "shown" : "all",
    written: numbers(value.written),
    at: Number(value.at) || 0,
    ...dynamicPart(value),
  };
}

/** One account's links out of what the Storage port kept; none where it kept none. */
export function linksOf(stored: unknown, account: string): Links {
  const all = isRecord(stored) ? stored : {};
  const mine = isRecord(all[account]) ? (all[account] as Doc) : {};
  const read = Object.entries(mine).flatMap(([shelf, value]) => {
    const link = shelf === "__proto__" ? undefined : readLink(value);
    return link ? [[shelf, link] as const] : [];
  });
  return Object.fromEntries(read);
}

/** Reads and writes one account's links, keeping the other accounts' as they were. */
export function linkBook(storage: StoragePort) {
  return {
    async read(account: string): Promise<Links> {
      return linksOf(await storage.read(LINKS_KEY).catch(() => undefined), account);
    },
    /** Whether the links were kept. */
    async write(account: string, links: Links): Promise<boolean> {
      const stored = await storage.read(LINKS_KEY).catch(() => undefined);
      const all = isRecord(stored) ? stored : {};
      return storage.write(LINKS_KEY, { ...all, [account]: links }).then(
        () => true,
        () => false,
      );
    },
  };
}

export type LinkBook = ReturnType<typeof linkBook>;
