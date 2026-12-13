// The chapters and their cards, in order. A card shows what its metrics give; a metric that is
// unknown, covers too few days, or is empty is left out, a card with none left out with it, and a
// chapter with no card too. Nothing stands in for a figure the edition does not have.
import type { DistributionBucket, HistoryValue, RankEntry, SeriesPoint } from "@deck-shelves/api";
import { HISTORY_PROVIDER } from "../history/metrics";
import {
  CHAPTERS,
  type Card,
  type Chapter,
  type ChapterId,
  type Coverage,
  type EditionMetric,
  type MetricOrigin,
  type Personalities,
  type Semantic,
} from "./edition";
import { NOW } from "./present";

const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;
const DAY_MS = 86_400_000;

/** A figure over fewer covered days says too little to show. */
export const MINIMUM_DAYS = 14;
/** A conditional figure needs this much coverage in the edition. */
export const CONDITIONAL_DAYS = 30;
/** The entries a ranked card shows. */
export const SHOWN_ENTRIES = 10;

export const DERIVED = {
  monthsLaunched: "deck-shelves.rewind.monthsLaunched",
  surpriseLaunches: "deck-shelves.rewind.surpriseLaunches",
  shelfChanges: "deck-shelves.rewind.shelfChanges",
  homeChanges: "deck-shelves.rewind.homeChanges",
  profilesApplied: "deck-shelves.rewind.profilesApplied",
} as const;

interface CardRule {
  readonly id: string;
  readonly chapter: ChapterId;
  readonly origins: readonly MetricOrigin[];
  readonly metrics: readonly string[];
  readonly conditional?: boolean;
}

const ds = (id: string, chapter: ChapterId, metrics: string[], conditional = false): CardRule => ({
  id,
  chapter,
  origins: ["ds"],
  metrics,
  conditional,
});

const now = (id: string, chapter: ChapterId, metrics: string[]): CardRule => ({
  id,
  chapter,
  origins: ["now"],
  metrics,
});

const CARDS: readonly CardRule[] = [
  now("library", "universe", [NOW.library]),
  ds("growth", "universe", [own("libraryGrowth")]),
  ds("launches", "year", [
    own("launches"),
    own("gamesLaunched"),
    DERIVED.monthsLaunched,
    own("launchesByMonth"),
    own("launchesByGame"),
  ]),
  ds("playtime", "year", [own("playtime"), own("playtimeByGame")], true),
  now("lifetime", "year", [NOW.lifetime]),
  now("shelvesNow", "shelves", [NOW.shelves, NOW.sources, NOW.cardSlots]),
  ds("shelfUses", "shelves", [own("shelfUses")]),
  ds("shelfLaunches", "shelves", [own("launchesByShelf")]),
  ds("shelfChanges", "shelves", [DERIVED.shelfChanges, own("shelfEdits")]),
  ds("firstLaunches", "discoveries", [own("firstLaunches")]),
  ds("returns", "discoveries", [own("returns")], true),
  ds("surprise", "discoveries", [DERIVED.surpriseLaunches], true),
  ds("homeChanges", "home", [DERIVED.homeChanges]),
  ds("features", "home", [own("featureUses")]),
  ds("profiles", "home", [DERIVED.profilesApplied]),
];

/** Where a provider's figure of each official meaning shows. */
const SEMANTIC_CHAPTER: Readonly<Record<Semantic, ChapterId>> = {
  "library.stores": "universe",
  "library.genres": "universe",
  "play.sessions": "year",
  "play.activeTime": "year",
  "play.activeDays": "year",
  "play.longestStreak": "year",
  "play.hourOfDay": "year",
  "play.devices": "year",
  "play.achievements": "discoveries",
  "play.completions": "discoveries",
};

// ---- the figures made from others

const buckets = (m: EditionMetric | undefined) => (m?.value ?? []) as DistributionBucket[];

function subset(
  from: EditionMetric | undefined,
  id: string,
  labels: Readonly<Record<string, string>>,
) {
  if (!from) return undefined;
  const out = new Map<string, number>();
  for (const b of buckets(from)) {
    const label = labels[b.label];
    if (label) out.set(label, (out.get(label) ?? 0) + b.value);
  }
  return { ...from, id, value: [...out].map(([label, value]) => ({ label, value })) };
}

const label = (from: EditionMetric | undefined, id: string, name: string) =>
  from && { ...from, id, value: buckets(from).find((b) => b.label === name)?.value ?? 0 };

