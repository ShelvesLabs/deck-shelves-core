// Whether the edition's own tab is asked for, over a whole start: the option the backend's file
// holds, the local copy when the file does not come, and the copy that holds the tab.
import { describe, expect, it } from "vitest";
import { sharedCoexistence } from "../../src/coexistence/shared";
import type { CopyState } from "../../src/ports";
import { parseSettings } from "../../src/settings/model";
import { CACHE_KEY } from "../../src/settings/store";
import { startCore } from "../../src/start";
import { memoryStorage, scriptedBackend } from "../support/fakes";
import { fakeHost } from "../support/host";
import { FILE, kit, THURSDAY_3PM } from "../support/kit";

const withTab = (on: boolean) => parseSettings({ ...FILE, ownQamTabEnabled: on }).document;
const answer = (on: boolean) => ({ ok: true, state: withTab(on), rev: 1 });
const never = () => new Promise<never>(() => {});
const ACTING: CopyState = {
  edition: "other",
  version: "3.5.0",
  acts: true,
  state: "active",
  since: THURSDAY_3PM - 1,
};

type Kit = ReturnType<typeof kit>;

// A start whose local copy has the option on, over a backend that reads the file as told.
function startedOver(file: (env: Kit["env"]) => unknown, registry: object = {}) {
  const k = kit();
  const backend = scriptedBackend({
    get_settings: () => file(k.env),
    set_settings: () => true,
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    earlier_import_marker: () => undefined,
    was_settings_recovered: () => false,
  });
  const storage = memoryStorage({ [CACHE_KEY]: withTab(true) });
  const start = startCore(
    { ...k.bindings, backend, storage, coexistence: sharedCoexistence(registry) },
    { host: fakeHost(), edition: "own", pluginVersion: "3.5.0" },
  );
  const tab = start.ownTab;
  const read = () => `${tab.known() ? "known" : "unknown"}, ${tab.asked() ? "asked" : "not asked"}`;
  const told: string[] = [];
  tab.subscribe(() => told.push(read()));
  return { env: k.env, start, read, told };
}

const after = (env: Kit["env"], ms: number, value: unknown) =>
  new Promise((resolve) => env.timers.set(ms, () => resolve(value)));

describe("the own tab's request", () => {
  it("is not asked while unknown, nor once the file says the option is off", async () => {
    const s = startedOver((env) => after(env, 3_000, answer(false)));
    await s.env.advance(2_999);
    expect(s.read()).toBe("unknown, not asked");
    expect(s.told).toEqual([]);
    await s.env.advance(1);
    expect(s.read()).toBe("known, not asked");
    await s.env.advance(10_000);
    expect(s.told).toEqual(["known, not asked"]);
    await s.start.teardown();
  });

  it("is asked as soon as the file says the option is on", async () => {
    const s = startedOver(() => answer(true));
    await s.env.advance(0);
    await s.env.advance(10_000);
    expect(s.told).toEqual(["known, asked"]);
    await s.start.teardown();
  });

  it("goes by the local copy 10 s after a start whose backend never answers", async () => {
    const s = startedOver(never);
    await s.env.advance(9_999);
    expect(s.read()).toBe("unknown, not asked");
    await s.env.advance(1);
    expect(s.read()).toBe("known, asked");
    expect(s.told).toEqual(["known, asked"]);
    await s.start.teardown();
  });

  it("is not asked of a copy that stands by, and asked once it acts", async () => {
    const registry = {};
    const leave = sharedCoexistence(registry).publish(ACTING);
    const s = startedOver(() => answer(true), registry);
    await s.env.advance(10_000);
    expect(s.told).toEqual(["known, not asked"]);
    leave();
    await s.env.advance(0);
    expect(s.told).toEqual(["known, not asked", "known, asked"]);
    await s.start.teardown();
  });

  it("follows the option as the user switches it, each change told once", async () => {
    const s = startedOver(() => answer(true));
    await s.env.advance(0);
    const store = s.start.features?.store;
    await store?.save({ ...withTab(false), shelves: [] });
    await store?.save({ ...withTab(false), shelves: [], enabled: false });
    await store?.save(withTab(true));
    expect(s.told).toEqual(["known, asked", "known, not asked", "known, asked"]);
    await s.start.teardown();
  });

  it("stops telling at the teardown, and is not asked after it", async () => {
    const s = startedOver(never);
    await s.start.teardown();
    await s.env.advance(10_000);
    expect(s.told).toEqual([]);
    expect(s.start.ownTab.asked()).toBe(false);
  });

  it("keeps telling the others when a listener throws", async () => {
    const s = startedOver(() => answer(true));
    const heard: string[] = [];
    s.start.ownTab.subscribe(() => {
      throw new Error("a listener of the edition");
    });
    const stop = s.start.ownTab.subscribe(() => heard.push(s.read()));
    await s.env.advance(0);
    stop();
    await s.start.features?.store.save(withTab(false));
    expect(heard).toEqual(["known, asked"]);
    await s.start.teardown();
  });

  it("is never known, nor asked, at a start without the user's state", () => {
    const { ownTab } = startCore({}, { host: fakeHost() });
    expect([ownTab.known(), ownTab.asked()]).toEqual([false, false]);
    expect(ownTab.subscribe(() => {})()).toBeUndefined();
  });
});
