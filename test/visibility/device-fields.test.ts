// The place hears the official device fields the judged rules and the shelves on show read, so it
// measures the frame rate, the performance counters, Bluetooth and headphones only while asked.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { DocumentSource } from "../../src/public-api/reads";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { judgedTrees } from "../../src/visibility/judged";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";

const rules = (kind: string) => ({ mode: "any", rules: [{ kind }] });
const FRAMES = {
  id: "a",
  enabled: true,
  source: { type: "tab", tab: "all" },
  visibility: rules("lowFrameBudget"),
};
const HIDDEN = { id: "b", enabled: true, hidden: true, visibility: rules("bluetoothConnected") };
const BATTERY = { id: "m", enabled: true, mode: "low_battery_mode", limit: 10 };

function documentOf(extra: Doc): DocumentSource & { set(next: Doc): void } {
  let doc = { ...migrate(defaultSettings()), ...extra } as Doc;
  const listeners = new Set<() => void>();
  return {
    current: () => doc as never,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      doc = { ...doc, ...next };
      for (const l of [...listeners]) l();
    },
  };
}

function start(withMember = true) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const told: string[][] = [];
  const device = {
    read: () => ({}),
    subscribe: () => () => {},
    ...(withMember ? { fieldsInUse: (fields: readonly string[]) => told.push([...fields]) } : {}),
  };
  const document = documentOf({
    enabled: true,
    smartShelvesEnabled: true,
    shelves: [FRAMES, HIDDEN],
    smartShelves: [BATTERY],
    profiles: [{ id: "p", name: "Travel", trigger: rules("headphonesConnected") }],
  });
  const core = activate({
    host: fakeHost(),
    environment: { ...env, device },
    library: fakeLibrary([{ appId: 1, name: "Amber Coast", kind: "game" }]),
    document,
    journal: { records: [], next: 1 },
  });
  const settle = async () => {
    for (let turn = 0; turn < 20; turn++) await env.advance(0);
  };
  return { core, document, told, settle };
}

describe("the device fields in use", () => {
  it("tells what the judged rules and the shelves on show read, sorted, once per change", async () => {
    const { core, document, told, settle } = start();
    await settle();
    expect(told.at(-1)).toEqual(["device.framesPerSecond"]);
    const stop = core.live.subscribe("m", () => {});
    await settle();
    expect(told.at(-1)).toEqual([
      "device.batteryLevel",
      "device.charging",
      "device.framesPerSecond",
    ]);
    document.set({ profileTriggersEnabled: true });
    await settle();
    expect(told.at(-1)).toEqual([
      "device.batteryLevel",
      "device.charging",
      "device.framesPerSecond",
      "device.headphones",
    ]);
    const count = told.length;
    document.set({ profileTriggersEnabled: true });
    expect(told).toHaveLength(count);
    stop();
    await settle();
    expect(told.at(-1)).toEqual(["device.framesPerSecond", "device.headphones"]);
    document.set({ shelves: [HIDDEN] });
    expect(told.at(-1)).toEqual(["device.headphones"]);
    await core.teardown();
    expect(told.at(-1)).toEqual([]);
    for (const set of told) expect(set).toEqual([...set].sort());
  });

  it("tells nothing to a place without the member", async () => {
    const { core, told, settle } = start(false);
    await settle();
    await core.teardown();
    expect(told).toEqual([]);
  });

  it("judges a shelf's rules only while the Home weighs it, and collapse only with its option", () => {
    const shelf = {
      id: "s",
      enabled: true,
      autoPin: rules("charging"),
      autoCollapse: rules("offline"),
    };
    const kinds = (doc: Doc) =>
      judgedTrees(doc).flatMap((tree) =>
        ((tree as { rules?: { kind: string }[] } | undefined)?.rules ?? []).map((r) => r.kind),
      );
    expect(kinds({ enabled: true, shelves: [shelf] })).toEqual(["charging"]);
    expect(kinds({ enabled: true, autoCollapseEnabled: true, shelves: [shelf] })).toEqual([
      "charging",
      "offline",
    ]);
    expect(kinds({ enabled: false, shelves: [shelf] })).toEqual([]);
    expect(kinds({ enabled: true, smartShelves: [shelf] })).toEqual([]);
    expect(
      kinds({
        profileTriggersEnabled: true,
        factoryProfileTrigger: rules("battery"),
        profiles: [],
      }),
    ).toEqual(["battery"]);
  });
});
