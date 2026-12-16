import { describe, expect, it } from "vitest";
import { started, THURSDAY_3PM } from "../support/kit";
import { settled } from "../support/settle";

const DAY = 86_400_000;
const YEAR = { from: Date.UTC(2025, 0, 1), to: Date.UTC(2026, 0, 1) };

describe("the recap in a started core", () => {
  it("generates the year's edition a while after the first Home draw of its release day", async () => {
    const s = await started();
    await settled(s.env, s.features.history.ready, 1_000);
    s.library.replace([
      ...s.library.apps(),
      { appId: 40, name: "Delta", kind: "game", playtimeMinutes: 90, lastPlayed: THURSDAY_3PM },
    ]);
    s.features.history.cardLaunched(10, "installed");
    await s.env.advance(5_000);
    await s.env.advance(64 * DAY);
    s.features.safeMode.completed();
    expect(await s.features.rewind.editions()).toEqual([]);
    const told = new Promise<void>((resolve) => s.features.rewind.subscribe(resolve));
    await settled(s.env, told, 1_000);
    const [entry] = await s.features.rewind.editions();
    expect(entry).toMatchObject({ year: 2026, kind: "final", seen: false });
    expect(entry?.period).toEqual({ from: "2026-10-15", to: "2026-12-18" });
    const edition = await s.features.rewind.read(2026);
    expect(edition?.chapters.flatMap((c) => c.cards.map((card) => card.id))).toContain(
      "shelvesNow",
    );
    await s.start.teardown();
  });

  it("offers no edition, card or preview while the year shows no game", async () => {
    const s = await started();
    const { history, rewind, safeMode } = s.features;
    await settled(s.env, history.ready, 1_000);
    history.cardLaunched(10, "installed");
    await s.env.advance(64 * DAY);
    safeMode.completed();
    await settled(s.env, new Promise<void>((resolve) => rewind.subscribe(resolve)), 1_000);
    expect(await settled(s.env, history.archive.list(), 1_000)).toHaveLength(1);
    expect(await rewind.editions()).toEqual([]);
    expect(await settled(s.env, rewind.highlight(), 1_000)).toBeUndefined();
    expect(await settled(s.env, rewind.preview(), 1_000)).toBeUndefined();
    await s.start.teardown();
  });

  it("keeps the archive under the account and the summaries of the allowed providers only", async () => {
    const s = await started();
    const { history } = s.features;
    await settled(s.env, history.ready, 1_000);
    const recap = { year: 2025, revision: 1, edition: {}, seen: false };
    expect(await settled(s.env, history.archive.write(recap), 1_000)).toBe(true);
    expect(await settled(s.env, history.archive.list(), 1_000)).toEqual([recap]);
    expect(await settled(s.env, history.archive.remove(2025), 1_000)).toBe(true);
    expect(await settled(s.env, history.archive.read(2025), 1_000)).toBeUndefined();
    await settled(s.env, history.providers.allow("acme", true), 1_000);
    const result = {
      id: "acme.sessions",
      status: "known" as const,
      value: 4,
      covered: [YEAR],
      revision: "r",
      observedAt: YEAR.from,
      provenance: "Acme",
    };
    const answered = [
      { provider: "acme", results: [result] },
      { provider: "other", results: [{ ...result, id: "other.sessions" }] },
    ];
    expect(await settled(s.env, history.providers.keepAnswered(YEAR, answered), 1_000)).toBe(1);
    await s.start.teardown();
  });
});
