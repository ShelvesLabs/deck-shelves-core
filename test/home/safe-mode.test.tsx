// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BOOTS_KEY, boots } from "../../src/home/boots";
import type { StoragePort } from "../../src/ports";
import type { Doc } from "../../src/settings/values";
import { memoryStorage } from "../support/fakes";
import { byName, drawHome } from "../support/rows";

const home = (...shelves: Doc[]): Doc => ({ enabled: true, shelves });
const SAFE = {
  started: false,
  completed: false,
  boots: ["incomplete", "complete", "incomplete", "incomplete"],
  safeMode: true,
};

let open: { close(): Promise<void> }[] = [];
async function draw(fields: Doc, options: Parameters<typeof drawHome>[1] = {}) {
  const h = await drawHome(fields, options);
  open.push(h);
  return h;
}
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

/** A first activation since the client started, over this storage. */
const firstStart = (storage: StoragePort, more: Doc = {}) => ({
  ports: { storage, lifecycle: { activationId: "a1", newSession: true }, ...more },
});

function refusing(initial: Record<string, unknown>): StoragePort {
  const inner = memoryStorage(initial);
  return { ...inner, write: async () => Promise.reject(new Error("full")) };
}

function recentsPort() {
  const calls: string[] = [];
  return {
    calls,
    port: {
      claim() {
        calls.push("claim");
        return true as const;
      },
      holder: { current: () => "self", subscribe: () => () => {}, release() {} },
      provide() {
        calls.push("provide");
        return () => {};
      },
      statuses: () => () => {},
      requestRender: () => true,
    },
  };
}

describe("Safe Mode", () => {
  it("counts no boot for a first activation whose place never drew the area", async () => {
    const storage = memoryStorage();
    await draw(home(byName("a")), { noDraw: true, ...firstStart(storage) });
    const again = await draw(home(byName("a")), { noDraw: true, ...firstStart(storage) });
    expect(await storage.read(BOOTS_KEY)).toMatchObject({ boots: [], safeMode: false });
    expect(again.start.features?.safeMode.current()).toBe(false);
  });

  it("records an incomplete boot and the Home's failure when the area's content throws", async () => {
    const storage = memoryStorage();
    const h = await draw(home(byName("a")), { noDraw: true, ...firstStart(storage) });
    const area = h.areas()[0];
    await act(async () => {
      area?.content();
      area?.failed("Cannot read properties of undefined");
    });
    expect(await storage.read(BOOTS_KEY)).toMatchObject({ started: true, completed: false });
    expect(h.start.features?.mounts.failure("home")).toBe("Cannot read properties of undefined");
    await draw(home(byName("a")), { noDraw: true, ...firstStart(storage) });
    expect(await storage.read(BOOTS_KEY)).toMatchObject({ boots: ["incomplete"] });
  });

  it("stays on, notice and all, when the storage refuses the leave", async () => {
    const b = boots({
      storage: refusing({ [BOOTS_KEY]: SAFE }),
      newSession: true,
      placeAsks: false,
    });
    await b.ready;
    let heard = 0;
    b.subscribe(() => heard++);
    expect(await b.leave()).toBe(false);
    expect([b.safeMode(), b.fromBoots(), heard]).toEqual([true, true, 0]);
  });

  it("reads a record that does not parse as empty", async () => {
    const b = boots({
      storage: memoryStorage({ [BOOTS_KEY]: "{not json" }),
      newSession: true,
      placeAsks: false,
    });
    await b.ready;
    expect([b.safeMode(), b.marks(), b.held()]).toEqual([false, [], false]);
  });

  it("mounts the area in the same activation once the leave is written", async () => {
    const storage = memoryStorage({ [BOOTS_KEY]: SAFE });
    const recents = recentsPort();
    const h = await draw(
      {
        ...home(byName("a"), byName("b")),
        hideRecents: true,
        hideHomeTabs: true,
        recentsReplaceSource: true,
      },
      firstStart(storage, { recents: recents.port }),
    );
    const safeMode = h.start.features?.safeMode;
    expect([h.areas().length, h.hidden.size, recents.calls]).toEqual([0, 0, []]);
    storage.calls.length = 0;
    await act(async () => {
      expect(await safeMode?.leave()).toBe(true);
    });
    expect(storage.calls[0]).toBe(`write ${BOOTS_KEY}`);
    expect(h.areas()).toHaveLength(1);
    expect([...h.hidden]).toEqual(["tabs"]);
    expect(recents.calls).toContain("claim");
    expect(safeMode?.current()).toBe(false);
    await act(async () => {
      h.areas()[0]?.content();
    });
    h.start.features?.safeMode.completed();
    await h.flush();
    expect(await storage.read(BOOTS_KEY)).toMatchObject({
      started: true,
      completed: true,
      safeMode: false,
    });
  });

  it("clears the run state and nothing else, and keeps the place's Safe Mode", async () => {
    const storage = memoryStorage({ [BOOTS_KEY]: SAFE });
    const h = await draw(home(byName("a")), firstStart(storage));
    const features = h.start.features;
    features?.mounts.report("home", true, "boom");
    features?.mounts.report("recents", true, "bust");
    const before = features?.store.current();
    let cleared = await features?.safeMode.clearRunState();
    expect(cleared).toEqual({ boots: true, home: true, recents: true, written: true });
    await h.flush();
    expect([features?.safeMode.current(), features?.mounts.failed()]).toEqual([false, false]);
    expect(h.areas()).toHaveLength(1);
    expect(features?.store.current()).toBe(before);
    expect(h.written).toEqual([]);
    cleared = await features?.safeMode.clearRunState();
    expect(cleared).toEqual({ boots: false, home: false, recents: false, written: true });

    const place = await draw(home(byName("a")), { safeMode: true });
    await place.start.features?.safeMode.clearRunState();
    expect(place.start.features?.safeMode.current()).toBe(true);
    expect(place.areas()).toHaveLength(0);
  });
});
