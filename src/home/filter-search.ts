// The saved filters and saved smart filters as the Home's search finds them, by name; picking one
// tells the screens, which open its preview over the Home.
import type { SearchHit, SearchProviderDescriptor } from "@deck-shelves/api";
import type { SavedFilterList } from "../shelves/saved-filters";
import { nameScore } from "./search";

export const FILTER_SEARCH = "deck-shelves.saved-filters";

const LISTS: readonly SavedFilterList[] = ["savedFilters", "savedSmartFilters"];

/** A saved filter a hit picked. */
export interface FilterPick {
  readonly list: SavedFilterList;
  readonly filter: Record<string, unknown>;
}

export interface FilterSearch {
  readonly provider: SearchProviderDescriptor;
  /** The subtitle of a hit, in the screens' language. */
  subtitles(text: (list: SavedFilterList) => string): void;
  subscribe(listener: (pick: FilterPick) => void): () => void;
}

type Doc = Record<string, unknown>;

const entriesOf = (doc: Doc | undefined, list: SavedFilterList): Doc[] =>
  Array.isArray(doc?.[list]) ? (doc[list] as Doc[]) : [];

export function filterSearch(document: () => Doc | undefined): FilterSearch {
  const listeners = new Set<(pick: FilterPick) => void>();
  let subtitle = (list: SavedFilterList): string =>
    list === "savedFilters" ? "Saved filter" : "Saved smart filter";
  const tell = (pick: FilterPick) => {
    for (const listener of [...listeners]) listener(pick);
  };
  const hitOf = (list: SavedFilterList, filter: Doc, score: number): SearchHit => ({
    id: `filters:${list}:${String(filter.id)}`,
    title: String(filter.name),
    subtitle: subtitle(list),
    score,
    onActivate: () => tell({ list, filter }),
  });
  const found = (query: string) => {
    const doc = document();
    return LISTS.flatMap((list) =>
      entriesOf(doc, list).map((filter) => ({
        list,
        filter,
        score: nameScore(String(filter.name ?? ""), query),
      })),
    ).filter((entry) => entry.score >= 0);
  };
  return {
    provider: {
      id: FILTER_SEARCH,
      displayName: "Saved filters",
      priority: 80,
      search(query, limit) {
        if (query.trim().length < 2) return [];
        return found(query.trim())
          .sort((a, b) => b.score - a.score)
          .slice(0, Math.max(1, limit))
          .map(({ list, filter, score }) => hitOf(list, filter, score));
      },
    },
    subtitles(text) {
      subtitle = text;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
