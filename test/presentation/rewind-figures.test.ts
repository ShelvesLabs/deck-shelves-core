import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import portuguese from "../../i18n/pt-BR.json";
import { inSeason } from "../../src/rewind/calendar";
import { PICTURE_FORMATS, pictureName } from "../../src/rewind/pictures";
import { initialsOf } from "../../src/presentation/rewind/art";
import {
  cardFigures,
  cardName,
  partialText,
  periodText,
  summaryFigures,
  type Wording,
} from "../../src/presentation/rewind/figures";
import { type PicturePlan, picturePlan } from "../../src/presentation/rewind/picture";
import { pictureContent } from "../../src/presentation/rewind/pictured";
import { toneOf } from "../../src/presentation/rewind/tone";
import {
  backdropOf,
  chapterGames,
  earnedBy,
  keyGameOf,
  openerOf,
  partOf,
  posterGames,
  type Slide,
  slidesOf,
  topOf,
  yearGames,
} from "../../src/presentation/rewind/views";
import { translator } from "../../src/presentation/texts";
import { APP_ID, edition } from "../support/editions";

const words = (locale = "en-US", e = edition(2026)): Wording => ({
  t: translator(locale, locale === "pt-BR" ? portuguese : english),
  locale,
  edition: e,
});

const cardOf = (id: string) =>
  edition(2026)
    .chapters.flatMap((c) => c.cards)
    .find((c) => c.id === id) ?? { id, origins: [], metrics: [] };

// The sample edition with seven games in its launches ranking.
function longRanking() {
  const base = edition(2026);
  const ranked = [APP_ID, 11, 12, 13, 14, 15, 16].map((id, i) => ({
    entity: String(id),
    value: 120 - i * 10,
    position: i + 1,
  }));
  return {
    ...base,
    chapters: base.chapters.map((c) => ({
      ...c,
      cards: c.cards.map((card) =>
        card.id === "launches"
          ? {
              ...card,
              metrics: card.metrics.map((m) =>
                m.id.endsWith("launchesByGame") ? { ...m, value: ranked } : m,
              ),
            }
          : card,
      ),
    })),
  };
}

// The sample edition with the all-time ranking in its year chapter, led by a game of no launch.
function withLifetime() {
  const base = edition(2026);
  const lifetime = {
    id: "lifetime",
    origins: ["now"],
    metrics: [
      {
        id: "deck-shelves.now.lifetime",
        status: "now",
        value: [{ entity: "888", value: 9000, position: 1 }],
        covered: [],
        provenance: "deck-shelves",
      },
    ],
  };
  return {
    ...base,
    chapters: base.chapters.map((c) =>
      c.id === "year" ? { ...c, cards: [lifetime, ...c.cards] } : c,
    ),
    games: { ...base.games, "888": { name: "Old Favorite", steam: true } },
  } as ReturnType<typeof edition>;
}

