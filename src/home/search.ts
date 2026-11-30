// The core's search provider: the games of the client's recents row, or of the shelf it shows in
// its place, then those each Home row publishes while it draws them, found by name. A hit lands on
// the game's card in its row.
import type { SearchHit, SearchProviderDescriptor } from "@deck-shelves/api";
import type { OverlayFocus } from "../ports";

export const SHELF_SEARCH = "deck-shelves.shelves";
const RECENTS_TITLE = "Recents";

export interface PublishedGame {
  readonly appId: number;
  readonly name: string;
}

export interface ShelfSearchOptions {
  readonly document: () => Record<string, unknown> | undefined;
  /** The apps the client's own recents row shows now. */
  readonly recentsRow?: () => readonly number[];
  /** The shelf the recents row shows in place of the client's, and its games. */
  readonly recentsShelf?: () => { readonly title: string; readonly games: readonly number[] };
  readonly name: (appId: number) => string | undefined;
}

export interface ShelfSearch {
  /** The games a row draws, under its title; the row keeps the place it first took. */
  publish(rowId: string, title: string, games: readonly PublishedGame[]): void;
  unpublish(rowId: string): void;
  readonly provider: SearchProviderDescriptor;
  /** Where one of the provider's last hits lands. */
  landingOf(hit: SearchHit): OverlayFocus | undefined;
  /** Hears a hit of the provider run. */
  subscribe(listener: (landing: OverlayFocus) => void): () => void;
}

/** Whether a row's game has a name to find it by. */
export const searchable = (name: string | undefined): name is string =>
  !!name && !/^App \d+$/.test(name);

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function inOrder(name: string, query: string): number {
  let at = 0;
  for (let i = 0; i < name.length && at < query.length; i++) if (name[i] === query[at]) at++;
  return at === query.length ? 100 - (name.length - query.length) : -1;
}

/** How well a name matches the query: the start, a word's start, inside, its letters in order. */
export function nameScore(name: string, query: string): number {
  if (!name) return -1;
  const n = normalize(name);
  const q = normalize(query);
  if (n.startsWith(q)) return 1000 - n.length;
  const at = n.indexOf(q);
  if (at < 0) return inOrder(n, q);
  const wordStart = /\s|[:\-_]/.test(n[at - 1] ?? "");
  return (wordStart ? 700 : 500) - at;
}

export function shelfSearch(o: ShelfSearchOptions): ShelfSearch {
  const rows = new Map<string, { title: string; games: readonly PublishedGame[]; at: number }>();
  let taken = 0;
  const landings = new WeakMap<SearchHit, OverlayFocus>();
  const listeners = new Set<(landing: OverlayFocus) => void>();

  function pool() {
    const out: { game: PublishedGame; title: string; landing: OverlayFocus }[] = [];
    const seen = new Set<number>();
    const shelf = o.recentsShelf?.();
    const recents =
      o.document()?.hideRecents !== true
        ? { title: RECENTS_TITLE, games: o.recentsRow?.() ?? [] }
        : shelf?.games.length
          ? shelf
          : undefined;
    for (const appId of recents?.games ?? []) {
      const name = o.name(appId);
      if (seen.has(appId) || !name) continue;
      seen.add(appId);
      out.push({
        game: { appId, name },
        title: recents?.title ?? RECENTS_TITLE,
        landing: { recents: true, appId },
      });
    }
    const ordered = [...rows.entries()].sort(([, a], [, b]) => a.at - b.at);
    for (const [row, { title, games }] of ordered)
      for (const game of games) {
        if (seen.has(game.appId)) continue;
        seen.add(game.appId);
        out.push({ game, title, landing: { row, appId: game.appId } });
      }
    return out;
  }

  return {
    publish(rowId, title, games) {
      rows.set(rowId, { title, games, at: rows.get(rowId)?.at ?? ++taken });
    },
    unpublish(rowId) {
      rows.delete(rowId);
    },
    provider: {
      id: SHELF_SEARCH,
      displayName: "Shelves",
      priority: 100,
      search(query, limit) {
        const q = query.trim().toLowerCase();
        if (q.length < 2) return [];
        const scored = pool()
          .map((entry) => ({ ...entry, score: nameScore(entry.game.name, q) }))
          .filter((entry) => entry.score >= 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, Math.max(1, limit));
        return scored.map(({ game, title, landing, score }) => {
          const hit: SearchHit = {
            id: `shelves:${game.appId}`,
            appid: game.appId,
            title: game.name,
            subtitle: title ? `in shelf: ${title}` : undefined,
            score,
            onActivate() {
              for (const listener of [...listeners]) listener(landing);
            },
          };
          landings.set(hit, landing);
          return hit;
        });
      },
    },
    landingOf: (hit) => landings.get(hit),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface KeyEdit {
  readonly value: string;
  readonly caret: number;
}

const NAMED_KEY = /^[A-Z][A-Za-z0-9]+$/;

/** A key from the on-screen keyboard applied to a field's text at its selection. */
export function keyEdit(value: string, start: number, end: number, key: string): KeyEdit | null {
  if (!key) return null;
  if (key === "Backspace") {
    if (start !== end) return { value: value.slice(0, start) + value.slice(end), caret: start };
    if (start === 0) return { value, caret: 0 };
    return { value: value.slice(0, start - 1) + value.slice(end), caret: start - 1 };
  }
  if (key === "Delete") {
    if (start !== end) return { value: value.slice(0, start) + value.slice(end), caret: start };
    return { value: value.slice(0, start) + value.slice(start + 1), caret: start };
  }
  if (key === "ArrowLeft") return { value, caret: Math.max(0, start - 1) };
  if (key === "ArrowRight") return { value, caret: Math.min(value.length, end + 1) };
  if (NAMED_KEY.test(key)) return null;
  return { value: value.slice(0, start) + key + value.slice(end), caret: start + key.length };
}
