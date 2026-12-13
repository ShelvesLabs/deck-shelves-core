// The personalities of an edition, by a versioned rule set over its own figures. A value the
// edition does not have makes its personality not eligible, never low; the same figures and rules
// always give the same result.
import type { DistributionBucket, RankEntry } from "@deck-shelves/api";
import { HISTORY_PROVIDER } from "../history/metrics";
import type { EditionMetric, GameName, Personalities, Personality } from "./edition";
import { shelvesNow } from "./present";

const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;

/** An edition needs this much to have a personality. */
export const LEAST_LAUNCHES = 20;
export const LEAST_DAYS = 30;
const CAP = 2;

export interface Facts {
  readonly metrics: ReadonlyMap<string, EditionMetric>;
  readonly external: readonly EditionMetric[];
  readonly now: readonly EditionMetric[];
  /** Whether each launched app is a Steam one, where it is known. */
  readonly games: Readonly<Record<string, GameName>>;
  readonly coveredDays: number;
}

export interface Rule {
  readonly id: string;
  readonly threshold: number;
  readonly value: (facts: Facts) => number | undefined;
}

export interface RuleSet {
  readonly version: number;
  readonly rules: readonly Rule[];
}

const numberOf = (f: Facts, id: string) => {
  const value = f.metrics.get(id)?.value;
  return typeof value === "number" ? value : undefined;
};

const entriesOf = <T>(f: Facts, id: string) => f.metrics.get(id)?.value as T[] | undefined;

function bucketsOf(f: Facts, id: string, labels: readonly string[]) {
  const buckets = entriesOf<DistributionBucket>(f, id);
  return buckets?.filter((b) => labels.includes(b.label)).reduce((total, b) => total + b.value, 0);
}

const share = (part: number | undefined, whole: number | undefined, scale: number) =>
  part === undefined || !whole ? undefined : (part / whole) * scale;

function topThree(f: Facts) {
  const shelves = shelvesNow(f.now);
  if (shelves === undefined) return undefined;
  const top = entriesOf<RankEntry>(f, own("launchesByGame"))?.slice(0, 3);
  const value = share(
    top?.reduce((total, e) => total + e.value, 0),
    numberOf(f, own("launches")),
    100,
  );
  if (value === undefined) return undefined;
  return shelves <= 4 ? value : 0;
}

// Over the launches of apps whose kind is known.
function nonSteam(f: Facts) {
  const byGame = entriesOf<RankEntry>(f, own("launchesByGame"));
  const known = byGame?.filter((e) => f.games[e.entity]?.steam !== undefined) ?? [];
  const total = known.reduce((sum, e) => sum + e.value, 0);
  const other = known.filter((e) => f.games[e.entity]?.steam === false);
  return share(
    other.reduce((sum, e) => sum + e.value, 0),
    total,
    100,
  );
}

function completions(f: Facts) {
  const found = f.external.find(
    (m) => m.semantic === "play.completions" && typeof m.value === "number",
  );
  return found?.value as number | undefined;
}

const ARCHITECT = ["look", "reordered", "composition", "filter", "sort", "visibility"];

export const RULES_V1: RuleSet = {
  version: 1,
  rules: [
    {
      id: "explorer",
      threshold: 15,
      value: (f) => share(numberOf(f, own("gamesLaunched")), numberOf(f, own("launches")), 30),
    },
    {
      id: "curator",
      threshold: 20,
      value: (f) => bucketsOf(f, own("shelfEventsByOrigin"), ["user"]),
    },
    { id: "architect", threshold: 30, value: (f) => bucketsOf(f, own("shelfEvents"), ARCHITECT) },
    { id: "collector", threshold: 25, value: (f) => numberOf(f, own("libraryGrowth")) },
    { id: "minimalist", threshold: 60, value: topThree },
    { id: "multiverseTraveler", threshold: 30, value: nonSteam },
    { id: "rediscoverer", threshold: 5, value: (f) => numberOf(f, own("returns")) },
    { id: "completionist", threshold: 3, value: completions },
  ],
};

const scored = (rule: Rule, facts: Facts): Personality | undefined => {
  const value = rule.value(facts);
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return {
    id: rule.id,
    value,
    threshold: rule.threshold,
    score: Math.min(CAP, value / rule.threshold),
  };
};

/** The main and the second personality; none when the edition holds too little. */
export function personalitiesOf(facts: Facts, set: RuleSet = RULES_V1): Personalities {
  const enough =
    (numberOf(facts, own("launches")) ?? 0) >= LEAST_LAUNCHES && facts.coveredDays >= LEAST_DAYS;
  if (!enough) return { rules: set.version };
  const eligible = set.rules
    .map((rule) => scored(rule, facts))
    .filter((p): p is Personality => p !== undefined && p.score >= 1)
    // The sort keeps the table's order between equal scores.
    .sort((a, b) => b.score - a.score);
  const [main, second] = eligible;
  return { rules: set.version, ...(main && { main }), ...(second && { second }) };
}