describe("the recap's words", () => {
  it("says each figure in the locale's numbers, a duration in hours, a game by its name", () => {
    const [launches, games, ranked] = cardFigures(words("pt-BR"), cardOf("launches"));
    expect(launches).toMatchObject({
      kind: "number",
      label: portuguese.rewind_m_launches,
      value: "2.140",
    });
    expect(games).toMatchObject({ kind: "number", value: "40" });
    expect(ranked).toMatchObject({
      kind: "list",
      shape: "rank",
      entries: [
        {
          name: "Alpha Quest",
          kind: portuguese.rewind_kind_game,
          value: "120",
          amount: 120,
          appId: APP_ID,
        },
        { name: "My Emulator", value: "30", amount: 30 },
      ],
    });
    expect(cardFigures(words(), cardOf("playtime"))[0]).toMatchObject({ value: "91 h" });
  });

  it("names the library's counts and a shelf by its title, leaving out what is zero", () => {
    const [library] = cardFigures(words(), cardOf("library"));
    expect(library).toMatchObject({ kind: "list", shape: "tiles" });
    expect(library?.kind === "list" && library.entries.map((e) => e.name)).toEqual([
      "Total games",
      "Non-Steam games",
    ]);
    const [shelves] = cardFigures(words(), cardOf("shelfUses"));
    expect(shelves?.kind === "list" && shelves.entries[0]).toMatchObject({
      name: "Couch games",
      kind: "A shelf",
    });
  });

  it("shows a provider's card one account scope at a time, by its source", () => {
    const card = cardOf("ext.play.activeTime.acme");
    expect(cardFigures(words(), card)).toEqual([
      expect.objectContaining({ label: "Active time", value: "10 h", note: "From Acme Tracker" }),
    ]);
    expect(cardFigures(words(), card, "device")[0]).toMatchObject({
      value: "15 h",
      note: "From Acme Tracker · Every account on this device",
    });
  });

  it("gives the personalities with their evidence and the period", () => {
    const [main, second] = cardFigures(words(), cardOf("personality"));
    expect(main).toMatchObject({ label: "Your personality", value: "The Curator" });
    expect(main?.kind === "number" && main.note).toContain("34 against a threshold of 20");
    expect(main?.kind === "number" && main.note).toContain("Jan 1 – Dec 31");
    expect(second).toMatchObject({ label: "And also", value: "The Explorer" });
  });

  it("states the real period of a partial edition", () => {
    const partial = edition(2026, {
      period: { from: "2026-12-20", to: "2027-01-01" },
      coverage: {
        spans: [],
        first: "2026-12-20",
        last: "2026-12-31",
        days: 12,
        share: 12 / 365,
        partial: true,
      },
    });
    expect(periodText(words("en-US", partial))).toBe("Dec 20 – Dec 31");
    expect(partialText(words("en-US", partial))).toBe(
      "Part of the year: covered from Dec 20 to Dec 31, 3% of the days",
    );
    expect(partialText(words())).toBeUndefined();
  });

  it("opens each chapter on its own slide and closes the cards with the summary", () => {
    const slides = slidesOf(edition(2026));
    expect(slides).toHaveLength(11);
    expect(slides[0]).toEqual({ kind: "opener", chapter: "universe", at: 1, total: 4 });
    expect(
      slides.filter((s) => s.kind === "opener").map((s) => s.kind === "opener" && s.chapter),
    ).toEqual(["universe", "year", "shelves", "dna"]);
    expect(slides.at(-1)).toEqual({ kind: "summary" });
    const summary = summaryFigures(words());
    expect(summary.map((f) => f.label)).toEqual([
      "Launches from your shelves",
      "Different games launched",
      "Playtime the client counted",
      "Most used shelves",
      "Most launched games",
      "Your personality",
    ]);
  });

  it("gives a long ranking a slide of its own, after the year's most launched game", () => {
    const long = longRanking();
    const launches = slidesOf(long).filter((s) => "card" in s && s.card.id === "launches");
    expect(launches.map((s) => s.kind)).toEqual(["card", "top", "card"]);
    expect(launches.map((s) => s.kind === "card" && s.ids)).toEqual([
      ["deck-shelves.history.launches", "deck-shelves.history.gamesLaunched"],
      false,
      ["deck-shelves.history.launchesByGame"],
    ]);
    const card = launches[1] as Extract<Slide, { kind: "top" }>;
    expect(topOf(words("en-US", long), card.card)).toMatchObject({
      entry: { name: "Alpha Quest", appId: APP_ID },
      value: "120",
      share: { text: "6%" },
    });
  });

  it("opens a chapter with the first number of its cards, or the main personality", () => {
    expect(openerOf(words(), "year").figures.map((f) => f.value)).toEqual([
      "2,140",
      "91 h",
      "10 h",
    ]);
    expect(openerOf(words(), "universe").figures).toEqual([
      expect.objectContaining({ label: "Total games", value: "1,500" }),
    ]);
    expect(openerOf(words(), "dna")).toEqual({ figures: [], persona: "The Curator" });
  });

  it("leaves out a chapter whose every card is left out, with its opener", () => {
    const base = edition(2026);
    const empty = edition(2026, {
      chapters: [
        ...base.chapters,
        { id: "home", cards: [{ id: "features", origins: ["ds"], metrics: [] }] },
      ],
    });
    const openers = slidesOf(empty).filter((s) => s.kind === "opener");
    expect(openers.map((s) => s.kind === "opener" && s.chapter)).not.toContain("home");
    expect(openers.at(-1)).toMatchObject({ at: 4, total: 4 });
  });

  it("names the game each slide is about, a chapter with none taking one of the year's", () => {
    const w = words();
    const slides = slidesOf(edition(2026));
    const games = slides.map((s) => keyGameOf(w, s)?.name);
    expect(games[0]).toBe("Alpha Quest");
    expect(chapterGames(w, "discoveries").map((e) => e.name)).toEqual([
      "My Emulator",
      "Alpha Quest",
    ]);
    expect(games.at(-1)).toBe("Alpha Quest");
    expect(slides.map(backdropOf).slice(0, 2)).toEqual([undefined, "faint"]);
    expect(backdropOf({ kind: "top", chapter: "year", card: cardOf("launches") })).toBe("full");
  });

  it("keeps the all-time ranking out of the year's games, its chapter's art and the poster", () => {
    const w = words("en-US", withLifetime());
    const names = (games: readonly { name: string }[]) => games.map((g) => g.name);
    expect(names(yearGames(w))).toEqual(["Alpha Quest", "My Emulator"]);
    expect(names(chapterGames(w, "year"))).not.toContain("Old Favorite");
    expect(names(posterGames(w, []))).not.toContain("Old Favorite");
    const card = w.edition.chapters.find((c) => c.id === "year")?.cards[0];
    expect(cardFigures(w, card as never)[0]).toMatchObject({
      label: "Most played games of all time",
    });
  });

  it("puts the most launched games on the poster, or the year's without launches", () => {
    const w = words("en-US", longRanking());
    const names = (figures: ReturnType<typeof summaryFigures>) =>
      posterGames(w, figures).map((g) => g.name);
    expect(names(summaryFigures(w))).toHaveLength(3);
    expect(names([])).toHaveLength(6);
    expect(names([])[0]).toBe("Alpha Quest");
  });

  it("backs a personality with its own games where the edition names them", () => {
    const of = (id: string) =>
      earnedBy(
        words(
          "en-US",
          edition(2026, {
            personalities: { rules: 1, main: { id, value: 40, threshold: 30, score: 1.3 } },
          }),
        ),
      ).map((e) => e.name);
    expect(of("multiverse")).toEqual(["My Emulator"]);
    expect(of("minimalist")).toEqual(["Alpha Quest", "My Emulator"]);
    expect(of("curator")).toEqual(["Alpha Quest", "My Emulator"]);
  });

  it("gives a lone count its part of the whole it belongs to", () => {
    const base = edition(2026);
    const first = {
      ...base.chapters[1]?.cards[0],
      id: "firstLaunches",
      origins: ["ds"],
      metrics: [
        {
          id: "deck-shelves.history.firstLaunches",
          status: "known",
          value: 10,
          covered: [],
          provenance: "deck-shelves",
        },
      ],
    } as const;
    const w = words("pt-BR", base);
    const [figure] = cardFigures(w, first);
    expect(figure?.kind === "number" && partOf(w, figure)).toEqual({
      text: "10 de 40",
      share: 0.25,
      shareText: "25%",
      label: portuguese.rewind_m_gamesLaunched,
    });
    const [growth] = cardFigures(w, cardOf("launches"));
    expect(growth?.kind === "number" && partOf(w, growth)).toBeUndefined();
  });

  it("takes a vivid tone from colorful art, and none from a gray one", () => {
    const pixels = (rgb: number[]) => Array.from({ length: 16 }, () => [...rgb, 255]).flat();
    expect(toneOf(pixels([200, 40, 40]))).toBe("hsl(0, 80%, 64%)");
    expect(toneOf(pixels([30, 60, 120]))).toBe("hsl(220, 75%, 64%)");
    expect(toneOf(pixels([90, 90, 90]))).toBeUndefined();
  });

  it("names a picture by the card, a tile by the initials, the season by the release day", () => {
    expect(pictureName(2026, cardName(words(), cardOf("shelfUses")))).toBe(
      "Deck Shelves Rewind 2026 - Most used shelves.png",
    );
    expect(pictureName(2026, 'a/b: "c"')).toBe("Deck Shelves Rewind 2026 - a-b- -c-.png");
    expect(initialsOf("alpha quest deluxe")).toBe("AQ");
    expect(["2026-12-18", "2027-01-06", "2027-01-07", "2026-12-17"].map(inSeason)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("the recap's pictures", () => {
  const launches: Slide = { kind: "card", chapter: "year", card: cardOf("launches") };
  const texts = (plan: PicturePlan) =>
    plan.ops.flatMap((op) => (op.kind === "text" ? [op.text] : []));
  const sizeOf = (op: PicturePlan["ops"][number]) => {
    switch (op.kind) {
      case "text":
        return [op.width, op.size];
      case "arc":
        return [0, 0];
      case "emblem":
        return [op.size, op.size];
      default:
        return [op.w, op.h];
    }
  };
  const inside = (plan: PicturePlan) =>
    plan.ops.every((op) => {
      const [w = 0, h = 0] = sizeOf(op);
      return op.x >= 0 && op.y >= 0 && op.x + w <= plan.width && op.y + h <= plan.height;
    });

  it("takes the three shapes, the period at the foot", () => {
    for (const format of ["story", "square", "wide"] as const) {
      const plan = picturePlan(pictureContent(words(), launches, false), format);
      const { width, height } = PICTURE_FORMATS[format];
      expect([plan.width, plan.height]).toEqual([width, height]);
      expect(texts(plan).at(-1)).toBe("Jan 1 – Dec 31");
      expect(texts(plan)).toContain("Deck Shelves Rewind 2026");
      expect(inside(plan)).toBe(true);
    }
  });

  it("says names by their kind when hidden, with no art, initials or app id", () => {
    const shown = picturePlan(pictureContent(words(), launches, false), "story");
    const hidden = picturePlan(pictureContent(words(), launches, true), "story");
    expect(texts(shown)).toContain("Alpha Quest");
    expect(shown.ops.some((op) => op.kind === "art" && op.appId === APP_ID)).toBe(true);
    expect(texts(hidden)).toContain("A Steam game");
    expect(texts(hidden)).toContain("A non-Steam game");
    expect(texts(hidden).join("\n")).not.toMatch(/Alpha|Emulator/);
    expect(hidden.ops.some((op) => op.kind === "art" && (op.appId !== undefined || op.title))).toBe(
      false,
    );
    expect(JSON.stringify([texts(shown), texts(hidden)])).not.toContain(String(APP_ID));
  });

  it("puts the top game's hero behind its picture under a veil, and nothing of it when hidden", () => {
    const top: Slide = { kind: "top", chapter: "year", card: cardOf("launches") };
    const content = { ...pictureContent(words(), top, false), tone: "hsl(10, 80%, 64%)" };
    const plan = picturePlan(content, "wide");
    expect(plan.tone).toBe("hsl(10, 80%, 64%)");
    expect(plan.ops.slice(0, 2)).toEqual([
      expect.objectContaining({ kind: "art", look: "hero", appId: APP_ID, x: 0, y: 0, alpha: 1 }),
      expect.objectContaining({ kind: "scrim", side: "left", full: true }),
    ]);
    const hidden = picturePlan({ ...pictureContent(words(), top, true), tone: "red" }, "story");
    expect(hidden.tone).toBeUndefined();
    expect(
      hidden.ops.some((op) => op.kind === "scrim" || (op.kind === "art" && op.look === "hero")),
    ).toBe(false);
  });

  it("stands a chapter's games on shelves in its opener's picture", () => {
    const opener = slidesOf(edition(2026))[0] as Slide;
    const plan = picturePlan(pictureContent(words(), opener, false), "story");
    const covers = plan.ops.filter((op) => op.kind === "art" && op.look === "tall");
    expect(covers.map((op) => op.kind === "art" && op.appId)).toEqual([APP_ID, 777]);
    expect(texts(plan)).toContain("1,500");
  });

  const summaryCovers = (format: "story" | "square" | "wide") =>
    picturePlan(pictureContent(words(), { kind: "summary" }, false), format).ops.flatMap((op) =>
      op.kind === "art" && op.look === "tall" ? [op] : [],
    );

  it("turns the wide summary's covers four degrees about the collage's middle", () => {
    const covers = summaryCovers("wide");
    expect(covers.length).toBeGreaterThan(1);
    for (const op of covers) expect(op.turn?.angle).toBeCloseTo((-4 * Math.PI) / 180);
    expect(covers[0]?.turn?.x).toBeGreaterThan((covers[0]?.x ?? 0) + (covers[0]?.w ?? 0));
  });

  it("drops the wide summary's middle column before the turn, as on the screen", () => {
    const [first, second] = summaryCovers("wide");
    expect((second?.y ?? 0) - (first?.y ?? 0)).toBeGreaterThan(0);
  });

  it("leaves the tall and the square summaries' covers upright", () => {
    for (const format of ["story", "square"] as const)
      for (const op of summaryCovers(format)) expect(op.turn).toBeUndefined();
  });

  it("gives the covers on a shelf a radius at the top only", () => {
    const opener = slidesOf(edition(2026))[0] as Slide;
    const plan = picturePlan(pictureContent(words(), opener, false), "story");
    const shelved = plan.ops.filter((op) => op.kind === "art" && op.look === "tall");
    expect(shelved.length).toBeGreaterThan(0);
    for (const op of shelved) expect(op).toMatchObject({ topOnly: true });
  });

  it("gives the other covers a radius at all four corners", () => {
    const ranked = picturePlan(pictureContent(words(), launches, false), "wide").ops;
    const thumbs = ranked.filter((op) => op.kind === "art" && op.look === "wide");
    for (const op of [...summaryCovers("wide"), ...thumbs]) {
      expect(op).toMatchObject({ radius: expect.any(Number) });
      expect(op).not.toHaveProperty("topOnly");
    }
  });

  it("draws every slide of the edition inside its shape", () => {
    for (const slide of slidesOf(longRanking()))
      for (const format of ["story", "square", "wide"] as const)
        expect(
          inside(picturePlan(pictureContent(words("en-US", longRanking()), slide, false), format)),
        ).toBe(true);
  });
});
