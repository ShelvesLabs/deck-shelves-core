// What a copy of a shelf sends to a Steam collection and what an update changes in one: plain
// arithmetic over the games the shelf finds, the library and the collection as Steam has it.
import {
  addedGames,
  cappedGames,
  effectiveOrder,
  PREVIEW_COUNT,
  shownCount,
} from "../editor/preview";
import type { LibraryApp } from "../ports";
import type { CopyScope } from "./links";

/** The most games one collection takes from a shelf. */
export const COPY_LIMIT = PREVIEW_COUNT;

/** The draft's result, as a copy reads it. */
export interface Found {
  /** The games read, in the resolver's order. */
  readonly ids: readonly number[];
  /** The games matched, when the source can tell. */
  readonly total?: number;
  /** Games may be missing: the store gave none, or what an outdated record held. */
  readonly mayMiss: boolean;
}

/** How the shelf's row picks its games. */
export interface RowPick {
  readonly limit: number;
  readonly manual: boolean;
  readonly manualOrder: readonly number[];
}

export interface CopyPlan {
  /** The games to send: each a whole id above zero the library lists, once. */
  readonly send: readonly number[];
  /** Games found that the library does not list. */
  readonly outside: number;
  /** Games matched past those a collection takes; at least these with `more`. */
  readonly pastLimit: number;
  /** As many games were read as a copy reads, and the source cannot tell how many more match. */
  readonly more: boolean;
  /** Under "only the games shown", the games found and not shown. */
  readonly notShown: number;
  /** The non-Steam games among those to send. */
  readonly nonSteam: number;
}

/** The games placed by hand that the source does not hold, among those read. */
export function placedGames(found: Found, row: RowPick): number[] {
  if (!row.manual) return [];
  const read = new Set(found.ids);
  return row.manualOrder.filter((id) => id >= 0 && !read.has(id));
}

/** Every game the shelf finds: those read, then the placed games the source does not hold. */
export const allGames = (found: Found, row: RowPick): number[] => [
  ...found.ids,
  ...placedGames(found, row),
];

/** The games of the shelf's row, as the editor's preview draws them. */
export function shownGames(found: Found, row: RowPick): number[] {
  const resolved = found.ids.slice(0, shownCount(row.limit, row.manual, row.manualOrder));
  const order = effectiveOrder(resolved, row.manual, row.manualOrder);
  return cappedGames(order, row.limit, addedGames(row.manualOrder, resolved));
}

const unread = (found: Found) => Math.max(0, (found.total ?? 0) - found.ids.length);

const sendable = (id: number, apps: ReadonlyMap<number, LibraryApp>) =>
  Number.isInteger(id) && id > 0 && apps.has(id);

/** The non-Steam games among them; Steam keeps those in a collection on this device only. */
export const nonSteamCount = (ids: readonly number[], apps: ReadonlyMap<number, LibraryApp>) =>
  ids.filter((id) => apps.get(id)?.kind === "shortcut").length;

/** What a copy of the shelf sends, and what it leaves out and why. */
export function copyPlan(
  found: Found,
  row: RowPick,
  scope: CopyScope,
  apps: ReadonlyMap<number, LibraryApp>,
): CopyPlan {
  const all = allGames(found, row);
  const shown = scope === "shown";
  const picked = [...new Set(shown ? shownGames(found, row) : all)];
  const listed = picked.filter((id) => sendable(id, apps));
  const send = listed.slice(0, COPY_LIMIT);
  const cut = listed.length - send.length;
  return {
    send,
    outside: picked.length - listed.length,
    pastLimit: shown ? cut : cut + unread(found),
    more: !shown && found.total === undefined && found.ids.length >= PREVIEW_COUNT,
    notShown: shown ? all.length + unread(found) - picked.length : 0,
    nonSteam: nonSteamCount(send, apps),
  };
}

export interface UpdatePlan {
  /** The games to put in: found by the shelf and not in the collection. */
  readonly add: readonly number[];
  /** Of them, the games put in before and taken out in Steam. */
  readonly back: readonly number[];
  /** The games put in from here that the shelf no longer finds. */
  readonly stale: readonly number[];
  /** The games added in Steam that the shelf does not find. */
  readonly foreign: readonly number[];
  /** Whether games may come out: never while the shelf's games may be missing. */
  readonly certain: boolean;
}

/** What an update changes: `send` against the collection's games and those put in from here. */
export function updatePlan(
  send: readonly number[],
  held: readonly number[],
  written: readonly number[],
  certain: boolean,
): UpdatePlan {
  const inSteam = new Set(held);
  const inShelf = new Set(send);
  const ours = new Set(written);
  const add = send.filter((id) => !inSteam.has(id));
  const rest = held.filter((id) => !inShelf.has(id));
  return {
    add,
    back: add.filter((id) => ours.has(id)),
    stale: certain ? rest.filter((id) => ours.has(id)) : [],
    foreign: rest.filter((id) => !ours.has(id)),
    certain,
  };
}

/** The collection as the library has it, for an update. */
export interface Held {
  /** The collection's games in Steam. */
  readonly appIds: readonly number[];
  /** The games put in from here. */
  readonly written: readonly number[];
  /** The library listed its apps; before that no game is known to be gone. */
  readonly loaded: boolean;
}

/** What an update of the copy changes now. Nothing comes out while games may be missing, the
 *  library is not loaded or the shelf finds none. */
export function updateFor(copy: CopyPlan, mayMiss: boolean, held: Held): UpdatePlan {
  const certain = !mayMiss && held.loaded && copy.send.length > 0;
  return updatePlan(copy.send, held.appIds, held.written, certain);
}

/** The games an update takes out; those added in Steam only when asked. */
export const takenOut = (plan: UpdatePlan, withForeign: boolean): readonly number[] =>
  plan.certain && withForeign ? [...plan.stale, ...plan.foreign] : plan.stale;

export type CopyState = "current" | "behind" | "changed";

/** How the collection stands against the shelf. */
export function copyState(plan: UpdatePlan): CopyState {
  if (plan.foreign.length > 0 || plan.back.length > 0) return "changed";
  return plan.add.length + plan.stale.length > 0 ? "behind" : "current";
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a collection already has the name, letter case aside. */
export const nameTaken = (name: string, names: readonly string[]) =>
  names.some((other) => sameName(other, name));

/** The title, or the first free name made of it and a number from 2 up. */
export function freeName(title: string, names: readonly string[]): string {
  if (!nameTaken(title, names)) return title;
  let n = 2;
  while (nameTaken(`${title} ${n}`, names)) n += 1;
  return `${title} ${n}`;
}
