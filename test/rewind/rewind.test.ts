import type {
  HistoryProviderDescriptor,
  HistoryResult,
  PeriodQuery,
  RankEntry,
} from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { PLAYTIME } from "../../src/history/datasets";
import { HISTORY_PROVIDER } from "../../src/history/metrics";
import { recapArchive } from "../../src/history/archive";
import type { Card, Edition, EditionMetric } from "../../src/rewind/edition";
import { NOW } from "../../src/rewind/present";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import { ACCOUNT, harness, SHORTCUT } from "./support";

const DAY = 86_400_000;
const own = (name: string) => `${HISTORY_PROVIDER}.${name}`;
const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);

const cardsOf = (e: Edition | undefined) => e?.chapters.flatMap((c) => c.cards) ?? [];
const card = (e: Edition | undefined, id: string) => cardsOf(e).find((c) => c.id === id);
const metric = (c: Card | undefined, id: string) => c?.metrics.find((m) => m.id === id);
const figureOf = (e: Edition | undefined, cardId: string, id: string) =>
  metric(card(e, cardId), id)?.value;

async function generated(
  day: string,
  more: Parameters<typeof harness>[0] extends infer O ? Partial<O> : never = {},
) {
  const h = await harness({ now: noon(day), ...more });
  expect(await settled(h.env, h.rewind.check())).toBeGreaterThan(0);
  return {
    h,
    edition: await h.rewind.read(Number(day.slice(0, 4)) - (day.slice(5) < "12" ? 1 : 0)),
  };
}

