// The core's two statistics providers, registered through the public calls a plugin makes: the
// library's counts and the shelves', with one entry of the shelf history a day.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import type { EnvironmentPort, LibraryPort, StoragePort } from "../ports";
import type { DocumentSource } from "../public-api/reads";
import { dayKey } from "./usage";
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
}

async function history(storage: StoragePort | undefined): Promise<ShelfHistoryDay[]> {
  const stored = await storage?.read(HISTORY_KEY).catch(() => undefined);
  return Array.isArray(stored) ? (stored as ShelfHistoryDay[]) : [];
}

export function registerStatistics(api: DeckShelvesPublicAPI, s: StatisticsSources): void {
  api.registerStatisticsProvider({
    id: LIBRARY_STATISTICS,
    displayName: "Library statistics",
    category: "library",
    resolve: () => libraryStatistics(s.library.apps(), s.environment.clock.now()),
  });
  api.registerStatisticsProvider({
    id: SHELF_STATISTICS,
    displayName: "Shelf statistics",
    category: "shelves",
    async resolve() {
      const doc = (s.document.current() ?? {}) as Record<string, unknown>;
      const today = historyDayOf(doc, dayKey(s.environment.clock.now()));
      const days = withToday(await history(s.storage), today);
      await s.storage?.write(HISTORY_KEY, days).catch(() => {});
      return shelfStatistics(doc, days);
    },
  });
}
