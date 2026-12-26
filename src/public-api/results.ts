// What a shelf shows now, as a plugin reads it: one page of the result held for it.
import type { PublicShelfResult, PublicShelfResultPage } from "@deck-shelves/api";
import type { Stored } from "../settings/values";
import type { Held } from "../shelves/live";
import { shelfOf } from "../shelves/named-source";
import type { Reads } from "./api";
import type { DocumentSource } from "./reads";

// A page holds from 1 to this many games, and this many when the read gives no size.
const PAGE_MAX = 100;

// A number out of the range reads as the nearest one in it, anything else as left out.
function within(asked: unknown, low: number, high: number, unset: number): number {
  if (typeof asked !== "number" || Number.isNaN(asked)) return unset;
  return Math.min(Math.max(Math.trunc(asked), low), high);
}

/** One page of a held result, as a copy: changing it changes nothing that is held. */
export function shelfResult(
  shelfId: string,
  held: Held,
  page?: PublicShelfResultPage | null,
): PublicShelfResult {
  const { result, limit } = held;
  const offset = within(page?.offset, 0, Number.MAX_SAFE_INTEGER, 0);
  const size = within(page?.size, 1, PAGE_MAX, PAGE_MAX);
  const count = result.ids.length;
  return {
    shelfId,
    revision: result.revision,
    state: result.state,
    stale: held.stale,
    view: "shown",
    ids: result.ids.slice(offset, offset + size),
    offset,
    count,
    ...(result.total === undefined ? {} : { total: result.total }),
    limit,
    complete: result.total === undefined ? count < limit : result.total <= count,
  };
}

export interface ShelfResultsOptions {
  readonly document: DocumentSource;
  /** What is held of a shelf on show. */
  readonly held: (shelfId: string) => Held | undefined;
}

// A plugin reads any shelf or smart shelf of the document, whatever its switches.
const readable = (doc: Stored, shelfId: string) => shelfOf(doc, shelfId) !== undefined;

export function shelfResults(o: ShelfResultsOptions): Pick<Reads, "getShelfResult"> {
  return {
    getShelfResult(shelfId, page) {
      const held = readable(o.document.current() as Stored, shelfId) && o.held(shelfId);
      return held ? shelfResult(shelfId, held, page) : null;
    },
  };
}