describe("the recap's editions", () => {
  it("come out once, on the year's release day, through the day before", async () => {
    const h = await harness({ now: noon("2027-12-01") });
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    await h.env.advance(21 * DAY);
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    await h.env.advance(DAY);
    expect(await settled(h.env, h.rewind.check())).toBe(1);
    const edition = await h.rewind.read(2027);
    expect(edition).toMatchObject({ kind: "final", revision: 1 });
    expect(edition?.period).toEqual({ from: "2027-01-01", to: "2027-12-23" });
    expect(edition?.coverage.last).toBe("2027-12-22");
    await h.env.advance(9 * DAY);
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    expect(await h.rewind.read(2027)).toMatchObject({ revision: 1, period: { to: "2027-12-23" } });
    expect(await h.rewind.editions()).toHaveLength(1);
  });

  it("cover up to the day before the release day when generated later", async () => {
    const { edition } = await generated("2028-02-10");
    expect(edition?.period).toEqual({ from: "2027-01-01", to: "2027-12-23" });
    expect(edition?.coverage).toMatchObject({ last: "2027-12-22", days: 356, partial: false });
  });

  it("state their real period when coverage starts late and has a gap", async () => {
    const covered = [
      { from: "2027-03-10", to: "2027-07-01" },
      { from: "2027-08-01", to: "2028-01-01" },
    ];
    const { edition } = await generated("2028-01-02", { covered, baseline: false });
    expect(edition?.period).toEqual({ from: "2027-03-10", to: "2027-12-23" });
    expect(edition?.coverage).toMatchObject({
      first: "2027-03-10",
      last: "2027-12-22",
      partial: true,
    });
    expect(edition?.coverage.days).toBe(257);
    expect(edition?.coverage.share).toBeCloseTo(257 / 356);
    expect(metric(card(edition, "launches"), own("launches"))?.status).toBe("partial");
  });

  it("hold the chapters in order with their figures and origins", async () => {
    const { edition } = await generated("2028-01-02");
    expect(edition?.chapters.map((c) => c.id)).toEqual([
      "universe",
      "year",
      "shelves",
      "discoveries",
      "home",
      "dna",
    ]);
    expect(cardsOf(edition).map((c) => c.id)).toEqual([
      "library",
      "growth",
      "launches",
      "playtime",
      "lifetime",
      "shelvesNow",
      "shelfUses",
      "shelfLaunches",
      "shelfChanges",
      "firstLaunches",
      "returns",
      "surprise",
      "homeChanges",
      "features",
      "personality",
    ]);
    expect(card(edition, "profiles")).toBeUndefined();
    expect(card(edition, "library")?.origins).toEqual(["now"]);
    expect(card(edition, "launches")?.origins).toEqual(["ds"]);
    expect(figureOf(edition, "launches", own("launches"))).toBe(356 + 119 + 36);
    expect(figureOf(edition, "launches", "deck-shelves.rewind.monthsLaunched")).toBe(12);
    expect(figureOf(edition, "growth", own("libraryGrowth"))).toBe(36);
    expect(figureOf(edition, "playtime", own("playtime"))).toBe(12 * 120);
    expect(metric(card(edition, "launches"), own("launches"))?.status).toBe("known");
    expect(figureOf(edition, "shelvesNow", "deck-shelves.now.shelves")).toEqual([
      { label: "regular", value: 2 },
      { label: "smart", value: 1 },
    ]);
    expect(edition?.shelves).toEqual({ couch: "Couch", backlog: "Backlog" });
    expect(edition?.games[SHORTCUT]).toEqual({ name: "Emulator", steam: false });
  });

  it("keep the games last played within the year, the most played first", async () => {
    const game = (appId: number, minutes: number, day: string) => ({
      appId,
      name: `Game ${appId}`,
      kind: "game",
      playtimeMinutes: minutes,
      lastPlayed: noon(day),
    });
    const library = fakeLibrary([
      game(100, 50, "2027-03-01"),
      game(101, 90, "2027-11-01"),
      game(102, 500, "2026-12-30"),
      game(103, 40, "2027-12-28"),
    ]);
    const { edition } = await generated("2028-01-10", { options: { library } });
    expect(edition?.now?.find((m) => m.id === NOW.played)?.value).toEqual([
      { entity: "101", value: 90, position: 1 },
      { entity: "100", value: 50, position: 2 },
    ]);
  });

  it("rank only what the user plays, never a tool or a soundtrack the client counted", async () => {
    const app = (appId: number, kind: string | undefined, minutes: number) => ({
      appId,
      name: `App ${appId}`,
      kind,
      playtimeMinutes: minutes,
      lastPlayed: noon("2027-06-01"),
    });
    const library = fakeLibrary([
      app(200, "tool", 900),
      app(201, "game", 300),
      app(202, "soundtrack", 200),
      app(203, undefined, 100),
      app(204, "shortcut", 50),
    ]);
    const { edition } = await generated("2028-01-10", { options: { library } });
    const ranked = (id: string) =>
      ((edition?.now?.find((m) => m.id === id)?.value ?? []) as readonly RankEntry[]).map(
        (e) => e.entity,
      );
    expect(ranked(NOW.lifetime)).toEqual(["201", "203", "204"]);
    expect(ranked(NOW.played)).toEqual(["201", "203", "204"]);
    expect(edition?.games["200"]).toBeUndefined();
  });

  it("leave out what they do not have, and never stand a zero for it", async () => {
    const h = await harness({ now: noon("2028-01-02"), seeded: false });
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    expect(await h.rewind.editions()).toEqual([]);
    const { edition } = await generated("2028-01-02", {
      covered: [{ from: "2027-12-01", to: "2027-12-21" }],
    });
    const ids = cardsOf(edition).map((c) => c.id);
    expect(ids).toEqual([
      "library",
      "growth",
      "launches",
      "lifetime",
      "shelvesNow",
      "shelfUses",
      "shelfLaunches",
      "shelfChanges",
      "firstLaunches",
      "homeChanges",
      "features",
    ]);
    expect(edition?.personalities.main).toBeUndefined();
  });

  it("show a conditional figure only past 30 covered days, and playtime only with a baseline", async () => {
    const short = await generated("2028-01-02", {
      covered: [{ from: "2027-12-01", to: "2027-12-21" }],
    });
    for (const id of ["returns", "surprise", "playtime"])
      expect(card(short.edition, id)).toBeUndefined();
    const { edition } = await generated("2028-01-02", {
      covered: [{ from: "2027-11-01", to: "2027-12-11" }],
      baseline: false,
    });
    expect(card(edition, "surprise")).toBeDefined();
    expect(card(edition, "playtime")).toBeUndefined();
  });

  it("keep every field of the archive and no picture", async () => {
    const { edition } = await generated("2028-01-02");
    expect(Object.keys(edition ?? {}).sort()).toEqual(
      [
        "chapters",
        "coverage",
        "external",
        "games",
        "generatedAt",
        "inputs",
        "kind",
        "now",
        "period",
        "personalities",
        "revision",
        "shelves",
        "versions",
        "year",
      ].sort(),
    );
    expect(edition?.versions).toEqual({ engine: 1, rules: 1, texts: 1 });
    expect(edition?.inputs).toHaveLength(12);
    const shown = cardsOf(edition).flatMap((c) => c.metrics);
    expect(shown.every((m) => m.provenance === "deck-shelves")).toBe(true);
    expect(JSON.stringify(edition)).not.toMatch(/png|image|picture/i);
  });

  it("are written only by the copy that holds the history", async () => {
    const h = await harness({ now: noon("2028-01-02") });
    h.setHeld(false);
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    expect(await h.rewind.editions()).toEqual([]);
  });
});

