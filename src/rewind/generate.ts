// One generation of an edition: the days covered, Deck Shelves' figures month by month, the
// readings of the present, the other plugins' figures, the chapters and the personalities. A
// revision starts from the archived edition and keeps what can no longer be read.
import type { HistoryProviderDescriptor, RankEntry } from "@deck-shelves/api";
import type { Clock } from "@shelveslabs/data";
import type { ProviderResults } from "../broker/periods";
import type { GameReference } from "../history/datasets";
import { HISTORY_PROVIDER } from "../history/metrics";
import type { LibraryPort } from "../ports";
import type { EditionKind } from "./calendar";
import { chaptersOf, derivedMetrics } from "./chapters";
import {
  type Chapter,
  type Coverage,
  type DayRange,
  type Edition,
  type EditionMetric,
  ENGINE_VERSION,
  type GameName,
  type MonthInput,
  TEXTS_VERSION,
} from "./edition";
import { keptFigures, officialMetrics, readExternal } from "./external";
import {
  type Ask,
  coverageOf,
  coveredSpans,
  monthInputs,
  ownMetrics,
  spanOf,
  withArchived,
} from "./months";
import { personalitiesOf, RULES_V1, type RuleSet } from "./personalities";
import { NOW, presentReadings } from "./present";

type Doc = Record<string, unknown>;

export interface Sources {
  readonly ask: Ask;
  /** The device's zone, which the period query counts local days in. */
  readonly zone: Clock;
  readonly providers: () => readonly HistoryProviderDescriptor[];
  /** The providers the user allowed to keep summaries. */
  readonly allowed: () => Promise<readonly string[]>;
  readonly library: LibraryPort;
  readonly document: () => Doc | undefined;
  /** The names the history kept of the apps it recorded. */
  readonly games: () => Promise<Readonly<Record<string, GameReference>>>;
  readonly rules?: RuleSet;
}

export interface Request {
  readonly year: number;
  readonly kind: EditionKind;
  /** The day after the last one the edition covers. */
  readonly end: string;
  readonly revision: number;
  readonly at: number;
  /** The edition a revision starts from. */
  readonly archived?: Edition;
}

export interface Generated {
  readonly edition: Edition;
  /** The providers' answers a final edition keeps as summaries. */
  readonly answers: readonly ProviderResults[];
}

interface Figures {
  readonly inputs: readonly MonthInput[];
  readonly metrics: Map<string, EditionMetric>;
  readonly now: readonly EditionMetric[];
}

interface External {
  /** What the edition shows. */
  readonly shown: readonly EditionMetric[];
  /** Everything read, for a later revision. */
  readonly all: readonly EditionMetric[];
  readonly answers: readonly ProviderResults[];
}

const SHELF_RANKS = new Set(
  ["shelfUses", "launchesByShelf", "shelfEdits"].map((n) => `${HISTORY_PROVIDER}.${n}`),
);

const rankEntities = (metrics: readonly EditionMetric[]) => [
  ...new Set(
    metrics
      .filter(
        (m) =>
          Array.isArray(m.value) && m.value.length > 0 && "position" in (m.value[0] as RankEntry),
      )
      .flatMap((m) => (m.value as RankEntry[]).map((e) => e.entity)),
  ),
];

function namesOf(
  apps: readonly string[],
  kept: Readonly<Record<string, GameReference>>,
  library: LibraryPort,
) {
  const listed = new Map(library.apps().map((app) => [String(app.appId), app]));
  const out: Record<string, GameName> = {};
  for (const id of apps) {
    const app = listed.get(id);
    const name = kept[id] ?? (app && { name: app.name, steam: app.kind !== "shortcut" });
    if (name) out[id] = { name: name.name, steam: name.steam };
  }
  return out;
}

function shelfTitles(ids: readonly string[], doc: Doc | undefined) {
  const rows = [...((doc?.shelves as Doc[]) ?? []), ...((doc?.smartShelves as Doc[]) ?? [])];
  const titles = new Map(rows.map((r) => [String(r.id), String(r.title ?? "")]));
  return Object.fromEntries(
    ids.flatMap((id) => (titles.has(id) ? [[id, titles.get(id) as string]] : [])),
  );
}

