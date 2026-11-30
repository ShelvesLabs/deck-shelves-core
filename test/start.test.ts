// The whole start over the kit's fakes: every part of the user's state composed in order, used,
// and torn down with nothing left running.
import type { Result } from "@shelveslabs/resolver";
import { describe, expect, it } from "vitest";
import { startCore } from "../src/start";
import { fakeHost } from "./support/host";
import { FILE, kit, started, THURSDAY_3PM } from "./support/kit";
import { settled } from "./support/settle";

type Doc = Record<string, any>;

describe("the whole start", () => {
  it("starts the user's state in order and uses it through one document", async () => {
    const s = await started();
    const { features } = s;
    const lists = await features.gameLists;
    // The earlier line's pinned games reached the lists, the newest first as its source showed them.
    expect(lists.list("pinned_games")).toEqual([10, 30]);
    // The account settled before the sync looked at the cloud.
    expect(features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    // The Home shows the smart shelf in its hours and turns at five.
    expect([...features.home.smartShown()]).toEqual(["office"]);
    expect(features.home.order().map((r) => r.id)).toEqual(["office", "installed"]);
    // A trigger on the rules: charging applies the profile.
    await s.setReadings({ charging: true });
    await settled(s.env, Promise.resolve());
    expect(features.store.current()?.activeProfileName).toBe("Charging");
    expect(features.store.current()?.hideRecents).toBe(true);
    await s.setReadings({ charging: false });
    expect(features.store.current()?.activeProfileName).toBeUndefined();
    // A command reaches the live shelf as its event.
    const results: Result[] = [];
    s.activation.live.subscribe("installed", (r) => results.push(r));
    await s.env.advance(0);
    expect(results.at(-1)?.ids).toEqual([10, 30]);
    await features.commands.change("installed", {
      source: { type: "filter", filter: { condition: { filter: "installed", negate: true } } },
    });
    await s.env.advance(0);
    expect(results.at(-1)?.ids).toEqual([20]);
    // The panel's notice follows the mount failures and the last update check.
    expect(features.notice.current()).toBeUndefined();
    features.mounts.report("home", true);
    expect([features.notice.current(), features.notice.marked()]).toEqual(["error", true]);
    features.mounts.report("home", false);
    features.updates.remember({
      hasUpdate: true,
      currentVersion: "3.5.0",
      latestVersion: "3.5.1",
      releaseUrl: null,
      checkedAt: THURSDAY_3PM,
    });
    expect(features.notice.current()).toBe("update");
    // The hour turns the smart shelf off.
    await s.env.advance(2 * 3_600_000);
    expect([...features.home.smartShown()]).toEqual([]);

    await s.start.teardown();
    expect(s.env.pending).toBe(0);
    expect(s.listening()).toBe(0);
    expect(s.activation.registry.owned("core")).toEqual([]);
    expect(await features.store.save(FILE)).toBe(false);
  });

  it("gives the lists and runs the triggers before the account settles", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    const features = start.features;
    if (!features) throw new Error("no features");
    const lists = await settled(k.env, features.gameLists);
    // The account needs two equal readings 5 s apart; nothing below waited for it.
    expect(features.accounts.currentKey()).toBeUndefined();
    expect(lists.list("pinned_games")).toEqual([10, 30]);
    expect(await lists.pin(20)).toBe("changed");
    await k.setReadings({ charging: true });
    await k.env.advance(0);
    expect(features.store.current()?.activeProfileName).toBe("Charging");
    expect(features.accounts.currentKey()).toBeUndefined();
    await settled(k.env, features.started, 1_000);
    expect(features.accounts.currentKey()).toMatch(/^[0-9a-f]{16}$/);
    await start.teardown();
    expect(k.env.pending).toBe(0);
  });

  it("keeps the account read at the start when another signs in, and drops the old account's results", async () => {
    const s = await started();
    const key = s.features.accounts.currentKey();
    const results: Result[] = [];
    s.activation.live.subscribe("installed", (r) => results.push(r));
    await s.env.advance(0);
    const before = results.length;
    s.switchAccount("76561190000000002");
    await s.env.advance(0);
    expect(s.features.accounts.currentKey()).toBe(key);
    expect(results.length).toBeGreaterThan(before);
    expect(results.at(-1)?.ids).toEqual([10, 30]);
    await s.start.teardown();
    expect(s.env.pending).toBe(0);
    expect(s.listening()).toBe(0);
  });

  it("exports and resets this line's records, keeping the account's, the device id and the earlier marks", async () => {
    const s = await started();
    const storage = s.bindings.storage;
    const key = s.features.accounts.currentKey();
    await storage.write("smart-answers-v1", []);
    await storage.write("trigger-baseline-v1", { name: "x", settings: {} });
    await storage.write(`play-history-v1:${key}`, [10]);
    s.features.mounts.report("recents", true);
    expect(await s.features.exportAndReset("/full/disk.json")).toBe(false);
    expect(storage.entries.has("smart-answers-v1")).toBe(true);
    expect(await s.features.exportAndReset("/home/user/Downloads/all.json")).toBe(true);
    // The save after the reset writes the cache and its result again, as the 3.x reset did.
    expect([...storage.entries.keys()].sort()).toEqual([
      "account-v1",
      "device-id-v1",
      "earlier-import-v1",
      "settings-cache-v1",
      "settings-last-save-ok",
    ]);
    const doc = s.features.store.current() as Doc;
    expect(doc.shelves).toEqual([]);
    expect(doc.showcasePanCards).toBe(false);
    expect(doc.accountSettings).toEqual((FILE as Doc).accountSettings);
    expect(s.features.notice.current()).toBeUndefined();
    await s.start.teardown();
  });

  it("starts only the domain without a backend", async () => {
    const k = kit();
    const start = startCore({ ...k.bindings, backend: undefined }, { host: fakeHost() });
    expect(start.activation).toBeDefined();
    expect(start.features).toBeUndefined();
    await start.teardown();
    expect(k.env.pending).toBe(0);
  });
});
