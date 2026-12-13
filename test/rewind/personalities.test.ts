import type { HistoryValue } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { HISTORY_PROVIDER } from "../../src/history/metrics";
import type { EditionMetric } from "../../src/rewind/edition";
import {
  type Facts,
  personalitiesOf,
  RULES_V1,
  type RuleSet,
} from "../../src/rewind/personalities";
import { NOW } from "../../src/rewind/present";
import { harness } from "./support";
import { settled } from "../support/settle";

const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;

const figure = (
  id: string,
  value: HistoryValue,
  extra: Partial<EditionMetric> = {},
): EditionMetric => ({
  id,
  status: "known",
  value,
  covered: [],
  provenance: "deck-shelves",
  ...extra,
});

const ranks = (values: number[]) =>
  values.map((value, i) => ({ entity: String(10 + i), value, position: i + 1 }));

// An edition of 100 launches over 20 games, the first two non-Steam, on three shelves.
function facts(more: Record<string, HistoryValue> = {}, o: Partial<Facts> = {}): Facts {
  const values: Record<string, HistoryValue> = {
    [own("launches")]: 100,
    [own("gamesLaunched")]: 20,
    [own("launchesByGame")]: ranks([30, 20, 15, ...Array.from({ length: 16 }, () => 2), 3]),
    [own("shelfEventsByOrigin")]: [{ label: "user", value: 10 }],
    [own("shelfEvents")]: [
      { label: "look", value: 12 },
      { label: "renamed", value: 40 },
    ],
    [own("libraryGrowth")]: 5,
    [own("returns")]: 2,
    ...more,
  };
  return {
    metrics: new Map(Object.entries(values).map(([id, value]) => [id, figure(id, value)])),
    external: [],
    now: [figure(NOW.shelves, [{ label: "regular", value: 3 }], { status: "now" })],
    games: Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [String(10 + i), { name: `Game ${i}`, steam: i > 1 }]),
    ),
    coveredDays: 200,
    ...o,
  };
}

describe("the personalities of version 1", () => {
  it("score each value over its threshold, capped at 2, the highest first", () => {
    const got = personalitiesOf(facts());
    // 65 % of the launches on three games with three shelves; 50 % from the two non-Steam games.
    expect(got.main).toEqual({
      id: "multiverseTraveler",
      value: 50,
      threshold: 30,
      score: 50 / 30,
    });
    expect(got.second).toEqual({ id: "minimalist", value: 65, threshold: 60, score: 65 / 60 });
    expect(got.rules).toBe(1);
  });

  it("cap the score and keep the table's order on equal scores", () => {
    const capped = facts({ [own("returns")]: 50, [own("libraryGrowth")]: 500 }, { games: {} });
    const got = personalitiesOf(capped);
    expect(got.main).toMatchObject({ id: "collector", score: 2 });
    expect(got.second).toMatchObject({ id: "rediscoverer", score: 2 });
    const tie = personalitiesOf(
      facts(
        { [own("shelfEventsByOrigin")]: [{ label: "user", value: 40 }], [own("returns")]: 10 },
        { games: {} },
      ),
    );
    expect([tie.main?.id, tie.second?.id]).toEqual(["curator", "rediscoverer"]);
  });

  it("leave a personality without its value not eligible, rather than low", () => {
    const got = personalitiesOf(facts({}, { now: [], games: {} }));
    expect([got.main?.id, got.second?.id]).not.toContain("minimalist");
    const ids = personalitiesOf(facts({ [own("returns")]: 9 })).main;
    expect(ids?.id).not.toBe("completionist");
  });

  it("count completions only from a provider's figure", () => {
    const external = [
      figure("quick.completions", 6, { provenance: "quick", semantic: "play.completions" }),
    ];
    expect(personalitiesOf(facts({}, { external, games: {} })).main).toMatchObject({
      id: "completionist",
      score: 2,
    });
  });

  it("need 20 launches and 30 covered days", () => {
    expect(personalitiesOf(facts({ [own("launches")]: 19 })).main).toBeUndefined();
    expect(personalitiesOf(facts({}, { coveredDays: 29 })).main).toBeUndefined();
  });

  it("give the same result for the same figures, and stamp the rule set's version", () => {
    expect(personalitiesOf(facts())).toEqual(personalitiesOf(facts()));
    const v2: RuleSet = { version: 2, rules: RULES_V1.rules.slice(0, 1) };
    expect(personalitiesOf(facts(), v2)).toEqual({ rules: 2 });
  });

  it("keep the version an archived edition was made with", async () => {
    const v2: RuleSet = { version: 2, rules: RULES_V1.rules };
    const h = await harness({ now: Date.parse("2028-01-02T12:00:00Z"), options: { rules: v2 } });
    await settled(h.env, h.rewind.check());
    const edition = await h.rewind.read(2027);
    expect(edition?.versions.rules).toBe(2);
    expect(edition?.personalities.main?.id).toBeDefined();
    const first = await harness({ now: Date.parse("2028-01-02T12:00:00Z") });
    await settled(first.env, first.rewind.check());
    expect((await first.rewind.read(2027))?.personalities.rules).toBe(1);
  });
});
