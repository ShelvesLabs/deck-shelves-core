// Archived editions of the recap, made by hand, for the screens' tests.
import type { ArchivedEdition, Edition, EditionMetric } from "../../src/rewind/edition";

const YEAR_SPAN = { from: Date.UTC(2026, 0, 1), to: Date.UTC(2027, 0, 1) };

const own = (name: string, value: EditionMetric["value"]): EditionMetric => ({
  id: `deck-shelves.history.${name}`,
  status: "known",
  value,
  covered: [YEAR_SPAN],
  provenance: "deck-shelves",
});

const rank = (entries: readonly [string, number][]) =>
  entries.map(([entity, value], i) => ({ entity, value, position: i + 1 }));

const activeTime = (scope: "signed-in" | "device", value: number): EditionMetric => ({
  id: "acme.activeTime",
  status: "known",
  value,
  covered: [YEAR_SPAN],
  provenance: "acme",
  scope,
  semantic: "play.activeTime",
  unit: "minutes",
  source: "Acme Tracker",
});

export const APP_ID = 1_000_123;

/** The games last played in the year, as an edition keeps them: one of the kit's apps. */
export const playedInYear = (
  entries: readonly [string, number][] = [["10", 90]],
): EditionMetric => ({
  id: "deck-shelves.now.played",
  status: "now",
  value: rank(entries),
  covered: [],
  provenance: "deck-shelves",
});

export function edition(year: number, fields: Partial<Edition> = {}): Edition {
  return {
    year,
    revision: 1,
    kind: "final",
    period: { from: `${year}-01-01`, to: `${year + 1}-01-01` },
    coverage: {
      spans: [],
      first: `${year}-01-01`,
      last: `${year}-12-31`,
      days: 365,
      share: 1,
      partial: false,
    },
    generatedAt: Date.UTC(year + 1, 0, 1),
    versions: { engine: 1, rules: 1, texts: 1 },
    chapters: [
      {
        id: "universe",
        cards: [
          {
            id: "library",
            origins: ["now"],
            metrics: [
              {
                id: "deck-shelves.now.library",
                status: "now",
                value: [
                  { label: "total", value: 1500 },
                  { label: "nonSteam", value: 12 },
                  { label: "hidden", value: 0 },
                ],
                covered: [],
                provenance: "deck-shelves",
              },
            ],
          },
        ],
      },
      {
        id: "year",
        cards: [
          {
            id: "launches",
            origins: ["ds"],
            metrics: [
              own("launches", 2140),
              own("gamesLaunched", 40),
              own(
                "launchesByGame",
                rank([
                  [String(APP_ID), 120],
                  ["777", 30],
                ]),
              ),
            ],
          },
          { id: "playtime", origins: ["ds"], metrics: [own("playtime", 5430)] },
          {
            id: "ext.play.activeTime.acme",
            origins: ["ext"],
            metrics: [activeTime("signed-in", 600), activeTime("device", 900)],
          },
        ],
      },
      {
        id: "shelves",
        cards: [
          {
            id: "shelfUses",
            origins: ["ds"],
            metrics: [own("shelfUses", rank([["installed", 80]]))],
          },
        ],
      },
      { id: "dna", cards: [{ id: "personality", origins: ["ds", "ext"], metrics: [] }] },
    ],
    personalities: {
      rules: 1,
      main: { id: "curator", value: 34, threshold: 20, score: 1.7 },
      second: { id: "explorer", value: 16.5, threshold: 15, score: 1.1 },
    },
    games: {
      [String(APP_ID)]: { name: "Alpha Quest", steam: true },
      "777": { name: "My Emulator", steam: false },
    },
    shelves: { installed: "Couch games" },
    inputs: [],
    now: [],
    external: [],
    ...fields,
  };
}

export const archived = (e: Edition, more: Partial<ArchivedEdition> = {}): ArchivedEdition => ({
  year: e.year,
  revision: e.revision,
  edition: e,
  seen: false,
  ...more,
});
