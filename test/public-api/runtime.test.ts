import type { DeckShelvesIntegration, DeckShelvesPublicAPI } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { contractVersionOf, isRange, satisfies } from "../../src/public-api/range";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";

const QUEUE = Symbol.for("deck-shelves/pending");
const RANGE = ">=5.0.0-0 <6.0.0";

function start(host = fakeHost(), env = manualEnvironment(), contractVersion = "5.0.0") {
  const journal = { records: [], next: 1 };
  const open = () =>
    activate({ host, environment: env, library: fakeLibrary([]), journal, contractVersion });
  return { host, env, open, core: open() };
}

const source = (id: string) => ({ id, resolve: () => [1] });

function integration(name: string, more: Partial<DeckShelvesIntegration> = {}) {
  const log: string[] = [];
  let api: DeckShelvesPublicAPI | undefined;
  const value: DeckShelvesIntegration = {
    name,
    apiRange: RANGE,
    onMount(given) {
      api = given;
      log.push("mount");
      given.registerShelfSource(source(`${name}.picks`));
    },
    onUnmount() {
      log.push("unmount");
    },
    ...more,
  };
  return {
    value,
    log,
    get api() {
      return api as DeckShelvesPublicAPI;
    },
  };
}

const states = (core: ReturnType<typeof start>["core"]) =>
  core.runtime.diagnostics().map((r) => `${r.name}:${r.state}${r.reason ? `:${r.reason}` : ""}`);

describe("contract ranges", () => {
  it("accept only the grammar and keep pre-releases to sets that name their own", () => {
    expect([">=5.0.0 <6.0.0", "=5.1.0 || >= 6.0.0", "5.0.0"].every(isRange)).toBe(true);
    expect(["^5.0.0", "~5.0", "5.x", "5.0.0 - 6.0.0", "", ">=five", ">=5.0"].some(isRange)).toBe(
      false,
    );
    expect(satisfies(">=5.0.0 <6.0.0", "5.2.0")).toBe(true);
    expect(satisfies(">=5.3.0 <6.0.0", "5.2.0")).toBe(false);
    expect(satisfies(">=5.0.0 <6.0.0", "5.0.0-beta.2")).toBe(false);
    expect(satisfies(">=5.0.0-beta.1 <6.0.0", "5.0.0-beta.2")).toBe(true);
    expect(satisfies(">=4.0.0-0 <6.0.0", "5.0.0-beta.2")).toBe(false);
    expect(contractVersionOf("5.0.3")).toBe("5.0.0");
    expect(contractVersionOf("5.1.0-rc.1")).toBe("5.1.0-rc.1");
  });
});

