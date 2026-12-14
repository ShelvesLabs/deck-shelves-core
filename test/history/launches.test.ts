import { describe, expect, it } from "vitest";
import { DISCOVERY, LAUNCHES } from "../../src/history/datasets";
import { launchRecords, OFFLINE_MS } from "../../src/history/launches";
import type { AppEvent } from "../../src/ports";
import { memoryHistory, NOW, valuesOf } from "./support";

async function launching(recents: number[] = [], h?: Awaited<ReturnType<typeof memoryHistory>>) {
  h ??= await memoryHistory();
  let told = 0;
  let yearsTold = 0;
  const listeners = new Set<(event: AppEvent) => void>();
  let networkUp = true;
  const deviceListeners = new Set<() => void>();
  const named: number[] = [];
  const launches = launchRecords({
    data: h.data,
    collector: h.collector,
    clock: h.clock,
    appEvents: {
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    device: {
      read: () => ({ networkUp }),
      subscribe(listener: () => void) {
        deviceListeners.add(listener);
        return () => deviceListeners.delete(listener);
      },
      fields: () => [],
    } as never,
    inRecents: (appId) => recents.includes(appId),
    named: (appId) => named.push(appId),
    offlineChanged: () => told++,
    yearsChanged: () => yearsTold++,
  });
  await launches.reload();
  const tell = (kind: AppEvent["kind"], appId: number) => {
    for (const listener of listeners) listener({ kind, appId, at: h.env.clock.now() });
  };
  const network = (up: boolean) => {
    networkUp = up;
    for (const listener of deviceListeners) listener();
  };
  const written = async () => {
    await h.collector.flush();
    return h;
  };
  return {
    ...h,
    launches,
    tell,
    network,
    named,
    written,
    told: () => told,
    yearsTold: () => yearsTold,
  };
}

describe("the launches", () => {
  it("count each launch by where it came from, and by the shelf it came from", async () => {
    const l = await launching([30]);
    l.launches.cardLaunched(10, "couch");
    l.tell("start", 10);
    l.launches.cardLaunched(20, undefined, true);
    l.tell("start", 30);
    l.tell("start", 40);
    l.launches.searched(50);
    await l.env.advance(59_000);
    l.launches.cardLaunched(50);
    await l.written();
    expect(await valuesOf(l.data, LAUNCHES, "source:card")).toEqual({ 10: 1 });
    expect(await valuesOf(l.data, LAUNCHES, "source:surprise")).toEqual({ 20: 1 });
    expect(await valuesOf(l.data, LAUNCHES, "source:recents")).toEqual({ 30: 1 });
    expect(await valuesOf(l.data, LAUNCHES, "source:elsewhere")).toEqual({ 40: 1 });
    expect(await valuesOf(l.data, LAUNCHES, "source:search")).toEqual({ 50: 1 });
    expect(await valuesOf(l.data, LAUNCHES, "shelf:couch")).toEqual({ 10: 1 });
    expect(l.named.sort()).toEqual([10, 20, 30, 40, 50]);
  });

  it("keep each game's first launch once, with where it came from", async () => {
    const l = await launching();
    l.launches.cardLaunched(10);
    await l.env.advance(1_000);
    l.launches.cardLaunched(10);
    await l.written();
    expect(await valuesOf(l.data, DISCOVERY, "first")).toEqual({ 10: NOW });
    expect(await valuesOf(l.data, DISCOVERY, "first:card")).toEqual({ 10: 1 });
  });

  it("keep a run of ten minutes with the network down throughout, and not one it came back in", async () => {
    const l = await launching();
    l.network(false);
    l.tell("start", 10);
    l.tell("start", 20);
    await l.env.advance(OFFLINE_MS / 2);
    l.tell("stop", 20);
    await l.env.advance(OFFLINE_MS / 2);
    l.tell("stop", 10);
    l.tell("start", 30);
    l.network(true);
    l.network(false);
    await l.env.advance(OFFLINE_MS);
    l.tell("stop", 30);
    await l.written();
    expect(Object.keys(await valuesOf(l.data, DISCOVERY, "offline"))).toEqual(["10"]);
  });

  it("hold the games run without a network, as recorded and as read again", async () => {
    const l = await launching();
    l.tell("start", 20);
    l.tell("stop", 20);
    l.network(false);
    l.tell("start", 10);
    await l.env.advance(OFFLINE_MS);
    const before = l.told();
    l.tell("stop", 10);
    expect([...l.launches.offline()]).toEqual([10]);
    expect(l.told()).toBe(before + 1);
    await l.written();
    const again = await launching([], l);
    expect([...again.launches.offline()]).toEqual([10]);
    expect(again.told()).toBe(1);
  });

  it("hold the years each game was launched in, as launched and as read again", async () => {
    const l = await launching();
    expect(l.launches.years(10)).toEqual([]);
    l.tell("start", 10);
    l.tell("start", 20);
    const told = l.yearsTold();
    l.tell("start", 20);
    expect(l.yearsTold()).toBe(told);
    await l.env.advance(31 * 86_400_000);
    l.tell("start", 10);
    expect(l.yearsTold()).toBe(told + 1);
    expect(l.launches.years(10)).toEqual(["2026", "2027"]);
    await l.written();
    const again = await launching([], l);
    expect(again.launches.years(10)).toEqual(["2026", "2027"]);
    expect(again.launches.years(20)).toEqual(["2026"]);
    expect(again.launches.years(30)).toEqual([]);
    expect(again.yearsTold()).toBe(1);
  });
});
