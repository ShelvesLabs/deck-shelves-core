// The `history` data provider: the years each game was played in, as the play history holds them.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const journal = () => ({ records: [], next: 1 });

describe("the history provider", () => {
  it("give the years a game was played in once the history is read, and tell when they change", async () => {
    const env = manualEnvironment();
    let years: Map<number, string[]> | undefined;
    const listeners = new Set<() => void>();
    const playedYears = {
      of: (app: number) => years && (years.get(app) ?? []),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary([
        { appId: 1, name: "A" },
        { appId: 2, name: "B" },
      ]),
      journal: journal(),
      playedYears,
    });
    const query = { scope: "game" as const, entities: ["1", "2"], fields: ["history.playedYears"] };
    const ask = async () =>
      (await settled(env, core.broker.snapshot(query))).cells.get("history.playedYears");
    expect((await ask())?.get("1")?.state).toBe("unknown");
    const changed: unknown[] = [];
    const stop = core.broker.subscribe(query, (c) => changed.push(...c));
    years = new Map([[1, ["2025", "2026"]]]);
    for (const listener of listeners) listener();
    await env.advance(0);
    expect(changed.length).toBeGreaterThan(0);
    expect((await ask())?.get("1")).toEqual({ state: "known", value: ["2025", "2026"] });
    expect((await ask())?.get("2")).toEqual({ state: "known", value: [] });
    stop();
    await core.teardown();
  });

  it("answers unknown without the history, and leaves a field it does not hold unknown", async () => {
    const env = manualEnvironment();
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary([{ appId: 1, name: "A" }]),
      journal: journal(),
    });
    const query = { scope: "game" as const, entities: ["1"], fields: ["history.playedYears"] };
    const cells = (await settled(env, core.broker.snapshot(query))).cells;
    expect(cells.get("history.playedYears")?.get("1")?.state).toBe("unknown");
    await core.teardown();
  });
});
