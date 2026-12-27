// What a shelf shows now, as a plugin reads and follows it: one page of the result held for it.
import type { PublicShelfResult, PublicShelfResultPage } from "@deck-shelves/api";
import type { Stored } from "../settings/values";
import type { Held } from "../shelves/live";
import { shelfOf } from "../shelves/canonical";
import { type DocumentSource, tell } from "./reads";

// A page holds from 1 to this many games, and this many when the read gives no size.
const PAGE_MAX = 100;

// A number out of the range reads as the nearest one in it, anything else as left out.
function within(asked: unknown, low: number, high: number, unset: number): number {
  if (typeof asked !== "number" || Number.isNaN(asked)) return unset;
  return Math.min(Math.max(Math.trunc(asked), low), high);
}

// Whether the view holds every game the shelf matches: by the total, else by the limit it was cut
// at; without either, unless a source may have more to give.
function isComplete({ result, limit }: Held): boolean {
  const count = result.ids.length;
  if (result.total !== undefined) return result.total <= count;
  return limit === undefined ? !result.partial : count < limit;
}

// One page of a held result, as a copy: changing it changes nothing that is held.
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
    ...(limit === undefined ? {} : { limit }),
    complete: isComplete(held),
  };
}

type Listener = (result: PublicShelfResult) => void;

const keyOf = (result: PublicShelfResult | null) => result && `${result.revision} ${result.stale}`;

// Hands on each result whose revision or stale flag differs from the last one handed on; after a
// read with none, the next result goes whatever it holds.
function moves(read: () => PublicShelfResult | null, listener: Listener) {
  let last: string | null = null;
  return () => {
    const result = read();
    const same = keyOf(result) === last;
    last = keyOf(result);
    if (result && !same) tell(listener, result);
  };
}

// Keeps what `start` begins going while wanted, and ends it once not.
function whileWanted(start: () => () => void) {
  let stop: (() => void) | undefined;
  return (wanted: boolean) => {
    if (wanted === (stop !== undefined)) return;
    const end = stop;
    stop = end ? undefined : start();
    end?.();
  };
}

export interface ShelfResultsOptions {
  readonly document: DocumentSource;
  // What is held of a shelf on show.
  readonly held: (shelfId: string) => Held | undefined;
  // Keeps a shelf resolved, and hears whenever what is held of it may have moved.
  readonly follow: (shelfId: string, listener: () => void) => () => void;
}

export interface ShelfResults {
  // One page of what a shelf of the document shows now; none when nothing is held of it.
  read(shelfId: string, page?: PublicShelfResultPage | null): PublicShelfResult | null;
  // Keeps the shelf resolved while one has the id and `allowed` holds. The listener gets the
  // first page at once when one is held, then each one whose revision or stale flag moved.
  follow(shelfId: string, listener: Listener, allowed?: () => boolean): () => void;
}

// A plugin reads and follows any shelf or smart shelf of the document, whatever its switches.
const readable = (doc: Stored, shelfId: string) => shelfOf(doc, shelfId) !== undefined;

export function shelfResults(o: ShelfResultsOptions): ShelfResults {
  const named = (shelfId: string) => readable(o.document.current() as Stored, shelfId);
  const read: ShelfResults["read"] = (shelfId, page) => {
    const held = named(shelfId) && o.held(shelfId);
    return held ? shelfResult(shelfId, held, page) : null;
  };
  return {
    read,
    follow(shelfId, listener, allowed = () => true) {
      let ended = false;
      const wanted = () => !ended && allowed() && named(shelfId);
      const check = moves(() => (wanted() ? read(shelfId) : null), listener);
      const following = whileWanted(() => o.follow(shelfId, check));
      // The switches and the shelves that hold an id change only with the document.
      const sync = () => {
        following(wanted());
        check();
      };
      const unsubscribe = o.document.subscribe(sync);
      sync();
      return () => {
        ended = true;
        unsubscribe();
        following(false);
      };
    },
  };
}
