import type { HistoryProviderDescriptor, HistoryResult, PeriodQuery } from "@deck-shelves/api";
import type { Clock, Data } from "@shelveslabs/data";
import { type Entry, type HistoryDataset, recordWriter } from "@shelveslabs/data/history";
import { describe, expect, it } from "vitest";
import { createPeriodQueries } from "../../src/broker/periods";
import { openHistoryData } from "../../src/history/data";
import {
  DISCOVERY,
  LAUNCHES,
  LIBRARY,
  PLAYTIME_LATER,
  SHELVES,
  type ShelfEventRecord,
  USAGE,
} from "../../src/history/datasets";
import { answerPeriod, HISTORY_METRICS, HISTORY_PROVIDER } from "../../src/history/metrics";
import { historyProvider } from "../../src/history/provider";
import { ownedApi } from "../../src/public-api/api";
import { CORE } from "../../src/registry/official";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";
import { settled } from "../support/settle";

const ACCOUNT = "0123456789abcdef";
const NOW = Date.parse("2026-12-10T15:00:00Z");
const UTC = { now: () => NOW, offsetMinutes: () => 0 };
const YEAR = { from: Date.UTC(2026, 0, 1), to: Date.UTC(2027, 0, 1) };
const COVERED = [
  { from: "2025-12-01", to: "2026-07-01" },
  { from: "2026-08-01", to: "2027-01-01" },
];

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const count = (metric: string, entity: string, day: string, value = 1): Entry => ({
  metric,
  entity,
  kind: "count",
  value,
  at: at(day),
  period: day,
});
const last = (metric: string, entity: string | undefined, day: string, value: number): Entry => ({
  metric,
  ...(entity && { entity }),
  kind: "last",
  value,
  at: at(day),
  period: day,
});

async function put(data: Data, dataset: HistoryDataset, entries: readonly Entry[]) {
  const writer = recordWriter(data, dataset, {
    origin: { device: "deck", epoch: 1 },
    account: () => ACCOUNT,
    delay: 0,
    clock: UTC,
  });
  for (const entry of entries) writer.record(entry);
  for (const range of COVERED) writer.cover(range);
  await writer.close();
}

const EVENTS: ShelfEventRecord[] = [
  { at: at("2026-03-05"), kind: "renamed", origin: "user", shelf: "couch", title: "Couch" },
  { at: at("2026-03-06"), kind: "created", origin: "user", shelf: "backlog", title: "Backlog" },
  { at: at("2026-03-07"), kind: "profile", origin: "profile" },
];

// A year of history: launches from shelves, the recents row and Surprise Me, first launches and a
// return, playtime with and without a baseline, the library's totals, uses and shelf events, with
// July not collected.
async function aYear() {
  const { data } = await openHistoryData({ filesOn: false, clock: { now: () => NOW } });
  await put(data, LAUNCHES, [
    count("source:card", "10", "2025-12-20"),
    count("source:card", "10", "2026-03-05", 2),
    count("shelf:couch", "10", "2026-03-05", 2),
    count("source:recents", "20", "2026-03-06"),
    count("source:surprise", "30", "2026-09-10"),
  ]);
  await put(data, DISCOVERY, [
    {
      metric: "first",
      entity: "10",
      kind: "min",
      value: at("2025-12-20"),
      at: at("2025-12-20"),
      period: "2025-12-20",
    },
    {
      metric: "first",
      entity: "20",
      kind: "min",
      value: at("2026-03-06"),
      at: at("2026-03-06"),
      period: "2026-03-06",
    },
    {
      metric: "first",
      entity: "30",
      kind: "min",
      value: at("2026-09-10"),
      at: at("2026-09-10"),
      period: "2026-09-10",
    },
    count("return:1", "20", "2026-09-01"),
  ]);
  await put(data, PLAYTIME_LATER, [
    last("playtime", "10", "2025-12-20", 100),
    last("playtime", "10", "2026-09-10", 160),
    last("playtime", "20", "2026-09-12", 30),
  ]);
  await put(data, LIBRARY, [
    last("total", undefined, "2025-12-20", 50),
    last("total", undefined, "2026-09-10", 55),
  ]);
  await put(data, USAGE, [
    count("shelf", "couch", "2026-03-05", 3),
    count("shelf", "backlog", "2026-03-06"),
    count("feature", "search", "2026-03-06", 2),
  ]);
  await data.transaction((t) =>
    t.update(SHELVES, () => ({ events: EVENTS, days: [] }), { account: ACCOUNT, id: "2026-03" }),
  );
  return data;
}