describe("a final edition generated again", () => {
  it("keeps the first one beside the newest", async () => {
    const { h, edition } = await generated("2028-01-02");
    expect(await settled(h.env, h.rewind.regenerate(2027))).toBe(true);
    const [entry] = await h.rewind.editions();
    expect(entry).toMatchObject({ year: 2027, revision: 2, original: true });
    expect((await h.rewind.read(2027, "original"))?.revision).toBe(edition?.revision);
    expect((await h.rewind.read(2027))?.revision).toBe(2);
    await settled(h.env, h.rewind.regenerate(2027));
    expect((await h.rewind.read(2027, "original"))?.revision).toBe(1);
  });

  it("keeps the archived figures the history no longer has, marked as kept", async () => {
    const { h, edition } = await generated("2028-01-02");
    await h.data.reset({
      withoutRestorePoint: true,
      datasets: [
        "ds.launches",
        "ds.usage",
        "ds.discovery",
        ...PLAYTIME.map((part) => part.id),
        "ds.library",
        "ds.shelves",
      ],
    });
    h.changed();
    expect(await settled(h.env, h.rewind.regenerate(2027))).toBe(true);
    const again = await h.rewind.read(2027);
    const launches = metric(card(again, "launches"), own("launches"));
    expect(launches).toMatchObject({
      value: figureOf(edition, "launches", own("launches")),
      kept: true,
    });
    expect(again?.coverage.days).toBe(356);
  });

  it("counts the earlier records once they join the account", async () => {
    const h = await harness({
      now: noon("2028-03-01"),
      covered: [{ from: "2027-06-01", to: "2027-07-01" }],
    });
    await settled(h.env, h.rewind.check());
    const before = await h.rewind.read(2027);
    const { seed } = await import("./support");
    await seed(h.data, { covered: [{ from: "2027-02-01", to: "2027-03-01" }] });
    h.changed();
    for (const listener of h.joined) listener();
    await settled(h.env, new Promise<void>((resolve) => h.rewind.subscribe(resolve)));
    const after = await h.rewind.read(2027);
    expect(after?.revision).toBe((before?.revision ?? 0) + 1);
    expect(after?.period.from).toBe("2027-02-01");
    expect((await h.rewind.read(2027, "original"))?.period.from).toBe("2027-06-01");
  });
});

describe("the developer's preview", () => {
  it("draws this year up to yesterday from the history now, and writes and tells nothing", async () => {
    const h = await harness({ now: noon("2027-06-15") });
    const preview = await settled(h.env, h.rewind.preview());
    expect(preview).toMatchObject({ year: 2027, kind: "preview" });
    expect(preview?.period).toEqual({ from: "2027-01-01", to: "2027-06-15" });
    expect(h.rewind.previewed()).toBe(preview);
    expect(await h.rewind.editions()).toEqual([]);
    expect(await h.rewind.highlight()).toBeUndefined();
    expect(await h.rewind.toldOnce({ year: 2027, kind: "preview" })).toBe(true);
  });

  it("leaves the edition held as it is", async () => {
    const { h } = await generated("2027-12-23");
    await h.env.advance(DAY);
    const preview = await settled(h.env, h.rewind.preview());
    expect(preview?.period.to).toBe("2027-12-24");
    expect(await h.rewind.editions()).toMatchObject([
      { year: 2027, kind: "final", revision: 1, seen: false, original: false },
    ]);
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027, kind: "final" });
  });

  it("is nothing without a covered day this year", async () => {
    const h = await harness({ now: noon("2028-01-01") });
    expect(await settled(h.env, h.rewind.preview())).toBeUndefined();
    expect(await h.rewind.editions()).toEqual([]);
  });
});

