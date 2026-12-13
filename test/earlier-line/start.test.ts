// The earlier line's device records through the whole start: the screens read what the first start
// copied, a count made right away joins it, and a later start brings nothing back.
import { describe, expect, it } from "vitest";
import { startCore } from "../../src/start";
import { fakeHost } from "../support/host";
import { kit } from "../support/kit";
import { settled } from "../support/settle";

const EARLIER: Record<string, unknown> = {
  "ds-pinned-games-v1": [30, 10],
  ds_usage_v1: {
    v: 1,
    days: { "2026-10-14": { shelfViews: { couch: 2 }, cardLaunches: {}, featureUse: {} } },
  },
  "ds-notified-suggestions": ["handheld-evening"],
};

function updatedDevice() {
  const k = kit();
  const bindings = {
    ...k.bindings,
    earlierRecords: {
      read: async (name: string) => (name in EARLIER ? JSON.stringify(EARLIER[name]) : undefined),
    },
  };
  return { ...k, bindings, start: () => startCore(bindings, { host: fakeHost() }) };
}

function featuresOf(start: ReturnType<typeof startCore>) {
  if (!start.features) throw new Error("no features");
  return start.features;
}

describe("the earlier line's records on the first start", () => {
  it("keep the earlier statistics apart until they are joined, beside a count made right away", async () => {
    const device = updatedDevice();
    const start = device.start();
    const features = featuresOf(start);
    features.usage.featureUsed("search");
    await settled(device.env, features.started, 1_000);
    await device.env.advance(4_000);
    expect(await settled(device.env, features.history.unassigned.pending(), 1_000)).toBe(true);
    expect(features.usage.summary().shelfViews).toEqual({});
    let joined = 0;
    features.history.unassigned.joined(() => {
      joined += 1;
    });
    expect(await settled(device.env, features.history.unassigned.join(), 1_000)).toBe(true);
    expect(joined).toBe(1);
    await device.env.advance(0);
    expect(Object.keys(features.usage.record().days).sort()).toEqual(["2026-10-14", "2026-10-15"]);
    expect(features.usage.summary()).toMatchObject({
      shelfViews: { couch: 2 },
      featureUse: { search: 1 },
    });
    expect(device.bindings.storage.entries.get("usage-v1")).toEqual(EARLIER.ds_usage_v1);
    await start.teardown();
  });

  it("keep the suggestions the earlier line already told about", async () => {
    const device = updatedDevice();
    const start = device.start();
    const features = featuresOf(start);
    features.suggestionsSeen.mark(["backlog"]);
    await settled(device.env, features.started, 1_000);
    expect(features.suggestionsSeen.isNew("handheld-evening")).toBe(false);
    expect(device.bindings.storage.entries.get("suggestions-seen-v1")).toEqual([
      "handheld-evening",
      "backlog",
    ]);
    await start.teardown();
  });

  it("bring the earlier lists once, so the pins removed here stay removed", async () => {
    const device = updatedDevice();
    const first = device.start();
    const lists = await settled(device.env, featuresOf(first).gameLists);
    await settled(device.env, featuresOf(first).started, 1_000);
    expect(lists.list("pinned_games")).toEqual([10, 30]);
    await lists.unpin(10);
    await lists.unpin(30);
    await first.teardown();

    const second = device.start();
    const again = await settled(device.env, featuresOf(second).gameLists);
    await settled(device.env, featuresOf(second).started, 1_000);
    expect(again.list("pinned_games")).toEqual([]);
    await second.teardown();
  });
});