const ids = HISTORY_METRICS.map((m) => m.id);
const query = (
  span: { from: number; to: number },
  timeZone = "UTC",
  metrics = ids,
): PeriodQuery => ({
  ...span,
  timeZone,
  metrics,
  scope: "signed-in",
});

const byName = (results: readonly HistoryResult[]) =>
  Object.fromEntries(results.map((r) => [r.id.slice(HISTORY_PROVIDER.length + 1), r]));

const answer = (data: Data, q: PeriodQuery, local?: Clock) =>
  answerPeriod({ data, account: ACCOUNT, query: q, revision: "1", at: NOW, local });

describe("the history's own metrics", () => {
  it("count each metric over a year with a gap, by whole local days", async () => {
    const data = await aYear();
    const got = byName(await answer(data, query(YEAR)));
    const value = (name: string) => got[name]?.value;
    expect(value("launches")).toBe(4);
    expect(value("gamesLaunched")).toBe(3);
    expect(value("launchesBySource")).toEqual([
      { label: "card", value: 2 },
      { label: "recents", value: 1 },
      { label: "surprise", value: 1 },
    ]);
    expect(value("launchesByGame")).toEqual([
      { entity: "10", value: 2, position: 1 },
      { entity: "20", value: 1, position: 2 },
      { entity: "30", value: 1, position: 3 },
    ]);
    expect(value("launchesByShelf")).toEqual([{ entity: "couch", value: 2, position: 1 }]);
    expect(value("firstLaunches")).toBe(2);
    expect(value("returns")).toBe(1);
    expect(value("libraryGrowth")).toBe(5);
    expect(value("shelfUses")).toEqual([
      { entity: "couch", value: 3, position: 1 },
      { entity: "backlog", value: 1, position: 2 },
    ]);
    expect(value("featureUses")).toEqual([{ entity: "search", value: 2, position: 1 }]);
    expect(value("shelfEvents")).toEqual([
      { label: "created", value: 1 },
      { label: "profile", value: 1 },
      { label: "renamed", value: 1 },
    ]);
    expect(value("shelfEventsByOrigin")).toEqual([
      { label: "user", value: 2 },
      { label: "profile", value: 1 },
    ]);
    expect(value("shelfEdits")).toEqual([
      { entity: "backlog", value: 1, position: 1 },
      { entity: "couch", value: 1, position: 2 },
    ]);
    expect(got.launches?.status).toBe("partial");
    expect(got.launches?.covered).toEqual([
      { from: YEAR.from, to: Date.UTC(2026, 6, 1) },
      { from: Date.UTC(2026, 7, 1), to: YEAR.to },
    ]);
  });

  it("give a month by month series without the months not collected", async () => {
    const data = await aYear();
    const got = byName(await answer(data, query(YEAR)));
    const points = got.launchesByMonth?.value as readonly { from: number; value: number }[];
    expect(points).toHaveLength(11);
    expect(points.find((p) => p.from === Date.UTC(2026, 2, 1))?.value).toBe(3);
    expect(points.find((p) => p.from === Date.UTC(2026, 6, 1))).toBeUndefined();
    expect(points.find((p) => p.from === Date.UTC(2026, 9, 1))?.value).toBe(0);
  });

  it("add the playtime of the apps seen before the period, and say it is partial", async () => {
    const data = await aYear();
    const got = byName(await answer(data, query({ from: Date.UTC(2026, 7, 1), to: YEAR.to })));
    expect(got.playtime).toMatchObject({ status: "partial", value: 60 });
    expect(got.playtimeByGame?.value).toEqual([{ entity: "10", value: 60, position: 1 }]);
  });

  it("read a covered month with nothing as known and zero, in the asked zone", async () => {
    const data = await aYear();
    const august = {
      from: Date.parse("2026-08-01T03:00:00Z"),
      to: Date.parse("2026-09-01T03:00:00Z"),
    };
    const got = byName(await answer(data, query(august, "America/Sao_Paulo")));
    expect(got.launches).toMatchObject({ status: "known", value: 0, covered: [august] });
    expect(got.launchesByGame).toMatchObject({ status: "known", value: [] });
    expect(got.playtime).toMatchObject({ status: "known", value: 0 });
  });

  it("read unknown without coverage, and the growth without a total before", async () => {
    const data = await aYear();
    const before = byName(
      await answer(data, query({ from: Date.UTC(2024, 0, 1), to: Date.UTC(2025, 0, 1) })),
    );
    expect(before.launches).toMatchObject({ status: "unknown", covered: [] });
    expect(before.launches?.value).toBeUndefined();
    const december = byName(
      await answer(
        data,
        query({ from: Date.UTC(2025, 11, 1), to: Date.UTC(2026, 0, 1) }, "Nowhere/Land"),
        { now: () => NOW, offsetMinutes: () => 0 },
      ),
    );
    expect(december.libraryGrowth?.status).toBe("unknown");
    expect(december.launches).toMatchObject({ status: "known", value: 1 });
  });

  it("answer the same through the broker as a plugin's provider over the same records", async () => {
    const data = await aYear();
    const env = manualEnvironment(NOW);
    const registry = createRegistry();
    const answers = { answer: (q: PeriodQuery) => answer(data, q), subscribe: () => () => {} };
    ownedApi(CORE, registry, {} as never).api.registerHistoryProvider(
      historyProvider(
        () => answers,
        () => NOW,
      ),
    );
    const outside: HistoryProviderDescriptor = {
      id: "acme",
      displayName: "Acme",
      metrics: HISTORY_METRICS.map((m) => ({ ...m, id: m.id.replace(HISTORY_PROVIDER, "acme") })),
      async resolve(q) {
        const own = q.metrics.map((id) => id.replace("acme", HISTORY_PROVIDER));
        const results = await answer(data, { ...q, metrics: own });
        return results.map((r) => ({ ...r, id: r.id.replace(HISTORY_PROVIDER, "acme") }));
      },
    };
    ownedApi("mount:1", registry, {} as never).api.registerHistoryProvider(outside);
    const periods = createPeriodQueries({ registry, environment: env });
    const got = await settled(env, periods.query(YEAR));
    const [ours, theirs] = got.providers;
    expect(ours?.provider).toBe(HISTORY_PROVIDER);
    expect(theirs?.provider).toBe("acme");
    const named = (r: HistoryResult) => ({ ...r, id: r.id.split(".").at(-1) });
    expect(ours?.results.map(named)).toEqual(theirs?.results.map(named));
    expect(ours?.results.every((r) => r.status === "partial")).toBe(true);
  });

  it("declare every metric for the signed-in account only, under the provider's id", () => {
    expect(HISTORY_METRICS).toHaveLength(16);
    for (const m of HISTORY_METRICS) {
      expect(m.id.startsWith(`${HISTORY_PROVIDER}.`)).toBe(true);
      expect(m.scopes).toEqual(["signed-in"]);
      expect(m.semantic).toBeUndefined();
    }
  });

  it("answer unknown while there is no history to read", async () => {
    const provider = historyProvider(undefined, () => NOW);
    const results = await provider.resolve(
      query(YEAR, "UTC", [`${HISTORY_PROVIDER}.launches`]),
      new AbortController().signal,
    );
    expect(results).toMatchObject([{ status: "unknown", covered: [] }]);
  });
});