describe("removing editions", () => {
  it("removes one, then the whole archive, and generates again once forgotten", async () => {
    const h = await harness({
      now: noon("2028-01-02"),
      covered: [{ from: "2026-02-01", to: "2028-01-01" }],
    });
    expect(await settled(h.env, h.rewind.check())).toBe(2);
    expect((await h.rewind.editions()).map((e) => e.year)).toEqual([2027, 2026]);
    expect(await h.rewind.remove(2026)).toBe(true);
    expect((await h.rewind.editions()).map((e) => e.year)).toEqual([2027]);
    expect(await settled(h.env, h.rewind.check())).toBe(0);
    expect(await h.rewind.removeAll()).toBe(true);
    expect(await h.rewind.editions()).toEqual([]);
    await h.rewind.forget();
    expect(await settled(h.env, h.rewind.check())).toBe(2);
  });

  it("marks an edition seen", async () => {
    const { h } = await generated("2028-01-02");
    expect((await h.rewind.editions())[0]?.seen).toBe(false);
    await h.rewind.seen(2027);
    expect((await h.rewind.editions())[0]?.seen).toBe(true);
  });
});

describe("the Home's card", () => {
  it("stands for the newest unseen edition from its release day until put away", async () => {
    const { h } = await generated("2027-12-23");
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027, kind: "final" });
    await h.rewind.putAway({ year: 2027, kind: "final" });
    expect(await h.rewind.highlight()).toBeUndefined();
    await h.rewind.forget();
    await h.rewind.seen(2027);
    expect(await h.rewind.highlight()).toBeUndefined();
  });

  it("comes back when the year's edition takes the place of a preview held", async () => {
    const h = await harness({ now: noon("2027-12-10") });
    const before = await settled(h.env, h.rewind.preview());
    await recapArchive(h.data).write(ACCOUNT, {
      year: 2027,
      revision: 1,
      edition: before as Edition,
      seen: false,
    });
    expect((await h.rewind.editions())[0]).toMatchObject({ year: 2027, kind: "preview" });
    await h.rewind.putAway({ year: 2027, kind: "preview" });
    await h.env.advance(13 * DAY);
    expect(await settled(h.env, h.rewind.check())).toBe(1);
    expect(await h.rewind.read(2027)).toMatchObject({ kind: "final", revision: 2 });
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027, kind: "final" });
  });

  it("is left out after 6 January and with the seasonal entry off", async () => {
    const { h } = await generated("2028-01-02");
    await h.env.advance(4 * DAY);
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027 });
    await h.env.advance(DAY);
    expect(await h.rewind.highlight()).toBeUndefined();
    const off = await generated("2027-12-23", {
      options: { document: () => ({ rewindSeasonalEntry: false }) },
    });
    expect(await off.h.rewind.highlight()).toBeUndefined();
  });

  it("shows for last year's edition generated in March until it is put away", async () => {
    const { h } = await generated("2028-03-10");
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027, kind: "final" });
    await h.env.advance(DAY);
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027 });
    await h.rewind.putAway({ year: 2027, kind: "final" });
    expect(await h.rewind.highlight()).toBeUndefined();
    await h.rewind.forget();
    expect(await h.rewind.highlight()).toMatchObject({ year: 2027 });
  });
});

// A plugin's history provider answering fixed figures.
function provider(
  id: string,
  metrics: HistoryProviderDescriptor["metrics"],
  answer: (q: PeriodQuery) => Promise<HistoryResult[]>,
): HistoryProviderDescriptor {
  return { id, displayName: id, metrics, resolve: answer };
}

const known = (q: PeriodQuery, id: string, value: number): HistoryResult => ({
  id,
  status: "known",
  value,
  covered: [{ from: q.from, to: q.to }],
  revision: "1",
  observedAt: q.from,
  provenance: "Plugin",
});

const activeTime = (id: string, scopes: ("signed-in" | "device")[]) => ({
  id: `${id}.activeTime`,
  displayName: "Active time",
  kind: "duration" as const,
  unit: "minutes" as const,
  schemaVersion: 1,
  semantic: "play.activeTime",
  scopes,
});

