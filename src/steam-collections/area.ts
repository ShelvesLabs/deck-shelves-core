// What the Steam collection area of a shelf's editor draws, from the link, the library and what
// the place offers.
import type { LibraryList } from "../ports";
import { type CollectionLink, type Links, linkOf } from "./links";

export type AreaState =
  /** Nothing of the feature is drawn. */
  | { readonly kind: "none" }
  /** The account is not known yet. */
  | { readonly kind: "account" }
  /** No collection yet, and one may be created. */
  | { readonly kind: "offer" }
  /** Linked, below the level of the controls: the name, the way there and Unlink. */
  | { readonly kind: "summary"; readonly link: CollectionLink; readonly name?: string }
  /** A client the changes were not checked on: one sentence, and a linked shelf's name. */
  | { readonly kind: "unconfirmed"; readonly link?: CollectionLink; readonly name?: string }
  /** Linked, the library still loading. */
  | { readonly kind: "loading"; readonly link: CollectionLink }
  /** Linked to a collection the library no longer lists. */
  | { readonly kind: "missing"; readonly link: CollectionLink }
  | {
      readonly kind: "static" | "dynamic";
      readonly link: CollectionLink;
      readonly collection: LibraryList;
    };

export interface AreaFacts {
  /** The signed-in account's key. */
  readonly account?: string;
  /** The account's links, once read. */
  readonly links?: Links;
  readonly shelf: string;
  /** The place checked the changes on this client. */
  readonly confirmed: boolean;
  /** The level draws the area's controls. */
  readonly advanced: boolean;
  /** The library listed its collections. */
  readonly loaded: boolean;
  readonly collections: readonly LibraryList[];
}

const NONE: AreaState = { kind: "none" };

/** Whether the state gives the editor a tab. A shelf without a link has none on a client the
 *  changes were not checked on, where it would hold a sentence and nothing to press. */
export const drawsTab = (state: AreaState): boolean =>
  state.kind !== "none" && (state.kind !== "unconfirmed" || state.link !== undefined);

function linked(link: CollectionLink, facts: AreaFacts): AreaState {
  const collection = facts.collections.find((c) => c.id === link.id);
  const name = collection?.name;
  if (!facts.advanced) return { kind: "summary", link, name };
  if (!facts.confirmed) return { kind: "unconfirmed", link, name };
  if (collection) return { kind: link.kind, link, collection };
  return { kind: facts.loaded ? "missing" : "loading", link };
}

/** The area of one shelf. Without a link it draws only at the level of its controls. */
export function areaState(facts: AreaFacts): AreaState {
  const link = linkOf(facts.links, facts.shelf);
  if (link) return linked(link, facts);
  if (!facts.advanced) return NONE;
  if (!facts.confirmed) return { kind: "unconfirmed" };
  if (!facts.account) return { kind: "account" };
  return facts.links ? { kind: "offer" } : NONE;
}
