import { describe, expect, it } from "vitest";
import type { AlertDraft } from "../../src/alerts/commands";
import { RECORDS_KEY } from "../../src/alerts/records";
import type { AlertToast } from "../../src/alerts/telling";
import type { Doc } from "../../src/settings/values";
import { startCore } from "../../src/start";
import { fakeHost } from "../support/host";
import { FILE, kit } from "../support/kit";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const MINUTE = 60_000;

const draft = (more: Partial<AlertDraft> = {}): AlertDraft => ({
  name: "",
  target: { kind: "shelf", id: "weekend" },
  leaving: false,
  enabled: true,
  ...more,
});

// A shelf on a collection whose games the test moves.
async function withAlert(more: Partial<AlertDraft> = {}, fixtureBuild = false, ports: Doc = {}) {
  const k = kit();
  const lists = [{ id: "c1", name: "Weekend", appIds: [10, 30] }];
  const library = fakeLibrary(k.bindings.library.apps().slice(), { collections: lists });
  k.bindings.library = library;
  const weekend = {
    id: "weekend",
    title: "Weekend",
    enabled: true,
    source: { type: "collection", collectionId: "c1" },
  };
  k.written.push({ ...FILE, shelves: [weekend] });
  const start = startCore({ ...k.bindings, ...ports }, { host: fakeHost(), fixtureBuild });
  const features = start.features;
  if (!features) throw new Error("no features");
  await settled(k.env, features.started, 1_000);
  const toasts: AlertToast[] = [];
  features.subscribeNotices((n) => {
    if (n.area === "alerts") toasts.push(n.notice);
  });
  const id = (await features.alertCommands.create(draft(more))) as string;
  await k.env.advance(0);
  return {
    ...k,
    features,
    toasts,
    id,
    state: () => features.alerts.states().get(id),
    library,
    move(appIds: number[]) {
      lists[0] = { id: "c1", name: "Weekend", appIds };
      library.change(appIds);
    },
  };
}

describe("alerts while the plugin runs", () => {
  it("work in a fixture build on records of their own, the user's left untouched", async () => {
    const s = await withAlert({}, true);
    expect(s.features.alerts.stopped()).toBeUndefined();
    await s.env.advance(2 * MINUTE);
    expect(s.state()).toMatchObject({ kind: "checked" });
    expect(s.bindings.storage.calls.filter((c) => c.endsWith(RECORDS_KEY))).toEqual([]);
  });

  it("start from the set after two minutes, then tell a game that enters", async () => {
    const s = await withAlert();
    expect(s.state()).toEqual({ kind: "waiting" });
    await s.env.advance(2 * MINUTE);
    expect(s.state()).toMatchObject({ kind: "checked" });
    expect(s.toasts).toEqual([]);
    s.move([10, 20, 30]);
    await s.env.advance(14 * MINUTE);
    expect(s.toasts).toEqual([]);
    await s.env.advance(MINUTE);
    expect(s.toasts).toEqual([
      { alert: s.id, name: "Weekend", entries: ["Bravo"], exits: [], more: 0 },
    ]);
    expect(s.features.alerts.history()).toMatchObject([
      { alert: s.id, kind: "entry", count: 1, games: [{ appId: 20, name: "Bravo" }] },
    ]);
  });

  it("tell a game that leaves only when asked, and check at once when asked", async () => {
    const s = await withAlert({ leaving: true });
    await s.env.advance(2 * MINUTE);
    s.move([30]);
    s.features.alerts.checkNow(s.id);
    await s.env.advance(0);
    expect(s.toasts).toMatchObject([{ entries: [], exits: ["Alpha"] }]);
  });

  it("tell a game gone from the library by the name its alert kept", async () => {
    const s = await withAlert({ leaving: true });
    await s.env.advance(2 * MINUTE);
    s.library.replace(s.library.apps().filter((a) => a.appId !== 10));
    s.move([30]);
    s.features.alerts.checkNow(s.id);
    await s.env.advance(0);
    expect(s.toasts).toMatchObject([{ entries: [], exits: ["Alpha"] }]);
  });

  it("keep the records per account in storage, outside the document, and stop on a switch", async () => {
    const s = await withAlert();
    await s.env.advance(2 * MINUTE);
    const stored = (await s.bindings.storage.read(RECORDS_KEY)) as Record<string, unknown>;
    expect(Object.keys(stored)).toHaveLength(1);
    expect(JSON.stringify(s.written.at(-1))).not.toContain("baseline");
    s.switchAccount("76561190000000002");
    await s.env.advance(1_000);
    expect(s.state()).toEqual({ kind: "stopped", reason: "account" });
  });

  type Running = Awaited<ReturnType<typeof withAlert>>;
  const turned = (field: "alertsEnabled" | "enabled") => ({
    stop: (s: Running) => s.features.preferences.set(field, false),
    back: (s: Running) => s.features.preferences.set(field, true),
  });
  it.each([
    ["switch", turned("alertsEnabled")],
    ["plugin", turned("enabled")],
    [
      "account",
      {
        stop: (s: Running) => s.switchAccount("76561190000000002"),
        back: (s: Running) => s.env.advance(10_000),
      },
    ],
  ] as const)(
    "go from stopped by the %s to checked, over the place's storage",
    async (reason, { stop, back }) => {
      const s = await withAlert();
      await stop(s);
      await s.env.advance(0);
      expect(s.state()).toEqual({ kind: "stopped", reason });
      await back(s);
      await s.env.advance(0);
      expect(s.state()).toEqual({ kind: "waiting" });
      await s.env.advance(2 * MINUTE);
      expect(s.state()).toMatchObject({ kind: "checked" });
      expect(await s.bindings.storage.read(RECORDS_KEY)).toBeDefined();
    },
  );

  it("say the device cannot keep their records where the place gives no storage", async () => {
    const s = await withAlert({}, false, { storage: undefined });
    await s.env.advance(2 * MINUTE);
    expect(s.state()).toEqual({ kind: "stopped", reason: "storage" });
  });

  it("stop while switched off, and check nothing", async () => {
    const s = await withAlert();
    await s.features.preferences.set("alertsEnabled", false);
    await s.env.advance(30 * MINUTE);
    expect(s.state()).toEqual({ kind: "stopped", reason: "switch" });
    expect(await s.bindings.storage.read(RECORDS_KEY)).toBeUndefined();
  });

  it("show an alert off, and one whose target is gone", async () => {
    const s = await withAlert({ enabled: false });
    expect(s.state()).toEqual({ kind: "off" });
    const gone = await s.features.alertCommands.create(
      draft({ name: "Gone", target: { kind: "shelf", id: "gone" } }),
    );
    expect(s.features.alerts.states().get(gone as string)).toEqual({ kind: "target_missing" });
  });

  it("go with the shelf they follow in the same save", async () => {
    const s = await withAlert();
    const saves = s.written.length;
    await s.features.commands.remove("weekend");
    expect(s.written.length).toBe(saves + 1);
    expect(s.written.at(-1)?.alerts).toEqual([]);
  });

  it("name an alert after its target and cut its name at 64", async () => {
    const s = await withAlert({ name: `  ${"x".repeat(80)}` });
    const names = () => ((s.features.store.current()?.alerts ?? []) as Doc[]).map((a) => a.name);
    expect(names()).toEqual(["x".repeat(64)]);
    await s.features.alertCommands.create(draft());
    expect(names()).toEqual(["x".repeat(64), "Weekend"]);
  });
});
