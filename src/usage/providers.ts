// The core's two statistics providers, registered through the public calls a plugin makes: the
// library's counts and the shelves', with one entry of the shelf history a day.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import { localClock, localDay } from "../local-time";
import { type EnvironmentPort, hiddenLeftOut, type LibraryPort, type StoragePort } from "../ports";
import type { DocumentSource } from "../public-api/reads";
import {
  HISTORY_KEY,
  historyDayOf,
  LIBRARY_STATISTICS,
  libraryStatistics,
  SHELF_STATISTICS,
  type ShelfHistoryDay,
  shelfStatistics,
  withToday,
} from "./statistics";

export interface StatisticsSources {
  readonly library: LibraryPort;
  readonly environment: EnvironmentPort;
  readonly storage?: StoragePort;
  readonly document: DocumentSource;
  /** The days the history kept of the shelves, oldest first; the Storage's list without it. */
  readonly shelfDays?: () => Promise<readonly ShelfHistoryDay[]>;
}

async function history(storage: StoragePort | undefined): Promise<ShelfHistoryDay[]> {
  const stored = await storage?.read(HISTORY_KEY).catch(() => undefined);
  return Array.isArray(stored) ? (stored as ShelfHistoryDay[]) : [];
}

// Hidden apps the place does not tell would count as none.
function counted(library: LibraryPort, now: number) {
  const entries = libraryStatistics(library.apps(), now);
  return hiddenLeftOut(library) ? entries.filter((e) => e.id !== "hidden_games") : entries;
}

export function registerStatistics(api: DeckShelvesPublicAPI, s: StatisticsSources): void {
  api.registerStatisticsProvider({
    id: LIBRARY_STATISTICS,
    displayName: "Library statistics",
    category: "library",
    resolve: () => counted(s.library, s.environment.clock.now()),
  });
  api.registerStatisticsProvider({
    id: SHELF_STATISTICS,
    displayName: "Shelf statistics",
    category: "shelves",
    async resolve() {
      const doc = (s.document.current() ?? {}) as Record<string, unknown>;
      const today = historyDayOf(
        doc,
        localDay(localClock(s.environment.clock), s.environment.clock.now()),
      );
      if (s.shelfDays) return shelfStatistics(doc, withToday(await s.shelfDays(), today));
      const days = withToday(await history(s.storage), today);
      await s.storage?.write(HISTORY_KEY, days).catch(() => {});
      return shelfStatistics(doc, days);
    },
  });
}
