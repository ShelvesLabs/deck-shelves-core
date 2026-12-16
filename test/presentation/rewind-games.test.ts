import { describe, expect, it } from "vitest";
import type { Edition } from "../../src/rewind/edition";
import { namesAGame } from "../../src/rewind/rewind";
import { keyGameOf, slideGames, slidesOf, yearGames } from "../../src/presentation/rewind/views";
import { APP_ID, edition, playedInYear } from "../support/editions";

// The client's ranking of all time, the only list of games the edition has.
const lifetimeOnly = (fields: Partial<Edition> = {}): Edition =>
  edition(2026, {
    chapters: [
      {
        id: "year",
        cards: [
          {
            id: "lifetime",
            origins: ["now"],
            metrics: [
              {
                id: "deck-shelves.now.lifetime",
                status: "now",
                value: [{ entity: String(APP_ID), value: 900, position: 1 }],
                covered: [],
                provenance: "deck-shelves",
              },
            ],
          },
        ],
      },
    ],
    ...fields,
  });

const wording = (e: Edition) => ({ t: (key: string) => key, locale: "en-US", edition: e });
const apps = (entries: readonly { appId?: number }[]) => entries.map((e) => e.appId);

describe("the games the recap's slides are drawn with", () => {
  it("are the year's, and every game the edition names when it names none for its year", () => {
    const w = wording(lifetimeOnly());
    expect(yearGames(w)).toEqual([]);
    expect(apps(slideGames(w))).toEqual([APP_ID]);
    for (const slide of slidesOf(w.edition)) expect(keyGameOf(w, slide)?.appId).toBe(APP_ID);
  });

  it("take the games last played in the year when the year's figures name none", () => {
    const e = lifetimeOnly({
      now: [playedInYear([["10", 90]])],
      games: { [String(APP_ID)]: { name: "Alpha Quest" }, "10": { name: "Alpha" } },
    });
    expect(apps(yearGames(wording(e)))).toEqual([10]);
    expect(apps(yearGames(wording(edition(2026, { now: [playedInYear()] }))))).toEqual([
      APP_ID,
      777,
    ]);
  });

  it("leave the recap out when there is none at all", () => {
    expect(namesAGame(lifetimeOnly())).toBe(true);
    expect(namesAGame(edition(2026, { chapters: [], now: [playedInYear()] }))).toBe(false);
    const played = { now: [playedInYear()], games: { "10": { name: "Alpha" } } };
    expect(namesAGame(edition(2026, { chapters: [], ...played }))).toBe(true);
    expect(namesAGame(edition(2026, { chapters: [] }))).toBe(false);
  });
});
