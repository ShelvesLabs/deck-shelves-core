// The slides the recap shows, in order: each chapter opens with its first figures and its games,
// then its cards; a long ranking takes a slide of its own, the year's most launched game comes
// before its ranking as a card of its own, and the summary closes the edition. Every slide is drawn
// from the archive, and names the game it is about, whose art backs it and tints it.
import type { AccountScope, HistoryValue } from "@deck-shelves/api";
import { DERIVED } from "../../rewind/chapters";
import { CHAPTERS, type Card, type ChapterId, type Edition } from "../../rewind/edition";
import { NOW } from "../../rewind/present";
import type { Field } from "./palette";
import {
  cardFigures,
  type FigureEntry,
  type FigureView,
  figureOf,
  numberText,
  type Wording,
} from "./figures";

export type Slide =
  | {
      readonly kind: "opener";
      readonly chapter: ChapterId;
      /** The chapter's place among the edition's, from 1. */
      readonly at: number;
      readonly total: number;
    }
  | {
      readonly kind: "card";
      readonly chapter: ChapterId;
      readonly card: Card;
      /** The metrics this slide shows, when the card is split over more than one. */
      readonly ids?: readonly string[];
    }
  | { readonly kind: "top"; readonly chapter: ChapterId; readonly card: Card }
  | { readonly kind: "summary" };

/** The layouts a slide comes in, in the order the archive offers them: wide, tall and square. */
export const ORIENTATIONS = ["horizontal", "vertical", "square"] as const;

export type Orientation = (typeof ORIENTATIONS)[number];

/** The orientation after this one in that order (or before it, by -1), closing on itself. */
export function turnedFrom(orientation: Orientation, way: 1 | -1): Orientation {
  const count = ORIENTATIONS.length;
  const at = (ORIENTATIONS.indexOf(orientation) + way + count) % count;
  return ORIENTATIONS[at] ?? orientation;
}

/** A ranking longer than this takes a slide of its own beside the card's other figures. */
const SHORT_LIST = 5;
const LAUNCHES = "deck-shelves.history.launches";
const BY_GAME = "deck-shelves.history.launchesByGame";
const PLAYTIME_BY_GAME = "deck-shelves.history.playtimeByGame";

// A ranking with more entries than a card's other figures leave room for.
const isLong = (value: HistoryValue) =>
  Array.isArray(value) && value.length > SHORT_LIST && "position" in (value[0] as object);

// A list whose every entry is zero draws nothing, as the card's figures leave it out.
const drawn = (value: HistoryValue) =>
  !Array.isArray(value) || value.some((e) => (e as { value?: unknown }).value !== 0);

function cardSlides(chapter: ChapterId, card: Card): Slide[] {
  if (card.id !== "personality" && !card.metrics.some((m) => drawn(m.value))) return [];
  const long = card.metrics.filter((m) => isLong(m.value));
  if (!long.length || long.length === card.metrics.length) return [{ kind: "card", chapter, card }];
  const rest = card.metrics.filter((m) => !long.includes(m)).map((m) => m.id);
  const top = long.some((m) => m.id === BY_GAME) ? [{ kind: "top", chapter, card } as const] : [];
  return [
    { kind: "card", chapter, card, ids: rest },
    ...top,
    ...long.map((m): Slide => ({ kind: "card", chapter, card, ids: [m.id] })),
  ];
}

// A chapter whose every card is left out of the story is left out with its opener.
export function slidesOf(edition: Edition): Slide[] {
  const shown = edition.chapters
    .map((c) => ({ id: c.id, cards: c.cards.flatMap((card) => cardSlides(c.id, card)) }))
    .filter((c) => c.cards.length);
  return [
    ...shown.flatMap((c, i): Slide[] => [
      { kind: "opener", chapter: c.id, at: i + 1, total: shown.length },
      ...c.cards,
    ]),
    { kind: "summary" },
  ];
}

/** What a card's slide shows; a provider's card answering both scopes shows the one asked. */
export function slideFigures(w: Wording, slide: Slide, scope?: AccountScope): FigureView[] {
  if (slide.kind !== "card") return [];
  const figures = cardFigures(w, slide.card, scope);
  return slide.ids ? figures.filter((f) => slide.ids?.includes(f.id)) : figures;
}

const percent = (w: Wording, share: number) =>
  new Intl.NumberFormat(w.locale, { style: "percent", maximumFractionDigits: 0 }).format(share);

export interface Top {
  readonly entry: FigureEntry;
  /** Its launches, as the card writes them. */
  readonly value: string;
  /** Its share of every launch, when the card has the total. */
  readonly share?: { readonly text: string; readonly value: number };
  /** The play the client counted for it, when it is among the most played. */
  readonly playtime?: string;
}