describe("the API runtime", () => {
  it("installs the global after the official providers, judges the plain queued entries, then says ready", () => {
    const host = fakeHost();
    const plain = integration("plain");
    const canceled = integration("canceled");
    const held = integration("held");
    const heldUnsub = () => {};
    host[QUEUE] = [
      { integration: plain.value },
      { integration: canceled.value, canceled: true },
      { integration: held.value, unsub: heldUnsub },
    ];
    const { core } = start(host);
    expect(host.deckShelves?.contractVersion).toBe("5.0.0");
    expect(host.deckShelves?.version).toBe(5);
    expect(plain.log).toEqual(["mount"]);
    expect(canceled.log).toEqual([]);
    expect(held.log).toEqual([]);
    expect(typeof host[QUEUE][0].unsub).toBe("function");
    expect(host.heard).toEqual(["deck-shelves:ready"]);
    expect(core.registry.find("source", "plain.picks")).toBeDefined();
  });

  it("judges a global registration at once, once per object", () => {
    const { host, core } = start();
    const one = integration("one");
    const first = host.deckShelves?.register(one.value);
    const second = host.deckShelves?.register(one.value);
    expect(second).toBe(first);
    expect(one.log).toEqual(["mount"]);
    expect(host[QUEUE]).toHaveLength(1);
    expect(host[QUEUE][0].unsub).toBe(first);
    expect(states(core)).toEqual(["one:mounting"]);
  });

  it("refuses with the first reason that applies, and runs nothing of a refused one", async () => {
    const { host, core, env } = start(undefined, undefined, "5.2.0");
    const ran: string[] = [];
    const mount = () => {
      ran.push("mount");
    };
    const first = integration("taken");
    host.deckShelves?.register(first.value);
    const cases: DeckShelvesIntegration[] = [
      { name: "", apiRange: RANGE, onMount: mount },
      { name: "caret", apiRange: "^5.0.0", onMount: mount },
      { name: "bare", onMount: mount },
      { name: "newer", apiRange: ">=5.3.0 <6.0.0", onMount: mount },
      { name: "taken", apiRange: RANGE, onMount: mount },
    ];
    for (const c of cases) host.deckShelves?.register(c);
    host[QUEUE].push({ integration: { name: "queued-bare", onMount: mount } });
    await env.advance(0);
    expect(ran).toEqual([]);
    expect(states(core).slice(1)).toEqual([
      ":refused:invalid",
      "caret:refused:invalid",
      "bare:refused:no-range",
      "newer:refused:out-of-range",
      "taken:refused:duplicate",
    ]);
    expect(core.registry.list("source").filter((d) => d.id.includes("."))).toHaveLength(1);
    expect(host[QUEUE]).toHaveLength(7);
  });

  it("releases what a mount registered on its cancel, and the global's own only at teardown", async () => {
    const { host, core, env } = start();
    const own = host.deckShelves?.api.registerShelfSource(source("global.own"));
    const mounted = integration("mounted", {
      onMount(api) {
        api.registerShelfSource(source("m.a"));
        api.registerContextAwareShelfSource(source("m.b"));
        api.registerDataProvider({
          id: "m",
          displayName: "M",
          fields: [],
          resolve: async () => ({ cells: {}, complete: true }),
        });
        api.subscribeShelves(() => {});
      },
    });
    const cancel = host.deckShelves?.register(mounted.value);
    await env.advance(0);
    expect(core.registry.owned("mount:1").length).toBe(3);
    cancel?.();
    await env.advance(0);
    expect(core.registry.owned("mount:1")).toEqual([]);
    expect(core.registry.find("source", "global.own")).toBeDefined();
    await core.teardown();
    expect(core.registry.find("source", "global.own")).toBeUndefined();
    own?.();
  });

  it("fails a mount that throws, rejects or never settles, releasing it without its unmount", async () => {
    const { host, core, env } = start();
    const unmounts: string[] = [];
    const failing = (name: string, end: () => unknown) => ({
      name,
      apiRange: RANGE,
      onMount(api: DeckShelvesPublicAPI) {
        api.registerShelfSource(source(`${name}.s`));
        return end() as Promise<void>;
      },
      onUnmount: () => {
        unmounts.push(name);
      },
    });
    host.deckShelves?.register(
      failing("throws", () => {
        throw new Error("broken");
      }),
    );
    host.deckShelves?.register(failing("rejects", () => Promise.reject(new Error("no"))));
    host.deckShelves?.register(failing("silent", () => new Promise(() => {})));
    await env.advance(5_000);
    const records = core.runtime.diagnostics();
    expect(records.map((r) => [r.name, r.state, r.message])).toEqual([
      ["throws", "failed", "broken"],
      ["rejects", "failed", "no"],
      ["silent", "failed", "mount did not settle within 5 s"],
    ]);
    expect(core.registry.list("source").filter((d) => d.id.endsWith(".s"))).toEqual([]);
    await core.teardown();
    expect(unmounts).toEqual([]);
  });

  it("calls each unmount once and releases even when it throws or hangs, the teardown waiting 5 s at most", async () => {
    const { host, core, env } = start();
    const calls: string[] = [];
    const ending = (name: string, end: () => unknown) =>
      integration(name, {
        onUnmount: () => {
          calls.push(name);
          return end() as Promise<void>;
        },
      });
    const returns = ending("returns", () => undefined);
    const cancel = host.deckShelves?.register(returns.value);
    host.deckShelves?.register(
      ending("throws", () => {
        throw new Error("x");
      }).value,
    );
    host.deckShelves?.register(ending("hangs", () => new Promise(() => {})).value);
    await env.advance(0);
    cancel?.();
    cancel?.();
    await env.advance(0);
    const down = core.teardown();
    await env.advance(5_000);
    await down;
    expect(calls).toEqual(["returns", "throws", "hangs"]);
    expect(core.registry.list("source").filter((d) => d.id.includes("."))).toEqual([]);
    expect(host.deckShelves).toBeUndefined();
    expect(host.heard).toEqual(["deck-shelves:ready", "deck-shelves:teardown"]);
  });

  it("makes an ended mount's API inert and counts its calls", async () => {
    const { host, core, env } = start();
    const one = integration("one");
    const cancel = host.deckShelves?.register(one.value);
    await env.advance(0);
    cancel?.();
    await env.advance(0);
    const stop = one.api.registerShelfSource(source("late"));
    stop();
    one.api.subscribeShelves(() => {
      throw new Error("delivered");
    });
    expect(one.api.getShelves()).toEqual([]);
    expect(core.registry.find("source", "late")).toBeUndefined();
    expect(core.runtime.diagnostics()[0]?.inertCalls).toBe(3);
  });

  it("ends a mount canceled while it runs once it settles, and only after a success", async () => {
    const { host, core, env } = start();
    let release = () => {};
    const unmounted: string[] = [];
    const slow = (name: string, ok: boolean) => ({
      name,
      apiRange: RANGE,
      onMount: () =>
        new Promise<void>((resolve, reject) => {
          release = () => (ok ? resolve() : reject(new Error("late")));
        }),
      onUnmount: () => {
        unmounted.push(name);
      },
    });
    host.deckShelves?.register(slow("ok", true))();
    release();
    await env.advance(0);
    host.deckShelves?.register(slow("bad", false))();
    release();
    await env.advance(0);
    expect(unmounted).toEqual(["ok"]);
    await core.teardown();
  });

  it("judges every queued registration again at the next activation, and a cancel kept from before still reaches it", async () => {
    const { host, open, core, env } = start();
    const a = integration("a");
    const b = integration("b");
    const cancelA = host.deckShelves?.register(a.value);
    host.deckShelves?.register(b.value);
    host.deckShelves?.register({ name: "bare", onMount: () => {} });
    await env.advance(0);
    await core.teardown();
    expect(host[QUEUE].every((e: { unsub?: unknown }) => e.unsub === undefined)).toBe(true);
    const next = open();
    await env.advance(0);
    expect(a.log).toEqual(["mount", "unmount", "mount"]);
    cancelA?.();
    await env.advance(0);
    expect(a.log).toEqual(["mount", "unmount", "mount", "unmount"]);
    expect(host[QUEUE]).toHaveLength(2);
    expect(states(next).slice(3)).toEqual(["a:unmounted", "b:mounted", "bare:refused:no-range"]);
    await next.teardown();
  });

  it("cuts a failure message at 200 characters and keeps nothing from the library", async () => {
    const { host, core, env } = start();
    host.deckShelves?.register({
      name: "long",
      version: "1.2.3",
      apiRange: RANGE,
      onMount: () => {
        throw new Error("x".repeat(500));
      },
    });
    await env.advance(0);
    const [record] = core.runtime.diagnostics();
    expect(record).toMatchObject({
      id: "r1",
      name: "long",
      version: "1.2.3",
      range: RANGE,
      state: "failed",
    });
    expect(record?.message).toHaveLength(200);
  });

  it("installs the global only while this copy holds it, ending its mounts when it loses it", async () => {
    const host = fakeHost();
    const env = manualEnvironment();
    const one = integration("one");
    const two = integration("two");
    host[QUEUE] = [{ integration: one.value }, { integration: two.value }];
    let holds = false;
    const heard = new Set<() => void>();
    const change = async (next: boolean) => {
      holds = next;
      for (const listener of heard) listener();
      await env.advance(0);
    };
    const held = {
      current: () => holds,
      subscribe(listener: () => void) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    };
    const journal = { records: [], next: 1 };
    const core = activate({
      host,
      environment: env,
      library: fakeLibrary([]),
      journal,
      publicApi: held,
    });
    const kept = core.runtime.global;
    expect(host.deckShelves).toBeUndefined();
    expect([one.log, two.log]).toEqual([[], []]);
    await change(true);
    expect(host.deckShelves).toBe(kept);
    expect([one.log, two.log]).toEqual([["mount"], ["mount"]]);
    expect(host.heard).toEqual(["deck-shelves:ready"]);
    await change(false);
    expect(host.deckShelves).toBeUndefined();
    expect([one.log, two.log]).toEqual([
      ["mount", "unmount"],
      ["mount", "unmount"],
    ]);
    expect(host.heard).toEqual(["deck-shelves:ready", "deck-shelves:teardown"]);
    const three = integration("three");
    kept.register(three.value);
    expect(three.log).toEqual([]);
    expect(host[QUEUE].map((e) => e.integration.name)).toEqual(["one", "two", "three"]);
    // Every entry waits for the next drain.
    expect(host[QUEUE].every((e) => e.unsub === undefined)).toBe(true);
    await change(true);
    expect(three.log).toEqual(["mount"]);
    expect(one.log).toEqual(["mount", "unmount", "mount"]);
    await core.teardown();
    expect(host.deckShelves).toBeUndefined();
  });

  it("lists the core's history provider before any plugin's, and ends a plugin's with its mount", async () => {
    const { host, env, core } = start();
    expect(core.broker.periods.providers().map((p) => p.id)).toEqual(["deck-shelves.history"]);
    const signals: AbortSignal[] = [];
    const late: ((results: never[]) => void)[] = [];
    const counter = integration("counter", {
      onMount(api) {
        api.registerHistoryProvider({
          id: "counter",
          displayName: "Counter",
          metrics: [
            {
              id: "counter.sessions",
              displayName: "Sessions",
              kind: "count",
              unit: "sessions",
              schemaVersion: 1,
              scopes: ["signed-in"],
            },
          ],
          resolve: (_q, signal) => {
            signals.push(signal);
            return new Promise((resolve) => late.push(resolve));
          },
        });
      },
    });
    const cancel = host.deckShelves?.register(counter.value);
    await env.advance(0);
    const asking = core.broker.periods.query({ from: 0, to: 86_400_000, providers: ["counter"] });
    await env.advance(0);
    cancel?.();
    await env.advance(0);
    expect(signals[0]?.aborted).toBe(true);
    late[0]?.([]);
    expect((await asking).providers[0]?.results[0]?.status).toBe("unknown");
    expect(core.broker.periods.providers().map((p) => p.id)).toEqual(["deck-shelves.history"]);
    expect(core.broker.periods.diagnostics().find((p) => p.id === "counter")).toBeUndefined();
    await core.teardown();
  });
});
