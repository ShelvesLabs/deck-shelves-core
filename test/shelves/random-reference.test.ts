// The random orders against the 3.4.2 reference: the order that line showed last is the one the
// first start shows while it holds, and a draw holds and ends as the line's did.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { EarlierRecordsPort } from "../../src/ports";
import { migrate } from "../../src/settings/model";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { fixture } from "../support/reference";
import { settled } from "../support/settle";

interface RandomCase {
  id: string;
  shelfId: string;
  source: Record<string, unknown>;
  limit: number;
  options?: { hiddenAppIds?: number[] };
}

interface Step {
  at: string;
  do: "show" | "start" | "refresh";
  ids?: number[];
  kept: Record<string, { ts: number; order: number[] }>;
}

const cases = fixture<{ cases: RandomCase[] }>("inputs/earlier/random.json").cases;
const results = fixture<{ id: string; steps: Step[] }[]>("results/earlier/random.json");
const DAY = 24 * 3_600_000;

const stepsOf = (c: RandomCase) => results.find((r) => r.id === c.id)?.steps ?? [];
const lastShown = (steps: Step[]) => [...steps].reverse().find((s) => s.ids)?.ids ?? [];
const lastDrawn = (steps: Step[]) =>
  Math.max(...Object.values(steps.at(-1)?.kept ?? {}).map((r) => r.ts));

// The shelf as the 3.4.2 line stored it, read through the migration.
const shelfOf = (c: RandomCase) => {
  const shelf = {
    id: c.shelfId,
    title: c.id,
    limit: c.limit,
    sort: "random",
    source: c.source,
    hiddenAppIds: c.options?.hiddenAppIds,
  };
  return (migrate({ schemaVersion: 2, shelves: [shelf] }).shelves as Stored[])[0] as Stored;
};

// The records the line left in the renderer's storage, and the names the core asked it for.
function leftBy(steps: Step[]) {
  const asked: string[] = [];
  const kept = steps.at(-1)?.kept ?? {};
  const port: EarlierRecordsPort = {
    read: async (name) => {
      asked.push(name);
      return name in kept ? JSON.stringify(kept[name]) : undefined;
    },
  };
  return { port, asked };
}

function start(at: number, earlierRecords?: EarlierRecordsPort, storage = memoryStorage()) {
  const env = manualEnvironment(at);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    storage,
    earlierRecords,
    ...worldSources(),
  });
  const shown = async (c: RandomCase) =>
    (await settled(env, core.shelves.resolveShelf(shelfOf(c)))).ids;
  return { env, core, shown };
}

async function firstShown(c: RandomCase, at: number) {
  const steps = stepsOf(c);
  const left = leftBy(steps);
  const { core, shown } = start(at, left.port);
  const ids = await shown(c);
  await core.teardown();
  return { ids, asked: left.asked, steps };
}

describe("random orders against the 3.4.2 reference", () => {
  // A composite with a child that picks its own games also leaves that child's draw, which its
  // joined order does not read.
  it.each(cases)("look for the order $id under the names the line gave it", async (c) => {
    const { asked, steps } = await firstShown(c, lastDrawn(stepsOf(c)));
    expect(asked.length).toBeGreaterThan(0);
    expect(Object.keys(steps.at(-1)?.kept ?? {})).toEqual(expect.arrayContaining(asked));
  });

  it.each(cases)("show the order $id the line showed last while it holds", async (c) => {
    const { ids, steps } = await firstShown(c, lastDrawn(stepsOf(c)) + DAY - 1000);
    expect(ids).toEqual(lastShown(steps));
  });

  it("draw anew once the line's order is a day old", async () => {
    const c = cases[0] as RandomCase;
    const { ids, steps } = await firstShown(c, lastDrawn(stepsOf(c)) + DAY);
    expect(ids).not.toEqual(lastShown(steps));
    expect(ids).toHaveLength(lastShown(steps).length);
  });

  // The Refresh card drops the draw in both; unlike the line, the plugin's start keeps it.
  it.each(cases)("hold and end as the line did in $id", async (c) => {
    const shown = await showings(c);
    shown.slice(1).forEach((s, i) => {
      const before = shown[i] as Showing;
      expect(sameAs(s.ids, before.ids)).toBe(s.restarted || sameAs(s.line, before.line));
    });
  });
});

interface Showing {
  ids: readonly number[];
  line: number[];
  restarted: boolean;
}

// The line's steps through the core: the plugin's start is a new activation over the same storage.
function player(c: RandomCase, at: number) {
  const storage = memoryStorage();
  let running = start(at, undefined, storage);
  const effects: Record<Step["do"], (at: number) => unknown> = {
    show: () => undefined,
    refresh: () => running.core.draws.drop(c.shelfId),
    start: async (when) => {
      await running.core.teardown();
      running = start(when, undefined, storage);
    },
  };
  return {
    async play(step: Step) {
      await running.env.advance(Date.parse(step.at) - running.env.clock.now());
      await effects[step.do](Date.parse(step.at));
      return step.ids ? running.shown(c) : undefined;
    },
    end: () => running.core.teardown(),
  };
}

async function showings(c: RandomCase): Promise<Showing[]> {
  const steps = stepsOf(c);
  const core = player(c, Date.parse(steps[0]?.at ?? ""));
  const out: Showing[] = [];
  for (const [i, step] of steps.entries()) {
    const ids = await core.play(step);
    const restarted = steps[i - 1]?.do === "start";
    if (ids && step.ids) out.push({ ids, line: step.ids, restarted });
  }
  await core.end();
  return out;
}

const sameAs = (a: readonly number[], b: readonly number[]) => a.join() === b.join();
