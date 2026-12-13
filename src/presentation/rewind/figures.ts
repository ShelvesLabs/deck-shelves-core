// What a card says, in the user's words: each metric as a number or a list, worded from the
// catalogs with the locale's numbers and dates. The screen and the picture draw the same words.
import type { AccountScope, DistributionBucket, RankEntry, SeriesPoint } from "@deck-shelves/api";
import type { Card, DayRange, Edition, EditionMetric, Personality } from "../../rewind/edition";
import { featureLabel } from "../feature-names";
import type { Translate } from "../texts";

export interface FigureEntry {
  readonly key: string;
  readonly name: string;
  /** What the entry is, said with no name ("A shelf"), for a picture with the names hidden. */
  readonly kind: string;
  readonly value: string;
  /** The value as a number, for its share of the list. */
  readonly amount: number;
  /** The app the entry names, for its art. */
  readonly appId?: number;
}

export type Shape = "rank" | "series" | "share" | "tiles";

export type FigureView =
  | {
      readonly kind: "number";
      readonly id: string;
      readonly label: string;
      readonly value: string;
      /** The count itself, when the figure counts things rather than time. */
      readonly count?: number;
      readonly note?: string;
    }
  | {
      readonly kind: "list";
      readonly id: string;
      readonly label: string;
      readonly entries: readonly FigureEntry[];
      /** How the entries read: by their place, the first the largest; one per month or hour; the
       *  shares of a whole; or counts side by side. */
      readonly shape: Shape;
      readonly note?: string;
    };

/** The user's words and the edition the cards belong to. */
export interface Wording {
  readonly t: Translate;
  readonly locale: string;
  readonly edition: Edition;
}

const SHELF_RANKS = new Set(["shelfUses", "launchesByShelf", "shelfEdits"]);
const MINUTE_RANKS = new Set(["playtime", "playtimeByGame", "lifetime"]);
const MINUTES_IN: Readonly<Record<string, number>> = { seconds: 1 / 60, minutes: 1, hours: 60 };

const LIBRARY_TEXTS: Readonly<Record<string, string>> = {
  total: "stat_total_games",
  steam: "stat_steam_games",
  nonSteam: "stat_non_steam_games",
  installed: "stat_installed_games",
  favorites: "stat_favorite_games",
  hidden: "stat_hidden_games",
  played: "stat_played_games",
  neverPlayed: "stat_never_played_games",
  verified: "stat_deck_verified",
  playable: "stat_deck_playable",
  unsupported: "stat_deck_unsupported",
  unknown: "stat_deck_unknown",
};

const nameOf = (m: EditionMetric) => m.id.slice(m.id.lastIndexOf(".") + 1);

export const numberText = (w: Wording, n: number) =>
  new Intl.NumberFormat(w.locale, { maximumFractionDigits: 0 }).format(n);

