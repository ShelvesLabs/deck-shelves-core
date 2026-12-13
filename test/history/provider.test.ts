import type { HistoryProviderDescriptor, HistoryResult, PeriodQuery } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { ownedApi } from "../../src/public-api/api";
import { started } from "../support/kit";
import { settled } from "../support/settle";

const DAY = { from: Date.UTC(2026, 9, 15), to: Date.UTC(2026, 9, 16) };
const YEAR = { from: Date.UTC(2026, 0, 1), to: Date.UTC(2027, 0, 1) };
const LAUNCHES = "deck-shelves.history.launches";

function plugin(id: string, results: (q: PeriodQuery) => HistoryResult[]) {
  const calls: PeriodQuery[] = [];
  const descriptor: HistoryProviderDescriptor = {
    id,
    displayName: id,
    metrics: ["sessions", "time", "broken"].map((name) => ({
      id: `${id}.${name}`,
      displayName: name,
      kind: "count",
      unit: "sessions",
      schemaVersion: 2,
      scopes: ["signed-in"],
    })),
    async resolve(q) {
      calls.push(q);
      return results(q);
    },
  };
  return { descriptor, calls };
}

const result = (id: string, status: HistoryResult["status"], value?: number) =>
  ({
    id,
    status,
    value,
    covered: status === "error" ? [] : [YEAR],
    revision: "r",
    observedAt: YEAR.from,
    provenance: "Acme",
  }) as HistoryResult;

describe("the history's own provider", () => {
  it("is registered first, before any plugin, and answers through the broker as read directly", async () => {
    const s = await started();
    const listed = s.activation.registry.list<HistoryProviderDescriptor>("historyProvider");
    expect(listed[0]?.id).toBe("deck-shelves.history");
    await settled(s.env, s.features.history.ready, 1_000);
    s.features.history.cardLaunched(10, "installed");
    const asked = await settled(
      s.env,
      s.activation.broker.periods.query({ ...DAY, metrics: [LAUNCHES] }),
    );
    const direct = await settled(
      s.env,
      s.features.history.periods.answer({
        ...DAY,
        timeZone: "UTC",
        metrics: [LAUNCHES],
        scope: "signed-in",
      }),
      1_000,
    );
    const [ours] = asked.providers;
    expect(ours?.results).toMatchObject([{ id: LAUNCHES, value: 1 }]);
    expect(ours?.results[0]?.value).toBe(direct[0]?.value);
    await s.start.teardown();
  });

  it("tells a write, so the broker asks again", async () => {
    const s = await started();
    let told = 0;
    const stop = s.features.history.periods.subscribe(() => {
      told += 1;
    });
    await settled(s.env, s.features.history.ready, 1_000);
    const ask = () =>
      settled(s.env, s.activation.broker.periods.query({ ...DAY, metrics: [LAUNCHES] }));
    s.features.history.cardLaunched(10, "installed");
    expect((await ask()).providers[0]?.results[0]?.value).toBe(1);
    const before = told;
    s.features.history.cardLaunched(20, "installed");
    await s.env.advance(4_000);
    for (let turn = 0; turn < 20 && told === before; turn++) await s.env.advance(100);
    expect(told).toBeGreaterThan(before);
    expect((await ask()).providers[0]?.results[0]?.value).toBe(2);
    stop();
    await s.start.teardown();
  });

  it("keeps the allowed providers' answers with a value as summaries, and no other", async () => {
    const s = await started();
    const acme = plugin("acme", () => [
      result("acme.sessions", "known", 4),
      result("acme.time", "partial", 90),
      result("acme.broken", "error"),
    ]);
    const other = plugin("other", () => []);
    const mount = ownedApi("mount:1", s.activation.registry, {} as never).api;
    mount.registerHistoryProvider(acme.descriptor);
    mount.registerHistoryProvider(other.descriptor);
    const { providers } = s.features.history;
    await settled(s.env, providers.allow("acme", true), 1_000);
    const ask = { ...YEAR, providers: ["acme", "other"], scope: "signed-in" as const };
    const answered = (await settled(s.env, s.activation.broker.periods.query(ask))).providers;
    expect(await settled(s.env, providers.keepAnswered(YEAR, answered), 1_000)).toBe(2);
    expect(await settled(s.env, providers.keepAnswered(YEAR, answered), 1_000)).toBe(2);
    const kept = [...s.bindings.storage.entries]
      .filter(([key]) => key.includes("ds.external"))
      .map(([, value]) => JSON.stringify(value))
      .join("");
    expect(kept.match(/acme\.sessions/g)).toHaveLength(1);
    expect(kept).toContain("acme.time");
    expect(kept).not.toContain("acme.broken");
    await s.start.teardown();
  });
});
