import type {
  HistoryChange,
  HistoryMetric,
  HistoryProviderDescriptor,
  HistoryResult,
  PeriodQuery,
} from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { createPeriodQueries } from "../../src/broker/periods";
import type { AccountPort } from "../../src/ports";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";
import { settled } from "../support/settle";

const FROM = Date.parse("2026-03-01T03:00:00Z");
const TO = Date.parse("2026-04-01T03:00:00Z");

const metric = (id: string, more: Partial<HistoryMetric> = {}): HistoryMetric =>
  ({
    id,
    displayName: id,
    kind: "count",
    unit: "sessions",
    schemaVersion: 1,
    scopes: ["signed-in"],
    ...more,
  }) as HistoryMetric;

const known = (id: string, value: unknown, more: Partial<HistoryResult> = {}) =>
  ({
    id,
    status: "known",
    value,
    covered: [{ from: FROM, to: TO }],
    revision: "r1",
    observedAt: FROM,
    provenance: "Acme",
    ...more,
  }) as HistoryResult;

type Answer = (q: PeriodQuery, signal: AbortSignal) => unknown;

// A history provider that records its calls and answers with `answer`, or holds them.
function recording(id: string, metrics: HistoryMetric[], answer?: Answer) {
  const calls: PeriodQuery[] = [];
  const signals: AbortSignal[] = [];
  const held: ((results: unknown) => void)[] = [];
  let notify: ((change: HistoryChange) => void) | undefined;
  const descriptor: HistoryProviderDescriptor = {
    id,
    displayName: id,
    metrics,
    resolve(q, signal) {
      calls.push(q);
      signals.push(signal);
      if (answer) return Promise.resolve(answer(q, signal)) as Promise<HistoryResult[]>;
      return new Promise((resolve) => held.push(resolve as (results: unknown) => void));
    },
    subscribe(onChange) {
      notify = onChange;
      return () => {
        notify = undefined;
      };
    },
  };
  return { descriptor, calls, signals, held, notify: (c: HistoryChange) => notify?.(c) };
}

function account(initial: string) {
  let key = initial;
  const listeners = new Set<() => void>();
  const port: AccountPort & { set(next: string): void } = {
    current: () => key,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      key = next;
      for (const listener of [...listeners]) listener();
    },
  };
  return port;
}

function queries(providers: HistoryProviderDescriptor[], zone?: string, signedIn?: AccountPort) {
  const env = manualEnvironment(FROM);
  const environment = zone ? { ...env, clock: { ...env.clock, timeZoneName: () => zone } } : env;
  const registry = createRegistry();
  const unsubs = providers.map((p) => registry.register("historyProvider", `owner-${p.id}`, p));
  const periods = createPeriodQueries({ registry, environment, account: signedIn });
  return { env, registry, periods, unsubs };
}

const results = (
  answer: { providers: readonly { provider: string; results: readonly HistoryResult[] }[] },
  id: string,
) => answer.providers.find((p) => p.provider === id)?.results ?? [];

