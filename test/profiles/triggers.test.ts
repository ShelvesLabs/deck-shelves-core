import { describe, expect, it } from "vitest";
import { FACTORY_PROFILE_NAME } from "../../src/profiles/profiles";
import {
  BASELINE_KEY,
  profileTriggers,
  resolveTriggered,
  type Trigger,
  type TriggerNotice,
  type TriggerRule,
  type TriggerRules,
  triggerMatches,
} from "../../src/profiles/triggers";
import type { SettingsDocument } from "../../src/settings/model";
import { FIXTURE_TAG } from "../../src/settings/store";
import type { DeviceReadings } from "../../src/ports";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fixture } from "../support/reference";
import { liveRules } from "../support/rules";
import type { Doc } from "../../src/settings/values";

// A fake of the rules over readings that are true, false, or null before they arrive; a kind
// without one has no reading.
const CONTEXT_KINDS = ["externalDisplay", "charging"];

function contextRules(context: Record<string, boolean | null>): TriggerRules & { change(): void } {
  const listeners = new Set<() => void>();
  const value = (rule: TriggerRule) => {
    const reading = context[String(rule.kind)] === true;
    return rule.not ? !reading : reading;
  };
  return {
    matches(t) {
      const rules = t.rules ?? [];
      const judged = rules.filter(
        (r) =>
          CONTEXT_KINDS.includes(String(r.kind)) && typeof context[String(r.kind)] === "boolean",
      );
      if (judged.length === 0 || (t.mode === "all" && judged.length !== rules.length)) return false;
      return t.mode === "all" ? judged.every(value) : judged.some(value);
    },
    nextFlip: () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change() {
      for (const listener of listeners) listener();
    },
  };
}

// What each kind's reading in the reference's context stands for on the device.
function readingsOf(context: Record<string, boolean | null>): DeviceReadings {
  const out: Record<string, unknown> = {};
  if (typeof context.charging === "boolean") out.charging = context.charging;
  if (typeof context.externalDisplay === "boolean") out.externalDisplay = context.externalDisplay;
  if (typeof context.gameRunning === "boolean") out.gameRunning = context.gameRunning;
  if (typeof context.highCpu === "boolean")
    Object.assign(out, { performanceRead: true, cpuPercent: context.highCpu ? 90 : 10 });
  if (typeof context.controllerConnected === "boolean")
    out.externalController = context.controllerConnected;
  return out;
}

describe("triggers of the 3.4.2 reference", () => {
  const inputs = fixture<{
    cases: {
      id: string;
      context: Record<string, boolean | null>;
      profiles: { name: string; trigger: Trigger }[];
    }[];
  }>("inputs/triggers.json");
  const results = fixture<
    { id: string; each: Doc[]; resolved: string | null; nextClockFlip: string | null }[]
  >("results/profiles/triggers.json");
  const now = Date.parse("2026-10-15T15:00:00Z");

  it.each(inputs.cases)("judges $id as the release does, through the official rules", async (c) => {
    const expected = results.find((r) => r.id === c.id);
    const { triggers } = await liveRules(readingsOf(c.context), { now });
    expect(
      c.profiles.map((p) => ({ name: p.name, matches: triggerMatches(p.trigger, triggers, now) })),
    ).toEqual(expected?.each);
    expect(resolveTriggered(c.profiles as never, triggers, now) ?? null).toBe(expected?.resolved);
    const flips = c.profiles
      .filter((p) => (p.trigger?.rules ?? []).length > 0)
      .map((p) => triggers.nextFlip(p.trigger, now))
      .filter((at): at is number => at !== undefined);
    const next = flips.length ? new Date(Math.min(...flips)).toISOString() : null;
    expect(next).toBe(expected?.nextClockFlip);
  });
});

const profile = (name: string, fields: Doc, trigger?: Doc, linkShelves = false) => ({
  id: `prof_${name.toLowerCase()}`,
  name,
  createdAt: "2026-01-01T00:00:00.000Z",
  snapshot: fields,
  ...(trigger ? { trigger } : {}),
  ...(linkShelves ? { linkShelves: true } : {}),
});