function metricOf(edition: Edition, id: string) {
  return edition.chapters
    .flatMap((c) => c.cards.flatMap((card) => card.metrics))
    .find((m) => m.id === id);
}

function entryIn(w: Wording, id: string, key: string): FigureEntry | undefined {
  const m = metricOf(w.edition, id);
  const figure = m && figureOf(w, m);
  return figure?.kind === "list" ? figure.entries.find((e) => e.key === key) : undefined;
}

/** The year's most launched game and what the edition says about it. */
export function topOf(w: Wording, card: Card): Top | undefined {
  const ranked = card.metrics.find((m) => m.id === BY_GAME);
  const figure = ranked && figureOf(w, ranked);
  const entry = figure?.kind === "list" ? figure.entries[0] : undefined;
  if (!entry) return undefined;
  const total = card.metrics.find((m) => m.id === LAUNCHES)?.value;
  return {
    entry,
    value: entry.value,
    ...(typeof total === "number" &&
      total > 0 && {
        share: { text: percent(w, entry.amount / total), value: entry.amount / total },
      }),
    ...(entryIn(w, PLAYTIME_BY_GAME, entry.key) && {
      playtime: entryIn(w, PLAYTIME_BY_GAME, entry.key)?.value,
    }),
  };
}

type NumberFigure = Extract<FigureView, { kind: "number" }>;

const isNumber = (f: FigureView): f is NumberFigure => f.kind === "number";

const chapterCards = (w: Wording, chapter: ChapterId) =>
  w.edition.chapters.find((c) => c.id === chapter)?.cards ?? [];

type List = Extract<FigureView, { kind: "list" }>;

// Counts side by side open with the first of them.
function tileNumber(figures: readonly FigureView[]): NumberFigure | undefined {
  const tile = figures.find((f): f is List => f.kind === "list" && f.shape === "tiles");
  const entry = tile?.entries[0];
  return tile && entry && { kind: "number", id: tile.id, label: entry.name, value: entry.value };
}

function firstNumber(w: Wording, card: Card): NumberFigure | undefined {
  const figures = cardFigures(w, card);
  return figures.find(isNumber) ?? tileNumber(figures);
}

/** What a chapter opens with: the first number of each of its first cards, or for Your Gaming DNA
 *  the main personality. */
export function openerOf(w: Wording, chapter: ChapterId) {
  const main = w.edition.personalities.main;
  if (chapter === "dna" && main) return { figures: [], persona: w.t(`rewind_p_${main.id}`) };
  const figures = chapterCards(w, chapter).flatMap((card) => firstNumber(w, card) ?? []);
  return { figures: figures.slice(0, OPENER_FIGURES), persona: undefined };
}

const OPENER_FIGURES = 3;

/** The games a set of figures names, with their art. */
const gamesIn = (figures: readonly FigureView[]) =>
  figures.flatMap((f) => (f.kind === "list" ? f.entries.filter((e) => e.appId !== undefined) : []));

const once = (entries: readonly FigureEntry[]) => [
  ...new Map(entries.map((e) => [e.key, e])).values(),
];

// The ranking of all time names games of other years.
const ofTheYear = (f: FigureView) => f.id !== NOW.lifetime;

const allFigures = (w: Wording) =>
  w.edition.chapters.flatMap((c) => c.cards.flatMap((card) => cardFigures(w, card)));

// The games the client last played within the year, which no card shows.
function playedGames(w: Wording): FigureEntry[] {
  const played = (w.edition.now ?? []).find((m) => m.id === NOW.played);
  return played ? gamesIn([figureOf(w, played)]) : [];
}

/** The games the edition ranks for its year, the most launched first; without any, the games last
 *  played in the year. */
export function yearGames(w: Wording): FigureEntry[] {
  const ranked = once(gamesIn(allFigures(w).filter(ofTheYear)));
  return ranked.length ? ranked : once(playedGames(w));
}

/** The games the slides are drawn with: the year's, or every game the edition names when it names
 *  none for its year. */
export function slideGames(w: Wording): FigureEntry[] {
  const year = yearGames(w);
  return year.length ? year : once(gamesIn(allFigures(w)));
}

const POSTER_GAMES = 6;

/** The poster's games: the most launched ones, or the year's games in an edition without launches. */
export function posterGames(w: Wording, figures: readonly FigureView[]): FigureEntry[] {
  const launched = figures.find((f) => f.id.endsWith("launchesByGame"));
  return (launched?.kind === "list" ? launched.entries : yearGames(w)).slice(0, POSTER_GAMES);
}