describe("the period queries", () => {
  it("send one normalized call per provider, join an equal one and ask nothing for a scope not answered", async () => {
    const a = recording("acme", [metric("acme.b"), metric("acme.a")], (q) =>
      q.metrics.map((id) => known(id, 1)),
    );
    const d = recording("devices", [metric("devices.all", { scopes: ["device"] })]);
    const { env, periods } = queries([a.descriptor, d.descriptor]);
    const ask = { from: FROM, to: TO, metrics: ["acme.b", "acme.a", "acme.b", "devices.all"] };
    const [first, second] = await settled(
      env,
      Promise.all([periods.query(ask), periods.query(ask)]),
    );
    expect(a.calls).toEqual([
      {
        from: FROM,
        to: TO,
        timeZone: "Etc/GMT",
        metrics: ["acme.a", "acme.b"],
        scope: "signed-in",
      },
    ]);
    expect(d.calls).toEqual([]);
    expect(results(first as never, "devices").map((r) => r.status)).toEqual(["unavailable"]);
    expect(results(second as never, "acme").map((r) => [r.id, r.value])).toEqual([
      ["acme.a", 1],
      ["acme.b", 1],
    ]);
  });

  it("give the place's zone and the scope asked", async () => {
    const a = recording("acme", [metric("acme.a", { scopes: ["signed-in", "device"] })], (q) =>
      q.metrics.map((id) => known(id, 2)),
    );
    const { env, periods } = queries([a.descriptor], "America/Sao_Paulo");
    await settled(env, periods.query({ from: FROM, to: TO, scope: "device" }));
    expect(a.calls[0]?.timeZone).toBe("America/Sao_Paulo");
    expect(a.calls[0]?.scope).toBe("device");
  });

  it("give the local offset as a fixed zone when the place names none", async () => {
    const zones: string[] = [];
    for (const offset of [-180, 330, 60]) {
      const a = recording("acme", [metric("acme.a")], (q) => q.metrics.map((id) => known(id, 1)));
      const { env, periods } = queries([a.descriptor]);
      env.clock.offsetMinutes = () => offset;
      await settled(env, periods.query({ from: FROM, to: TO }));
      zones.push(a.calls[0]?.timeZone ?? "");
    }
    expect(zones).toEqual(["Etc/GMT+3", "+05:30", "Etc/GMT-1"]);
  });

  it("give error for a provider that rejects, abort one that never answers and wait after failures", async () => {
    const bad = recording("bad", [metric("bad.a")], () => Promise.reject(new Error("no")));
    const silent = recording("silent", [metric("silent.a")]);
    const { env, periods } = queries([bad.descriptor, silent.descriptor]);
    const first = await settled(env, periods.query({ from: FROM, to: TO, providers: ["bad"] }));
    expect(results(first, "bad")[0]?.status).toBe("error");
    const again = await periods.query({ from: FROM, to: TO, providers: ["bad"] });
    expect(results(again, "bad")[0]?.status).toBe("error");
    expect(bad.calls).toHaveLength(1);
    expect(periods.diagnostics().find((p) => p.id === "bad")?.status).toBe("waiting");
    await env.advance(1_000);
    await settled(env, periods.query({ from: FROM, to: TO, providers: ["bad"] }));
    expect(bad.calls).toHaveLength(2);
    const asking = periods.query({ from: FROM, to: TO, providers: ["silent"] });
    await env.advance(10_000);
    expect(results(await asking, "silent")[0]?.status).toBe("error");
    expect(silent.signals[0]?.aborted).toBe(true);
  });

  it("keep two calls in flight per provider, the rest waiting their turn", async () => {
    const slow = recording("slow", [metric("slow.a")]);
    const { env, periods } = queries([slow.descriptor]);
    const asks = [1, 2, 3].map((n) => periods.query({ from: FROM + n, to: TO }));
    await env.advance(0);
    expect(slow.calls).toHaveLength(2);
    slow.held[0]?.([known("slow.a", 1, { covered: [] })]);
    await env.advance(0);
    expect(slow.calls).toHaveLength(3);
    for (const answer of slow.held.slice(1)) answer([]);
    await settled(env, Promise.all(asks));
  });

  it("read unknown for what does not fit, unavailable for a metric nobody declares, and add no zero", async () => {
    const odd = recording(
      "odd",
      [metric("odd.text"), metric("odd.empty"), metric("odd.wide"), metric("odd.missing")],
      () => [
        known("odd.text", "4"),
        { ...known("odd.empty", undefined), value: undefined },
        known("odd.wide", 3, { covered: [{ from: FROM - 1, to: TO }] }),
      ],
    );
    const { env, periods } = queries([odd.descriptor]);
    const answer = await settled(
      env,
      periods.query({
        from: FROM,
        to: TO,
        metrics: ["odd.text", "odd.empty", "odd.wide", "odd.missing", "nobody.a"],
      }),
    );
    const got = results(answer, "odd");
    expect(got.map((r) => [r.id, r.status, r.value])).toEqual([
      ["odd.empty", "unknown", undefined],
      ["odd.missing", "unknown", undefined],
      ["odd.text", "unknown", undefined],
      ["odd.wide", "unknown", undefined],
    ]);
    expect(answer.undeclared.map((r) => [r.id, r.status])).toEqual([["nobody.a", "unavailable"]]);
    expect(periods.diagnostics()[0]?.misfits).toBe(3);
  });

  it("keep 0 and an empty list as known values", async () => {
    const p = recording(
      "zero",
      [metric("zero.n"), metric("zero.list", { kind: "rank", unit: "games" })],
      () => [known("zero.n", 0), known("zero.list", [])],
    );
    const { env, periods } = queries([p.descriptor]);
    const answer = await settled(env, periods.query({ from: FROM, to: TO }));
    expect(results(answer, "zero").map((r) => [r.status, r.value])).toEqual([
      ["known", []],
      ["known", 0],
    ]);
  });

  it("answer from the cache until a notice names a metric or the account changes", async () => {
    const signedIn = account("one");
    const p = recording("acme", [metric("acme.a"), metric("acme.b")], (q) =>
      q.metrics.map((id) => known(id, 1)),
    );
    const { env, periods } = queries([p.descriptor], undefined, signedIn);
    const ask = { from: FROM, to: TO, metrics: ["acme.a"] };
    await settled(env, periods.query(ask));
    await settled(env, periods.query(ask));
    expect(p.calls).toHaveLength(1);
    p.notify({ metrics: ["acme.b"] });
    await settled(env, periods.query(ask));
    expect(p.calls).toHaveLength(1);
    p.notify({ metrics: ["acme.a"] });
    await settled(env, periods.query(ask));
    expect(p.calls).toHaveLength(2);
    p.notify({ metrics: ["other.x"] });
    expect(periods.diagnostics()[0]?.ignoredNotices).toBe(1);
    signedIn.set("two");
    await settled(env, periods.query(ask));
    expect(p.calls).toHaveLength(3);
  });

  it("abort a call when the account changes and discard its late answer", async () => {
    const signedIn = account("one");
    const p = recording("acme", [metric("acme.a")]);
    const { env, periods } = queries([p.descriptor], undefined, signedIn);
    const asking = periods.query({ from: FROM, to: TO });
    await env.advance(0);
    signedIn.set("two");
    expect(p.signals[0]?.aborted).toBe(true);
    p.held[0]?.([known("acme.a", 5)]);
    const answer = await settled(env, asking);
    expect(results(answer, "acme")[0]?.status).toBe("unknown");
    expect(periods.diagnostics()[0]?.discarded).toBe(1);
  });

  it("go on while one consumer waits, and abort once the last one leaves", async () => {
    const p = recording("acme", [metric("acme.a")]);
    const { env, periods } = queries([p.descriptor]);
    const one = new AbortController();
    const two = new AbortController();
    const asks = [one, two].map((c) => periods.query({ from: FROM, to: TO }, c.signal));
    await env.advance(0);
    one.abort();
    expect(p.signals[0]?.aborted).toBe(false);
    two.abort();
    expect(p.signals[0]?.aborted).toBe(true);
    await settled(env, Promise.all(asks));
  });

  it("abort the calls of a provider that leaves", async () => {
    const p = recording("acme", [metric("acme.a")]);
    const { env, periods, unsubs } = queries([p.descriptor]);
    const asking = periods.query({ from: FROM, to: TO });
    await env.advance(0);
    unsubs[0]?.();
    expect(p.signals[0]?.aborted).toBe(true);
    await settled(env, asking);
    expect(periods.providers()).toEqual([]);
  });

  it("keep each provider's result for one semantic apart", async () => {
    const play = metric("one.time", {
      semantic: "play.activeTime",
      kind: "duration",
      unit: "minutes",
    });
    const other = metric("two.time", {
      semantic: "play.activeTime",
      kind: "duration",
      unit: "minutes",
    });
    const one = recording("one", [play], () => [known("one.time", 30)]);
    const two = recording("two", [other], () => [known("two.time", 45)]);
    const { env, periods } = queries([one.descriptor, two.descriptor]);
    const answer = await settled(env, periods.query({ from: FROM, to: TO }));
    expect(answer.providers.map((p) => [p.provider, p.results.map((r) => r.value)])).toEqual([
      ["one", [30]],
      ["two", [45]],
    ]);
  });

  it("hold no value or period in the diagnostics", async () => {
    const p = recording("acme", [metric("acme.a")], () => [known("acme.a", 987654)]);
    const { env, periods } = queries([p.descriptor]);
    await settled(env, periods.query({ from: FROM, to: TO }));
    const text = JSON.stringify(periods.diagnostics());
    expect(text).not.toContain("987654");
    expect(text).not.toContain(String(FROM));
    expect(periods.diagnostics()[0]).toMatchObject({ queries: 1, metricsAsked: 1, calls: 1 });
  });
});