function harness(
  doc: Doc,
  context: Record<string, boolean | null>,
  stored?: unknown,
  fixtureBuild = false,
) {
  let shown: SettingsDocument = doc;
  const listeners = new Set<(d: SettingsDocument) => void>();
  const saves: { doc: Doc; snapshot?: string }[] = [];
  let requested: string | undefined;
  const store = {
    current: () => shown,
    async save(next: SettingsDocument) {
      saves.push(requested ? { doc: next, snapshot: requested } : { doc: next });
      requested = undefined;
      shown = next;
      for (const listener of Array.from(listeners)) listener(next);
      return true;
    },
    requestSnapshot(kind: string) {
      requested = kind;
    },
    subscribe(listener: (d: SettingsDocument) => void) {
      listeners.add(listener);
      listener(shown);
      return () => listeners.delete(listener);
    },
    edit(fields: Doc) {
      store.replace({ ...shown, ...fields });
    },
    replace(next: Doc) {
      shown = next;
      for (const listener of Array.from(listeners)) listener(shown);
    },
  };
  const rules = contextRules(context);
  const storage = memoryStorage(stored === undefined ? {} : { [BASELINE_KEY]: stored });
  const notices: TriggerNotice[] = [];
  const environment = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const triggers = profileTriggers({
    store,
    rules,
    environment,
    storage,
    notify: (n) => notices.push(n),
    fixtureBuild,
    fixtureTag: FIXTURE_TAG,
  });
  const set = (kind: string, value: boolean) => {
    context[kind] = value;
    rules.change();
  };
  return { triggers, store, saves, notices, storage, set, shown: () => shown as Doc, environment };
}

const docked = profile(
  "Docked",
  { globalLogoSize: 180, hideRecents: true },
  { mode: "all", rules: [{ kind: "externalDisplay" }] },
);
const base = {
  enabled: true,
  globalLogoSize: 100,
  hideRecents: false,
  profileTriggersEnabled: true,
  devModeEnabled: true,
  shelves: [{ id: "s1", title: "One" }],
  profiles: [docked],
};

// A new start over the document and the stored copy the last one left.
async function startedAgain(before: ReturnType<typeof harness>, readings: Record<string, boolean>) {
  before.triggers.stop();
  // The file keeps no field without a value.
  const doc = JSON.parse(JSON.stringify(before.shown()));
  const next = harness(doc, readings, before.storage.entries.get(BASELINE_KEY));
  await next.triggers.start();
  return next;
}