// The personality's own games where the edition names them; the year's games otherwise.
const EARNED: Readonly<Record<string, (games: FigureEntry[], w: Wording) => FigureEntry[]>> = {
  minimalist: (games) => games.slice(0, 3),
  multiverse: (games, w) => games.filter((e) => w.edition.games[e.key]?.steam === false),
};

/** The games that earned the main personality. */
export function earnedBy(w: Wording): FigureEntry[] {
  const games = slideGames(w);
  const picked = EARNED[w.edition.personalities.main?.id ?? ""]?.(games, w) ?? [];
  return picked.length ? picked : games;
}

// The year's games from a chapter's own place in them, so each chapter leads with another game.
function turned(w: Wording, chapter: ChapterId): FigureEntry[] {
  const games = slideGames(w);
  const from = CHAPTERS.indexOf(chapter) % Math.max(1, games.length);
  return [...games.slice(from), ...games.slice(0, from)];
}

/** A chapter's games, or the year's when its cards name none. */
export function chapterGames(w: Wording, chapter: ChapterId): FigureEntry[] {
  if (chapter === "dna") return earnedBy(w);
  const own = once(
    gamesIn(chapterCards(w, chapter).flatMap((card) => cardFigures(w, card).filter(ofTheYear))),
  );
  return own.length ? own : turned(w, chapter);
}

/** The game a slide is about, whose art backs it and whose tone tints it: a card that names no
 *  game takes its chapter's. */
export function keyGameOf(w: Wording, slide: Slide): FigureEntry | undefined {
  if (slide.kind === "summary") return slideGames(w)[0];
  if (slide.kind === "opener") return chapterGames(w, slide.chapter)[0];
  if (slide.kind === "top") return topOf(w, slide.card)?.entry;
  if (slide.card.id === "personality") return earnedBy(w)[0];
  return gamesIn(cardFigures(w, slide.card))[0] ?? chapterGames(w, slide.chapter)[0];
}

const OWN = "deck-shelves.history.";

// The figure a count is part of: a metric, or one count of the library's.
const WHOLES: Readonly<Record<string, { readonly id: string; readonly bucket?: string }>> = {
  [`${OWN}firstLaunches`]: { id: `${OWN}gamesLaunched` },
  [`${OWN}returns`]: { id: `${OWN}gamesLaunched` },
  [DERIVED.surpriseLaunches]: { id: LAUNCHES },
  [`${OWN}libraryGrowth`]: { id: NOW.library, bucket: "total" },
};

/** A count as a part of the whole it belongs to, as text and as a share. */
export interface Part {
  readonly text: string;
  readonly share: number;
  readonly shareText: string;
  /** What the whole counts. */
  readonly label: string;
}

function wholeOf(w: Wording, id: string): { amount: number; label: string } | undefined {
  const whole = WHOLES[id];
  const m = whole && metricOf(w.edition, whole.id);
  const figure = m ? figureOf(w, m) : undefined;
  if (figure?.kind === "number") return { amount: Number(m?.value), label: figure.label };
  const entry = figure?.entries.find((e) => e.key === whole?.bucket);
  return entry && { amount: entry.amount, label: entry.name };
}

/** The part a lone count is of its whole, when the edition holds the whole. */
export function partOf(w: Wording, figure: NumberFigure): Part | undefined {
  const whole = wholeOf(w, figure.id);
  if (figure.count === undefined || !whole || whole.amount <= 0) return undefined;
  const share = Math.min(1, figure.count / whole.amount);
  return {
    text: w.t("rewind_part", {
      part: numberText(w, figure.count),
      total: numberText(w, whole.amount),
    }),
    share,
    shareText: percent(w, share),
    label: whole.label,
  };
}

export const fieldOf = (slide: Slide): Field =>
  slide.kind === "summary" ? "summary" : slide.chapter;

/** How much of the card the slide's game's hero takes: all of it for the top game, a veiled part
 *  for a card about games and the summary, none where games stand on shelves. */
export function backdropOf(slide: Slide): "full" | "faint" | undefined {
  if (slide.kind === "top") return "full";
  const shelved =
    slide.kind === "opener" || (slide.kind === "card" && slide.card.id === "personality");
  return shelved ? undefined : "faint";
}

/** The slide's name, as its picture's file is called. */
export function slideName(w: Wording, slide: Slide): string {
  if (slide.kind === "summary") return w.t("rewind_summary");
  if (slide.kind === "opener") return w.t(`rewind_ch_${slide.chapter}`);
  if (slide.kind === "top") return w.t("rewind_top_game");
  return slideFigures(w, slide)[0]?.label ?? "";
}

/** The chapter's place, as its opener says it. */
export const chapterText = (w: Wording, slide: Extract<Slide, { kind: "opener" }>) =>
  w.t("rewind_chapter", { at: numberText(w, slide.at), total: numberText(w, slide.total) });