const HOME_KINDS = {
  look: "look",
  reordered: "layout",
  composition: "layout",
  filter: "filter",
  sort: "sort",
  visibility: "visibility",
};

/** The figures the cards show that the DS ones hold apart. */
export function derivedMetrics(metrics: ReadonlyMap<string, EditionMetric>): EditionMetric[] {
  const events = metrics.get(own("shelfEvents"));
  const series = metrics.get(own("launchesByMonth"));
  const months = ((series?.value ?? []) as readonly SeriesPoint[]).filter(
    (p) => p.value > 0,
  ).length;
  const made: (EditionMetric | undefined)[] = [
    series && { ...series, id: DERIVED.monthsLaunched, value: months },
    label(metrics.get(own("launchesBySource")), DERIVED.surpriseLaunches, "surprise"),
    subset(events, DERIVED.shelfChanges, { created: "created", removed: "removed" }),
    subset(events, DERIVED.homeChanges, HOME_KINDS),
    label(events, DERIVED.profilesApplied, "profile"),
  ];
  return made.filter((m): m is EditionMetric => m !== undefined);
}

// ---- what shows

const coveredDays = (m: EditionMetric) =>
  Math.round(m.covered.reduce((total, s) => total + (s.to - s.from), 0) / DAY_MS);

// A count of nothing or an empty list is a card with nothing to show.
const hasValue = (value: HistoryValue) => (Array.isArray(value) ? value.length > 0 : value !== 0);

function shows(m: EditionMetric, conditional: boolean, coverage: Coverage) {
  if (!hasValue(m.value)) return false;
  if (m.status === "now") return true;
  if (conditional && coverage.days < CONDITIONAL_DAYS) return false;
  return coveredDays(m) >= MINIMUM_DAYS;
}

// A rank shows its first entries; the archive's inputs keep every one.
const trimmed = (m: EditionMetric): EditionMetric =>
  Array.isArray(m.value) &&
  m.value.length > SHOWN_ENTRIES &&
  "position" in (m.value[0] as RankEntry)
    ? { ...m, value: (m.value as RankEntry[]).slice(0, SHOWN_ENTRIES) }
    : m;

function cardOf(
  rule: CardRule,
  metrics: ReadonlyMap<string, EditionMetric>,
  coverage: Coverage,
): Card | undefined {
  const shown = rule.metrics
    .map((id) => metrics.get(id))
    .filter(
      (m): m is EditionMetric => m !== undefined && shows(m, rule.conditional === true, coverage),
    );
  return shown.length
    ? { id: rule.id, origins: rule.origins, metrics: shown.map(trimmed) }
    : undefined;
}

// One card per provider and meaning, with a figure per account scope it answers.
function externalCards(figures: readonly EditionMetric[], coverage: Coverage) {
  const groups = new Map<string, EditionMetric[]>();
  for (const m of figures.filter((f) => shows(f, true, coverage))) {
    const key = `ext.${m.semantic}.${m.provenance}`;
    groups.set(key, [...(groups.get(key) ?? []), trimmed(m)]);
  }
  return [...groups].map(([id, metrics]): [ChapterId, Card] => [
    SEMANTIC_CHAPTER[metrics[0]?.semantic as Semantic],
    {
      id,
      origins: ["ext"],
      metrics,
      ...(metrics.every((m) => m.scope === "device") && { allAccounts: true }),
    },
  ]);
}

export interface ChapterInputs {
  readonly metrics: ReadonlyMap<string, EditionMetric>;
  readonly external: readonly EditionMetric[];
  readonly coverage: Coverage;
  readonly personalities: Personalities;
}

const PERSONALITY_CARD: Card = { id: "personality", origins: ["ds", "ext"], metrics: [] };

/** The chapters in their order, each with the cards it has figures for. */
export function chaptersOf(o: ChapterInputs): Chapter[] {
  const cards: [ChapterId, Card][] = CARDS.flatMap((rule) => {
    const card = cardOf(rule, o.metrics, o.coverage);
    return card ? [[rule.chapter, card] as [ChapterId, Card]] : [];
  });
  cards.push(...externalCards(o.external, o.coverage));
  if (o.personalities.main) cards.push(["dna", PERSONALITY_CARD]);
  return CHAPTERS.map((id) => ({
    id,
    cards: cards.filter(([chapter]) => chapter === id).map(([, card]) => card),
  })).filter((chapter) => chapter.cards.length > 0);
}