describe("the triggers at work", () => {
  it("keeps the settings from before, applies the profile and tells of the switch", async () => {
    const h = harness({ ...base }, { externalDisplay: false });
    await h.triggers.start();
    expect(h.saves).toEqual([]);
    h.set("externalDisplay", true);
    const applied = h.shown();
    expect(applied).toMatchObject({
      globalLogoSize: 180,
      hideRecents: true,
      activeProfileName: "Docked",
      devModeEnabled: true,
      profileTriggersEnabled: true,
    });
    expect(applied.shelves).toEqual(base.shelves);
    expect(h.saves[0]?.snapshot).toBe("profile");
    expect(h.notices).toEqual([{ kind: "switched", name: "Docked" }]);
    expect(((h.storage.entries.get(BASELINE_KEY) as Doc).settings as Doc).globalLogoSize).toBe(100);
  });

  it("gives back the settings from before with the user's edit, without a snapshot", async () => {
    const h = harness({ ...base }, { externalDisplay: true });
    await h.triggers.start();
    h.store.edit({ hideRecents: false });
    h.set("externalDisplay", false);
    const back = h.shown();
    expect(back).toMatchObject({ globalLogoSize: 100, hideRecents: false });
    expect(back.activeProfileName).toBeUndefined();
    expect(h.saves.at(-1)?.snapshot).toBeUndefined();
    expect(h.notices.at(-1)).toEqual({ kind: "deactivated", name: "Docked" });
    expect(h.storage.entries.has(BASELINE_KEY)).toBe(false);
  });

  it("lays the user's edits over the copy when another profile takes over", async () => {
    const charging = profile(
      "Charging",
      { globalLogoSize: 120 },
      { mode: "any", rules: [{ kind: "charging" }] },
    );
    const h = harness(
      { ...base, profiles: [docked, charging] },
      { externalDisplay: true, charging: false },
    );
    await h.triggers.start();
    h.store.edit({ devModeEnabled: false, enabled: false });
    h.set("externalDisplay", false);
    h.set("charging", true);
    expect(h.shown()).toMatchObject({ globalLogoSize: 120, activeProfileName: "Charging" });
    h.set("charging", false);
    expect(h.shown()).toMatchObject({ globalLogoSize: 100, enabled: false });
  });

  it("applies the Default profile keeping the shelves, under its stored name", async () => {
    const h = harness(
      {
        ...base,
        profiles: [],
        factoryProfileTrigger: { mode: "any", rules: [{ kind: "charging" }] },
      },
      { charging: true },
    );
    await h.triggers.start();
    expect(h.shown()).toMatchObject({
      enabled: true,
      activeProfileName: FACTORY_PROFILE_NAME,
      devModeEnabled: true,
    });
    expect(h.shown().shelves).toEqual(base.shelves);
    expect(h.shown().globalLogoSize).not.toBe(100);
  });

  it("reuses the stored copy at the first take-over after a start", async () => {
    const stored = {
      name: "Docked",
      settings: { ...base, globalLogoSize: 90 },
      applied: { ...base, globalLogoSize: 180, hideRecents: true, activeProfileName: "Docked" },
    };
    const live = { ...base, globalLogoSize: 180, hideRecents: false, activeProfileName: "Docked" };
    const h = harness(live, { externalDisplay: true }, stored);
    await h.triggers.start();
    expect(h.shown()).toMatchObject({ globalLogoSize: 180, hideRecents: false });
    h.set("externalDisplay", false);
    expect(h.shown()).toMatchObject({ globalLogoSize: 90, hideRecents: false });
  });

  it("keeps the user's edits over the held profile through every later start", async () => {
    const linked = { ...docked, snapshot: { ...docked.snapshot, shelves: [] }, linkShelves: true };
    const h = harness({ ...base, profiles: [linked] }, { externalDisplay: true });
    await h.triggers.start();
    const edits = { hideRecents: false, shelves: [{ id: "s2", title: "Two" }] };
    h.store.edit(edits);
    const first = await startedAgain(h, { externalDisplay: true });
    const second = await startedAgain(first, { externalDisplay: true });
    const third = await startedAgain(second, { externalDisplay: true });
    expect(third.shown()).toMatchObject({ globalLogoSize: 180, ...edits });
    expect([...first.saves, ...second.saves, ...third.saves]).toEqual([]);
    third.set("externalDisplay", false);
    expect(third.shown()).toMatchObject({ globalLogoSize: 100, ...edits });
  });

  it("keeps the edits over the Default profile through every later start", async () => {
    const trigger = { mode: "any", rules: [{ kind: "charging" }] };
    const h = harness({ ...base, factoryProfileTrigger: trigger }, { charging: true });
    await h.triggers.start();
    h.store.edit({ globalLogoSize: 130 });
    const first = await startedAgain(h, { charging: true });
    const second = await startedAgain(first, { charging: true });
    expect(second.shown().globalLogoSize).toBe(130);
  });

  it("takes the last value of a field edited again between starts", async () => {
    const h = harness({ ...base }, { externalDisplay: true });
    await h.triggers.start();
    h.store.edit({ hideRecents: false });
    const first = await startedAgain(h, { externalDisplay: true });
    first.store.edit({ hideRecents: true });
    const second = await startedAgain(first, { externalDisplay: true });
    expect(second.shown().hideRecents).toBe(true);
    second.set("externalDisplay", false);
    expect(second.shown().hideRecents).toBe(true);
  });

  describe("a field the profile holds and the user clears", () => {
    const quiet = { notificationsDisabledAreas: ["sync"] };
    const silent = { ...docked, snapshot: { ...docked.snapshot, ...quiet } };
    const before = { ...base, profiles: [silent], notificationsDisabledAreas: ["updates"] };

    it("stays cleared through every later start and when the trigger lets go", async () => {
      const h = harness(before, { externalDisplay: true });
      await h.triggers.start();
      expect(h.shown()).toMatchObject(quiet);
      h.store.edit({ notificationsDisabledAreas: undefined });
      const first = await startedAgain(h, { externalDisplay: true });
      expect(first.shown().notificationsDisabledAreas).toBeUndefined();
      const second = await startedAgain(first, { externalDisplay: true });
      expect(second.shown().notificationsDisabledAreas).toBeUndefined();
      expect([...first.saves, ...second.saves]).toEqual([]);
      second.set("externalDisplay", false);
      expect(second.shown().notificationsDisabledAreas).toBeUndefined();
    });

    it("stays cleared when it was changed before, across a start", async () => {
      const h = harness(before, { externalDisplay: true });
      await h.triggers.start();
      h.store.edit({ notificationsDisabledAreas: ["online"] });
      const first = await startedAgain(h, { externalDisplay: true });
      first.store.edit({ notificationsDisabledAreas: undefined });
      const second = await startedAgain(first, { externalDisplay: true });
      expect(second.shown().notificationsDisabledAreas).toBeUndefined();
      second.set("externalDisplay", false);
      expect(second.shown().notificationsDisabledAreas).toBeUndefined();
    });

    it("stays cleared when the trigger lets go without a start in between", async () => {
      const h = harness(before, { externalDisplay: true });
      await h.triggers.start();
      const { notificationsDisabledAreas: _cleared, ...rest } = h.shown();
      h.store.replace(rest);
      h.set("externalDisplay", false);
      expect(h.shown().globalLogoSize).toBe(100);
      expect(h.shown().notificationsDisabledAreas).toBeUndefined();
    });
  });

  it("applies the profile over a stored list that is no list", async () => {
    const stored = { name: "Docked", settings: base, applied: base, edited: { 0: "hideRecents" } };
    const live = { ...base, activeProfileName: "Docked" };
    const h = harness(live, { externalDisplay: true }, stored);
    await h.triggers.start();
    expect(h.shown().globalLogoSize).toBe(180);
  });

  it("lays no edit made under one profile over the next one", async () => {
    const rules = [{ kind: "charging" }];
    const charging = profile("Charging", { hideRecents: true }, { mode: "any", rules });
    const profiles = [docked, charging];
    const h = harness({ ...base, profiles }, { externalDisplay: true, charging: true });
    await h.triggers.start();
    h.store.edit({ hideRecents: false });
    const first = await startedAgain(h, { externalDisplay: true, charging: true });
    first.set("externalDisplay", false);
    expect(first.shown()).toMatchObject({ activeProfileName: "Charging", hideRecents: true });
    const second = await startedAgain(first, { externalDisplay: false, charging: true });
    expect(second.shown().hideRecents).toBe(true);
  });

  it("ignores a stored copy a fixture build left, and a fixture build stores nothing", async () => {
    const stored = {
      name: "Docked",
      settings: { ...base, globalLogoSize: 90, [FIXTURE_TAG]: true },
      applied: null,
    };
    const normal = harness(
      { ...base, activeProfileName: "Docked" },
      { externalDisplay: true },
      stored,
    );
    await normal.triggers.start();
    normal.set("externalDisplay", false);
    expect(normal.shown().globalLogoSize).toBe(100);
    const fixtureBuild = harness({ ...base }, { externalDisplay: true }, undefined, true);
    await fixtureBuild.triggers.start();
    expect(fixtureBuild.storage.calls.filter((c) => !c.startsWith("read"))).toEqual([]);
  });

  it("gives back when the master toggle turns off", async () => {
    const h = harness({ ...base }, { externalDisplay: true });
    await h.triggers.start();
    h.store.edit({ profileTriggersEnabled: false });
    expect(h.shown()).toMatchObject({ globalLogoSize: 100, profileTriggersEnabled: false });
  });

  it("names the profile a trigger holds while they run", async () => {
    const h = harness({ ...base }, { externalDisplay: false });
    expect(h.triggers.held()).toBeUndefined();
    await h.triggers.start();
    expect(h.triggers.held()).toBeUndefined();
    h.set("externalDisplay", true);
    expect(h.triggers.held()).toBe("Docked");
    h.triggers.stop();
    expect(h.triggers.held()).toBeUndefined();
  });

  it("stops without giving back and starts fresh", async () => {
    const h = harness({ ...base }, { externalDisplay: true });
    await h.triggers.start();
    const saves = h.saves.length;
    h.triggers.stop();
    h.set("externalDisplay", false);
    expect(h.saves).toHaveLength(saves);
    expect(h.environment.pending).toBe(0);
  });
});
