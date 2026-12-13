// What one edition of the recap holds, as the archive keeps it: enough to draw every card with no
// network, no provider and no other plugin, and to generate it again.
import type { AccountScope, HistorySpan, HistoryValue } from "@deck-shelves/api";

export const ENGINE_VERSION = 1;
export const TEXTS_VERSION = 1;

/** Where a metric comes from: Deck Shelves' history, a reading of the present, another plugin. */
export type MetricOrigin = "ds" | "now" | "ext";

export const CHAPTERS = ["universe", "year", "shelves", "discoveries", "home", "dna"] as const;
export type ChapterId = (typeof CHAPTERS)[number];

/** The meanings a provider's metric declares to show in the recap. */
export const OFFICIAL_SEMANTICS = [
  "play.sessions",
  "play.activeTime",
  "play.activeDays",
  "play.longestStreak",
  "play.hourOfDay",
  "play.devices",
  "play.achievements",
  "play.completions",
  "library.genres",
  "library.stores",
] as const;
export type Semantic = (typeof OFFICIAL_SEMANTICS)[number];

export interface EditionMetric {
  readonly id: string;
  /** `now` for a reading of the present, which covers no period. */
  readonly status: "known" | "partial" | "now";
  readonly value: HistoryValue;
  readonly covered: readonly HistorySpan[];
  /** `deck-shelves`, or the provider's id. */
  readonly provenance: string;
  readonly scope?: AccountScope;
  readonly semantic?: string;
  /** A provider's unit, as its metric declares it ("minutes", "sessions"). */
  readonly unit?: string;
  /** The provider's own name for where the value comes from. */
  readonly source?: string;
  /** An archived value that could not be computed again. */
  readonly kept?: boolean;
}

export interface Card {
  readonly id: string;
  readonly origins: readonly MetricOrigin[];
  readonly metrics: readonly EditionMetric[];
  /** A provider's figure that adds every account of the device. */
  readonly allAccounts?: boolean;
}

export interface Chapter {
  readonly id: ChapterId;
  readonly cards: readonly Card[];
}

export interface Personality {
  readonly id: string;
  readonly value: number;
  readonly threshold: number;
  readonly score: number;
}

export interface Personalities {
  readonly rules: number;
  readonly main?: Personality;
  readonly second?: Personality;
}

/** Local days, `to` excluded. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

export interface Coverage {
  readonly spans: readonly HistorySpan[];
  readonly first?: string;
  readonly last?: string;
  readonly days: number;
  /** The share of the year's days up to the edition's end that were covered, from 0 to 1. */
  readonly share: number;
  /** Coverage that begins after 1 January or has gaps. */
  readonly partial: boolean;
}

/** One metric of one month, as Deck Shelves' provider answered it. */
export interface MonthResult {
  readonly status: "known" | "partial" | "unknown";
  readonly value?: HistoryValue;
  readonly covered: readonly HistorySpan[];
  /** Taken from the archive, as the history no longer answers it. */
  readonly kept?: boolean;
}

/** A month's answers to the metrics every DS figure is made from. */
export interface MonthInput {
  readonly month: string;
  /** The month cut to the edition's period. */
  readonly span: HistorySpan;
  readonly results: Readonly<Record<string, MonthResult>>;
}

export interface GameName {
  readonly name: string;
  readonly steam?: boolean;
}

export interface Edition {
  readonly year: number;
  readonly revision: number;
  /** `final` for the year's edition; `preview` for one drawn before its release day. */
  readonly kind: "preview" | "final";
  readonly period: DayRange;
  readonly coverage: Coverage;
  readonly generatedAt: number;
  readonly versions: { readonly engine: number; readonly rules: number; readonly texts: number };
  readonly chapters: readonly Chapter[];
  readonly personalities: Personalities;
  /** The apps the cards name. */
  readonly games: Readonly<Record<string, GameName>>;
  /** The shelves the cards name, by id. */
  readonly shelves: Readonly<Record<string, string>>;
  readonly inputs: readonly MonthInput[];
  /** The readings of the present, kept by the revisions of a final edition. */
  readonly now: readonly EditionMetric[];
  /** Every provider figure read, shown or not, so a later revision keeps what it cannot read. */
  readonly external: readonly EditionMetric[];
}

/** One year's entry in `ds.rewind`: the newest revision and, once a final one was generated again,
 *  the first final one. */
export type ArchivedEdition = {
  readonly year: number;
  readonly revision: number;
  readonly edition: Edition;
  readonly original?: Edition;
  readonly seen: boolean;
};

export const isEdition = (value: unknown): value is ArchivedEdition => {
  const doc = value as Partial<ArchivedEdition> | undefined;
  return typeof doc?.edition === "object" && doc.edition !== null && typeof doc.seen === "boolean";
};