/** A local day ("2027-03-10") as the locale writes a short date. */
export const dayText = (locale: string, day: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(
    Date.parse(`${day}T00:00:00Z`),
  );

const DAY_MS = 86_400_000;
const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

/** A period of local days, its last day shown rather than the day after it. */
export const rangeText = (t: Translate, locale: string, period: DayRange) =>
  t("rewind_period", {
    from: dayText(locale, period.from),
    to: dayText(locale, dayBefore(period.to)),
  });

export const periodText = (w: Wording) => rangeText(w.t, w.locale, w.edition.period);

/** The edition's real period when it covers part of the year; none otherwise. */
export function partialText(w: Wording): string | undefined {
  const { coverage } = w.edition;
  if (!coverage.partial || !coverage.first || !coverage.last) return undefined;
  return w.t("rewind_partial", {
    first: dayText(w.locale, coverage.first),
    last: dayText(w.locale, coverage.last),
    share: new Intl.NumberFormat(w.locale, { style: "percent" }).format(coverage.share),
  });
}

export function metricLabel(t: Translate, m: EditionMetric): string {
  return m.semantic ? t(`rewind_s_${m.semantic.replace(".", "_")}`) : t(`rewind_m_${nameOf(m)}`);
}

function minutesOf(m: EditionMetric): number | undefined {
  if (m.semantic) return MINUTES_IN[m.unit ?? ""];
  return MINUTE_RANKS.has(nameOf(m)) ? 1 : undefined;
}

function durationText(w: Wording, minutes: number) {
  return minutes < 60
    ? w.t("rewind_minutes", { value: numberText(w, minutes) })
    : w.t("rewind_hours", { value: numberText(w, minutes / 60) });
}

const valueText = (w: Wording, m: EditionMetric, n: number) => {
  const scale = minutesOf(m);
  return scale === undefined ? numberText(w, n) : durationText(w, n * scale);
};

// ---- the entries of a list

function gameEntry(w: Wording, entity: string) {
  const game = w.edition.games[entity];
  const kind = w.t(game?.steam === false ? "rewind_kind_shortcut" : "rewind_kind_game");
  const appId = Number(entity);
  return { name: game?.name ?? kind, kind, ...(Number.isSafeInteger(appId) && { appId }) };
}

function rankedEntry(w: Wording, m: EditionMetric, entity: string) {
  const shelf = w.t("rewind_kind_shelf");
  if (SHELF_RANKS.has(nameOf(m))) return { name: w.edition.shelves[entity] ?? shelf, kind: shelf };
  if (nameOf(m) !== "featureUses") return gameEntry(w, entity);
  const feature = featureLabel(w.t, entity);
  return { name: feature, kind: feature };
}

const rankEntries = (w: Wording, m: EditionMetric) =>
  (m.value as readonly RankEntry[]).map((e) => ({
    key: e.entity,
    ...rankedEntry(w, m, e.entity),
    value: valueText(w, m, e.value),
    amount: e.value,
  }));

function bucketKey(m: EditionMetric, label: string): string | undefined {
  const keys: Readonly<Record<string, (l: string) => string | undefined>> = {
    library: (l) => LIBRARY_TEXTS[l],
    shelves: (l) => `stat_shelves_${l}`,
    sources: (l) => `stat_shelf_type_${l}`,
    shelfChanges: (l) => `rewind_change_${l}`,
    homeChanges: (l) => `rewind_home_${l}`,
  };
  return m.semantic ? undefined : keys[nameOf(m)]?.(label);
}

// A provider's labels are its own; a source kind with no text is one of the others.
function bucketName(w: Wording, m: EditionMetric, label: string) {
  const key = bucketKey(m, label);
  if (!key) return label;
  const text = w.t(key);
  return text === key ? w.t("stat_shelf_type_other") : text;
}

const bucketEntries = (w: Wording, m: EditionMetric) =>
  (m.value as readonly DistributionBucket[])
    .filter((b) => b.value > 0)
    .map((b) => {
      const name = bucketName(w, m, b.label);
      return { key: b.label, name, kind: name, value: valueText(w, m, b.value), amount: b.value };
    });

const monthName = (w: Wording, p: SeriesPoint) =>
  // The middle of the month, whatever the zone its bounds were counted in.
  new Intl.DateTimeFormat(w.locale, { month: "short", timeZone: "UTC" }).format(
    (p.from + p.to) / 2,
  );

const seriesEntries = (w: Wording, m: EditionMetric) =>
  (m.value as readonly SeriesPoint[]).map((p) => {
    const name = monthName(w, p);
    return {
      key: String(p.from),
      name,
      kind: name,
      value: valueText(w, m, p.value),
      amount: p.value,
    };
  });

// The library's counts overlap, so they read side by side rather than as shares; an hour of
// the day is one of many buckets, drawn as columns.
const MANY_BUCKETS = 8;

const firstOf = (m: EditionMetric) => (m.value as readonly object[])[0] ?? {};
const isSeries = (m: EditionMetric) => "from" in firstOf(m);

function shapeOf(m: EditionMetric): Shape {
  if ("position" in firstOf(m)) return "rank";
  if (nameOf(m) === "library") return "tiles";
  return isSeries(m) || (m.value as readonly object[]).length > MANY_BUCKETS ? "series" : "share";
}

const ENTRIES: Readonly<Record<Shape, (w: Wording, m: EditionMetric) => FigureEntry[]>> = {
  rank: rankEntries,
  series: (w, m) => (isSeries(m) ? seriesEntries(w, m) : bucketEntries(w, m)),
  share: bucketEntries,
  tiles: bucketEntries,
};

/** The most entries a ranking of things with no art draws as tiles. */
const TILED_RANKING = 6;

/** A short ranking with no art, drawn as tiles rather than lines. */
export const tiledRanking = (figure: Extract<FigureView, { kind: "list" }>) =>
  figure.shape === "rank" &&
  figure.entries.length <= TILED_RANKING &&
  figure.entries.every((e) => e.appId === undefined);

// ---- a card

function noteOf(t: Translate, m: EditionMetric): string | undefined {
  const notes = [
    m.semantic && t("rewind_source", { source: m.source ?? m.provenance }),
    m.scope === "device" && t("rewind_all_accounts"),
    m.kept && t("rewind_kept"),
  ].filter((n): n is string => typeof n === "string");
  return notes.length ? notes.join(" · ") : undefined;
}

export function figureOf(w: Wording, m: EditionMetric): FigureView {
  const base = { id: m.id, label: metricLabel(w.t, m), note: noteOf(w.t, m) };
  return typeof m.value === "number"
    ? {
        kind: "number",
        ...base,
        value: valueText(w, m, m.value),
        ...(minutesOf(m) === undefined && { count: m.value }),
      }
    : { kind: "list", ...base, entries: ENTRIES[shapeOf(m)](w, m), shape: shapeOf(m) };
}

/** The scopes a provider's card answers: both when it gives the account and the device. */
export const scopesOf = (card: Card): AccountScope[] => [
  ...new Set(card.metrics.flatMap((m) => (m.scope ? [m.scope] : []))),
];

function personalityFigure(w: Wording, p: Personality | undefined, label: string): FigureView[] {
  if (!p) return [];
  const evidence = w.t("rewind_evidence", {
    value: numberText(w, p.value),
    threshold: numberText(w, p.threshold),
  });
  return [
    {
      kind: "number",
      id: p.id,
      label: w.t(label),
      value: w.t(`rewind_p_${p.id}`),
      note: `${w.t(`rewind_p_${p.id}_desc`)} · ${evidence} · ${periodText(w)}`,
    },
  ];
}

export const personalityFigures = (w: Wording): FigureView[] => [
  ...personalityFigure(w, w.edition.personalities.main, "rewind_personality_main"),
  ...personalityFigure(w, w.edition.personalities.second, "rewind_personality_second"),
];

/** What a card shows; a provider's card answering both scopes shows the one asked. */
export function cardFigures(w: Wording, card: Card, scope?: AccountScope): FigureView[] {
  if (card.id === "personality") return personalityFigures(w);
  const both = scopesOf(card).length > 1;
  const shown = both
    ? card.metrics.filter((m) => m.scope === (scope ?? "signed-in"))
    : card.metrics;
  return shown.map((m) => figureOf(w, m)).filter((f) => f.kind === "number" || f.entries.length);
}

/** The card's name, as its picture's file is called: its first figure's label. */
export const cardName = (w: Wording, card: Card) => cardFigures(w, card)[0]?.label ?? "";

// ---- the summary

const SUMMARY = [
  "deck-shelves.history.launches",
  "deck-shelves.history.gamesLaunched",
  "deck-shelves.history.playtime",
  "deck-shelves.history.shelfUses",
  "deck-shelves.history.launchesByGame",
];
const SUMMARY_ENTRIES = 3;

const shortList = (f: FigureView): FigureView =>
  f.kind === "list" ? { ...f, entries: f.entries.slice(0, SUMMARY_ENTRIES) } : f;

/** The edition at a glance: its main figures, the first entries of its main lists and the main
 *  personality. */
export function summaryFigures(w: Wording): FigureView[] {
  const metrics = new Map(
    w.edition.chapters.flatMap((c) =>
      c.cards.flatMap((card) => card.metrics.map((m) => [m.id, m])),
    ),
  );
  const figures = SUMMARY.flatMap((id) => {
    const m = metrics.get(id);
    return m ? [shortList(figureOf(w, m))] : [];
  });
  return [
    ...figures,
    ...personalityFigure(w, w.edition.personalities.main, "rewind_personality_main"),
  ];
}
