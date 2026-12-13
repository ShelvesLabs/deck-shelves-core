// The readings of the present an edition shows beside the year: the library and the shelves as
// they are when it is generated. None of them is a yearly figure.
import type { DistributionBucket, HistoryValue, RankEntry } from "@deck-shelves/api";
import { libraryCounts } from "../history/library";
import { dayOf } from "../history/shelves";
import type { LibraryPort } from "../ports";
import type { EditionMetric } from "./edition";

type Doc = Record<string, unknown>;

const NOW_PREFIX = "deck-shelves.now.";
export const NOW = {
  library: `${NOW_PREFIX}library`,
  lifetime: `${NOW_PREFIX}lifetime`,
  shelves: `${NOW_PREFIX}shelves`,
  sources: `${NOW_PREFIX}sources`,
  cardSlots: `${NOW_PREFIX}cardSlots`,
} as const;

const reading = (id: string, value: HistoryValue): EditionMetric => ({
  id,
  status: "now",
  value,
  covered: [],
  provenance: "deck-shelves",
});

const buckets = (counts: Readonly<Record<string, number>>): DistributionBucket[] =>
  Object.entries(counts).map(([label, value]) => ({ label, value }));

function lifetimeRank(library: LibraryPort): RankEntry[] {
  return library
    .apps()
    .filter((app) => (app.playtimeMinutes ?? 0) > 0)
    .map((app) => ({ entity: String(app.appId), value: app.playtimeMinutes as number }))
    .sort((a, b) => b.value - a.value || a.entity.localeCompare(b.entity))
    .map((entry, i) => ({ ...entry, position: i + 1 }));
}

const rows = (doc: Doc, list: string): Doc[] => (doc[list] as Doc[] | undefined) ?? [];

function sourceKinds(doc: Doc): DistributionBucket[] {
  const counts: Record<string, number> = {};
  for (const row of [...rows(doc, "shelves"), ...rows(doc, "smartShelves")]) {
    const kind = String((row.source as Doc | undefined)?.type ?? "none");
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return buckets(counts).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

function shelfReadings(doc: Doc): EditionMetric[] {
  const day = dayOf(doc, "", () => undefined).shelves ?? [];
  const shown = day.filter((s) => s.enabled && !s.hidden);
  return [
    reading(NOW.shelves, [
      { label: "regular", value: day.filter((s) => !s.smart).length },
      { label: "smart", value: day.filter((s) => s.smart).length },
    ]),
    reading(NOW.sources, sourceKinds(doc)),
    reading(
      NOW.cardSlots,
      shown.reduce((total, s) => total + s.slots, 0),
    ),
  ];
}

/** What the library and the document hold now; nothing of the library before it loaded. */
export function presentReadings(library: LibraryPort, doc: Doc | undefined): EditionMetric[] {
  const own = library.loaded
    ? [
        reading(NOW.library, buckets(libraryCounts(library.apps()))),
        reading(NOW.lifetime, lifetimeRank(library)),
      ]
    : [];
  return [...own, ...(doc ? shelfReadings(doc) : [])];
}

/** How many shelves the document held, from the readings. */
export function shelvesNow(now: readonly EditionMetric[]): number | undefined {
  const shelves = now.find((m) => m.id === NOW.shelves)?.value as DistributionBucket[] | undefined;
  return shelves?.reduce((total, b) => total + b.value, 0);
}