describe("the other plugins' figures", () => {
  it("show by provider and scope, the device's apart, and only with an official meaning", async () => {
    const h = await harness({ now: noon("2027-12-23") });
    h.allowed.push("quick", "whole");
    h.register(
      provider(
        "quick",
        [
          activeTime("quick", ["signed-in", "device"]),
          { ...activeTime("quick", ["signed-in"]), id: "quick.odd", semantic: "play.odd" },
        ],
        async (q) => q.metrics.map((id) => known(q, id, q.scope === "device" ? 900 : 600)),
      ),
    );
    h.register(
      provider("whole", [activeTime("whole", ["device"])], async (q) =>
        q.metrics.map((id) => known(q, id, 1200)),
      ),
    );
    await settled(h.env, h.rewind.check());
    const edition = await h.rewind.read(2027);
    const quick = card(edition, "ext.play.activeTime.quick");
    expect(quick?.metrics.map((m: EditionMetric) => [m.scope, m.value])).toEqual([
      ["signed-in", 600],
      ["device", 900],
    ]);
    expect(quick?.allAccounts).toBeUndefined();
    expect(card(edition, "ext.play.activeTime.whole")).toMatchObject({
      allAccounts: true,
      origins: ["ext"],
    });
    expect(cardsOf(edition).some((c) => c.id.includes("odd"))).toBe(false);
    expect(metric(card(edition, "playtime"), own("playtime"))?.provenance).toBe("deck-shelves");
  });

  it("leave out a provider that times out or answers out of shape", async () => {
    const h = await harness({ now: noon("2027-12-23") });
    h.allowed.push("slow", "odd", "fine");
    h.register(provider("slow", [activeTime("slow", ["signed-in"])], () => new Promise(() => {})));
    h.register(
      provider("odd", [activeTime("odd", ["signed-in"])], async (q) =>
        q.metrics.map((id) => ({ ...known(q, id, 0), value: "many" }) as unknown as HistoryResult),
      ),
    );
    h.register(
      provider("fine", [activeTime("fine", ["signed-in"])], async (q) =>
        q.metrics.map((id) => known(q, id, 300)),
      ),
    );
    await settled(h.env, h.rewind.check(), 1_000);
    const ids = cardsOf(await h.rewind.read(2027))
      .filter((c) => c.id.startsWith("ext."))
      .map((c) => c.id);
    expect(ids).toEqual(["ext.play.activeTime.fine"]);
  });

  it("go into a final edition only from an allowed provider, kept as its summaries", async () => {
    const h = await harness({ now: noon("2028-01-02") });
    const answer = async (q: PeriodQuery) => q.metrics.map((id) => known(q, id, 300));
    h.register(provider("allowed", [activeTime("allowed", ["signed-in"])], answer));
    h.register(provider("other", [activeTime("other", ["signed-in"])], answer));
    h.allowed.push("allowed");
    await settled(h.env, h.rewind.check());
    const ext = cardsOf(await h.rewind.read(2027)).filter((c) => c.id.startsWith("ext."));
    expect(ext.map((c) => c.id)).toEqual(["ext.play.activeTime.allowed"]);
    expect(h.kept.flatMap((k) => k.answered.map((a) => a.provider))).toEqual(["allowed"]);
  });

  it("show in the developer's preview from every provider", async () => {
    const h = await harness({ now: noon("2027-12-10") });
    h.register(
      provider("any", [activeTime("any", ["signed-in"])], async (q) =>
        q.metrics.map((id) => known(q, id, 300)),
      ),
    );
    const preview = await settled(h.env, h.rewind.preview());
    expect(card(preview, "ext.play.activeTime.any")).toBeDefined();
    expect(h.kept).toEqual([]);
  });

  it("are kept when an allowed provider leaves", async () => {
    const h = await harness({ now: noon("2027-12-23") });
    h.allowed.push("gone");
    const leave = h.register(
      provider("gone", [activeTime("gone", ["signed-in"])], async (q) =>
        q.metrics.map((id) => known(q, id, 300)),
      ),
    );
    await settled(h.env, h.rewind.check());
    expect(card(await h.rewind.read(2027), "ext.play.activeTime.gone")).toBeDefined();
    leave();
    await settled(h.env, h.rewind.regenerate(2027));
    const kept = card(await h.rewind.read(2027), "ext.play.activeTime.gone");
    expect(kept?.metrics[0]).toMatchObject({ value: 300, kept: true });
  });
});