const yearOf = (r: Request): DayRange => ({ from: `${r.year}-01-01`, to: r.end });

async function coverageFor(s: Sources, r: Request): Promise<Coverage> {
  const fresh = await coveredSpans(s.ask, s.zone, yearOf(r));
  return coverageOf(s.zone, [...fresh, ...(r.archived?.coverage.spans ?? [])], yearOf(r));
}

async function ownFigures(s: Sources, r: Request, period: DayRange): Promise<Figures> {
  const inputs = withArchived(await monthInputs(s.ask, s.zone, period), r.archived?.inputs);
  const metrics = ownMetrics(inputs);
  for (const m of derivedMetrics(metrics)) metrics.set(m.id, m);
  // A revision keeps the readings its edition was first made with.
  const now =
    r.archived?.now ?? presentReadings(s.library, s.document(), spanOf(s.zone, yearOf(r)));
  for (const m of now) metrics.set(m.id, m);
  return { inputs, metrics, now };
}

async function externalOf(s: Sources, r: Request, period: DayRange): Promise<External> {
  const read = await readExternal(s.ask, spanOf(s.zone, period), officialMetrics(s.providers()));
  const all = keptFigures(read.metrics, r.archived?.external);
  if (r.kind === "preview") return { shown: all, all, answers: read.answers };
  // A final edition shows only the providers the user allowed.
  const allowed = new Set(await s.allowed());
  const answers = read.answers.filter((a) => allowed.has(a.provider));
  return { shown: all.filter((m) => allowed.has(m.provenance)), all, answers };
}

interface Parts {
  readonly s: Sources;
  readonly r: Request;
  readonly period: DayRange;
  readonly coverage: Coverage;
  readonly figures: Figures;
  readonly external: External;
  readonly kept: Readonly<Record<string, GameReference>>;
}

function chaptersFor(p: Parts, rules: RuleSet) {
  const { metrics, now } = p.figures;
  const launched = rankEntities(
    [metrics.get(`${HISTORY_PROVIDER}.launchesByGame`)].filter((m) => m !== undefined),
  );
  const facts = {
    metrics,
    external: p.external.shown,
    now,
    games: namesOf(launched, p.kept, p.s.library),
    coveredDays: p.coverage.days,
  };
  const personalities = personalitiesOf(facts, rules);
  const chapters = chaptersOf({
    metrics,
    external: p.external.shown,
    coverage: p.coverage,
    personalities,
  });
  return { personalities, chapters };
}

// The games the cards show, and those played in the year, which stand in for them without any.
function named(p: Parts, chapters: readonly Chapter[]) {
  const shown = chapters.flatMap((c) => c.cards.flatMap((card) => card.metrics));
  const played = p.figures.now.filter((m) => m.id === NOW.played);
  const apps = rankEntities([...shown.filter((m) => !SHELF_RANKS.has(m.id)), ...played]);
  const shelves = rankEntities(shown.filter((m) => SHELF_RANKS.has(m.id)));
  return {
    games: namesOf(apps, p.kept, p.s.library),
    shelves: shelfTitles(shelves, p.s.document()),
  };
}

function assemble(p: Parts): Edition {
  const rules = p.s.rules ?? RULES_V1;
  const { personalities, chapters } = chaptersFor(p, rules);
  return {
    year: p.r.year,
    revision: p.r.revision,
    kind: p.r.kind,
    period: p.period,
    coverage: p.coverage,
    generatedAt: p.r.at,
    versions: { engine: ENGINE_VERSION, rules: rules.version, texts: TEXTS_VERSION },
    chapters,
    personalities,
    ...named(p, chapters),
    inputs: p.figures.inputs,
    now: p.figures.now,
    external: p.external.all,
  };
}

/** The edition the request asks for; none when its year holds no covered day. */
export async function generateEdition(s: Sources, r: Request): Promise<Generated | undefined> {
  const coverage = await coverageFor(s, r);
  if (!coverage.first) return undefined;
  const period = { from: coverage.first, to: r.end };
  const [figures, external, kept] = await Promise.all([
    ownFigures(s, r, period),
    externalOf(s, r, period),
    s.games(),
  ]);
  const edition = assemble({ s, r, period, coverage, figures, external, kept });
  return { edition, answers: external.answers };
}
