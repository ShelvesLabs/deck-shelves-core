// What a smart shelf asks its recipes: how many games, with which parameters and for which shelf,
// and for how long an answer holds.
import { describe, expect, it } from "vitest";
import type { Stored } from "../../src/settings/values";
import { startWorld } from "../support/cases";
import { recordedFile, recordedText } from "../support/recorded";
import { settled } from "../support/settle";

interface Ask {
  recipe: string;
  limit: number;
  params: unknown;
  context: unknown;
}

const MINUTE = 60_000;

const CASES: [string, Stored][] = [
  ["plain", {}],
  ["parameters", { smartParams: { depth: 3, word: "three" } }],
  ["a condition", { condition: { filter: "installed" } }],
  ["a sort", { sort: ["alphabetical"] }],
  ["two recipes", { compositeModes: ["picks.b"] }],
  [
    "two recipes, the games in both",
    { compositeModes: ["picks.b"], compositeCombine: "intersection" },
  ],
  ["its own recipe again", { compositeModes: ["picks", "picks.b"] }],
  ["a recipe no one registers", { compositeModes: ["no_such_mode"] }],
];

const shelf = (more: Stored): Stored => ({
  id: "asked",
  title: "Asked",
  enabled: true,
  limit: 10,
  mode: "picks",
  ...more,
});

function start() {
  const { env, core } = startWorld();
  const asks: Ask[] = [];
  const recipe = (id: string, apps: number[], defaultParams?: Record<string, number>) =>
    core.runtime.global.api.registerSmartShelfSource({
      id,
      defaultParams,
      resolve(limit, params, context) {
        asks.push({ recipe: id, limit, params, context });
        return apps;
      },
    });
  recipe("picks", [1015, 1001, 1004], { depth: 1, width: 2 });
  recipe("picks.b", [1001, 1021]);
  return { env, core, asks };
}

async function asked([name, more]: [string, Stored]) {
  const { env, core, asks } = start();
  const result = await settled(env, core.shelves.resolveSmartShelf(shelf(more)));
  await core.teardown();
  return { name, asks, state: result.state, ids: result.ids };
}

// How many times the recipe is asked at the start, a minute before the interval ends and a
// minute after it.
async function held(minutes: number | undefined) {
  const { env, core, asks } = start();
  const entry = shelf(minutes === undefined ? {} : { refreshIntervalMinutes: minutes });
  const counts: number[] = [];
  for (const gap of [0, ((minutes ?? 60) - 1) * MINUTE, 2 * MINUTE]) {
    await env.advance(gap);
    asks.length = 0;
    await settled(env, core.shelves.resolveSmartShelf(entry));
    counts.push(asks.length);
  }
  await core.teardown();
  return { minutes: minutes ?? null, asked: counts };
}

describe("what a smart shelf asks its recipes, as recorded", () => {
  it("asks each recipe the same", async () => {
    const records = [];
    for (const c of CASES) records.push(await asked(c));
    const intervals = [await held(undefined), await held(5)];
    await expect(recordedText({ asks: records, intervals })).toMatchFileSnapshot(
      recordedFile("recipes"),
    );
  });
});
