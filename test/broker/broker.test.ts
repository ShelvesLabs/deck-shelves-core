import type {
  DataEnvelope,
  DataProviderDescriptor,
  DataQuery,
  FieldDescriptor,
} from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { createBroker } from "../../src/broker/broker";
import { dataProviderReason } from "../../src/broker/catalog";
import type { AccountPort } from "../../src/ports";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";
import { settled } from "../support/settle";

const field = (id: string, more: Partial<FieldDescriptor> = {}): FieldDescriptor =>
  ({
    id,
    scope: "game",
    type: "number",
    displayName: id,
    uses: ["filter", "sort"],
    dependsOnAccount: false,
    ...more,
  }) as FieldDescriptor;

type Answer = (q: DataQuery, signal: AbortSignal) => Promise<DataEnvelope> | DataEnvelope;

// A provider that records its calls and answers each with `answer`, or holds them.
function recording(id: string, fields: FieldDescriptor[], answer?: Answer) {
  const calls: DataQuery[] = [];
  const signals: AbortSignal[] = [];
  const held: ((e: DataEnvelope) => void)[] = [];
  let notify: ((c: { entities?: string[]; fields?: string[] }) => void) | undefined;
  let subscriptions = 0;
  const descriptor: DataProviderDescriptor = {
    id,
    displayName: id,
    fields,
    resolve(q, signal) {
      calls.push(q);
      signals.push(signal);
      if (answer) return Promise.resolve(answer(q, signal));
      return new Promise((resolve) => held.push(resolve));
    },
    subscribe(onChange) {
      subscriptions += 1;
      notify = onChange;
      return () => {
        subscriptions -= 1;
        notify = undefined;
      };
    },
  };
  return {
    descriptor,
    calls,
    signals,
    held,
    notify: (c: { entities?: string[]; fields?: string[] }) => notify?.(c),
    get subscriptions() {
      return subscriptions;
    },
  };
}

const each = (q: DataQuery, value: (entity: string, field: string) => unknown) => ({
  cells: Object.fromEntries(
    q.entities.map((e) => [
      e,
      Object.fromEntries(
        q.fields.map((f) => [f, { known: true as const, value: value(e, f) as number }]),
      ),
    ]),
  ),
  complete: true,
});

function brokerWith(
  providers: DataProviderDescriptor[],
  account?: AccountPort,
  cacheSize?: number,
) {
  const env = manualEnvironment(1_000_000);
  const registry = createRegistry({ dataProvider: dataProviderReason });
  const unsubs = providers.map((p) => registry.register("dataProvider", `owner-${p.id}`, p));
  const broker = createBroker({ registry, environment: env, account, cacheSize });
  return { env, registry, broker, unsubs };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => String(1000 + i));

describe("the data broker", () => {
  it("lists the fields of each use with the Engine's operators", () => {
    const p = recording("acme", [
      field("acme.length", { uses: ["filter"] }),
      field("acme.rank", { uses: ["sort"] }),
      field("acme.badge", { type: "string", uses: ["widget"] }),
    ]);
    const { broker } = brokerWith([p.descriptor]);
    expect(broker.catalog("filter").map((f) => [f.descriptor.id, f.operators])).toEqual([
      [
        "acme.length",
        [
          "equals",
          "lessThan",
          "lessThanOrEqual",
          "greaterThan",
          "greaterThanOrEqual",
          "between",
          "isAnyOf",
          "isKnown",
          "isUnknown",
        ],
      ],
    ]);
    expect(broker.catalog("sort").map((f) => f.descriptor.id)).toEqual(["acme.rank"]);
    expect(broker.catalog("widget").map((f) => f.descriptor.id)).toEqual(["acme.badge"]);
  });

  it("asks each provider once, for the union of what its consumers need", async () => {
    const a = recording("a", [field("a.x"), field("a.y")], (q) => each(q, () => 1));
    const b = recording("b", [field("b.z")], (q) => each(q, () => 2));
    const { env, broker } = brokerWith([a.descriptor, b.descriptor]);
    const apps = ids(900);
    const asks = [
      broker.snapshot({ scope: "game", entities: apps.slice(0, 600), fields: ["a.x"] }),
      broker.snapshot({ scope: "game", entities: apps.slice(300), fields: ["a.x", "b.z"] }),
      broker.snapshot({ scope: "game", entities: [...apps].reverse(), fields: ["b.z", "b.z"] }),
      ...[1, 2, 3].map(() => broker.snapshot({ scope: "game", entities: apps, fields: ["a.x"] })),
    ];
    const snaps = await settled(env, Promise.all(asks));
    expect(a.calls).toHaveLength(1);
    expect(b.calls).toHaveLength(1);
    expect(a.calls[0]?.fields).toEqual(["a.x"]);
    expect(a.calls[0]?.entities).toEqual([...apps].sort());
    expect(a.calls[0]?.account).toBeNull();
    expect(snaps[1]?.cells.get("b.z")?.get("1500")).toEqual({ state: "known", value: 2 });
    expect(snaps[0]?.completeness).toBe("complete");
    expect(snaps[0]?.provenance).toEqual([{ provider: "a", revision: 1, readAt: 1_000_000 }]);
  });

  it("joins a call in flight and sends only the cells it does not cover", async () => {
    const a = recording("a", [field("a.x")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const first = broker.snapshot({ scope: "game", entities: ["1", "2"], fields: ["a.x"] });
    await env.advance(0);
    const same = broker.snapshot({ scope: "game", entities: ["2", "1"], fields: ["a.x"] });
    const wider = broker.snapshot({ scope: "game", entities: ["2", "3"], fields: ["a.x"] });
    await env.advance(0);
    expect(a.calls.map((c) => c.entities)).toEqual([["1", "2"], ["3"]]);
    for (const resolve of a.held)
      resolve({
        cells: {
          1: { "a.x": { known: true, value: 1 } },
          2: { "a.x": { known: true, value: 2 } },
          3: { "a.x": { known: false } },
        },
        complete: true,
      });
    const [, s2, s3] = await settled(env, Promise.all([first, same, wider]));
    expect(s2?.cells.get("a.x")?.get("1")?.state).toBe("known");
    expect(s3?.cells.get("a.x")?.get("3")?.state).toBe("unknown");
  });

  it("answers with the first call asking a cell, whatever another call asking it again does", async () => {
    const a = recording("a", [field("a.x"), field("a.y")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const ask = (entities: string[], fields: string[]) =>
      broker.snapshot({ scope: "game", entities, fields });
    const first = ask(["1"], ["a.x"]);
    await env.advance(0);
    // Its call asks a.x of 1 again, for a.y of 1 and a.x of 2.
    const wider = ask(["1", "2"], ["a.x", "a.y"]);
    await env.advance(0);
    expect(a.calls[1]).toMatchObject({ entities: ["1", "2"], fields: ["a.x", "a.y"] });
    let read: unknown;
    void ask(["1"], ["a.x"]).then((s) => {
      read = s.cells.get("a.x")?.get("1");
    });
    await env.advance(0);
    a.held[0]?.(each(a.calls[0] as DataQuery, () => 7));
    await env.advance(0);
    expect(read).toEqual({ state: "known", value: 7 });
    a.held[1]?.(each(a.calls[1] as DataQuery, () => 8));
    await settled(env, Promise.all([first, wider]));
  });

  it("reads a cell it answered as it was while another call asks it again", async () => {
    const a = recording("a", [field("a.x"), field("a.y"), field("a.z")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const first = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] });
    await env.advance(0);
    a.held[0]?.({ cells: { 1: { "a.x": { known: false } } }, complete: true });
    await settled(env, first);
    const mine = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x", "a.y"] });
    await env.advance(0);
    // Asks a.x of 1 again, as one call covers every entity with every field it asks.
    const other = broker.snapshot({ scope: "game", entities: ["1", "2"], fields: ["a.x", "a.z"] });
    await env.advance(0);
    expect(a.calls.slice(1).map((c) => [c.entities, c.fields])).toEqual([
      [["1"], ["a.y"]],
      [
        ["1", "2"],
        ["a.x", "a.z"],
      ],
    ]);
    a.held[1]?.({ cells: { 1: { "a.y": { known: true, value: 5 } } }, complete: true });
    const snap = await settled(env, mine);
    expect(snap.cells.get("a.x")?.get("1")).toEqual({ state: "unknown" });
    expect(snap.completeness).toBe("complete");
    a.held[2]?.(each(a.calls[2] as DataQuery, () => 1));
    await settled(env, other);
  });

  it("holds the snapshot for the call asking a cell it reads that went stale, after its own call ends", async () => {
    const a = recording("a", [field("a.x"), field("a.y")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const first = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] });
    await env.advance(0);
    a.held[0]?.({ cells: { 1: { "a.x": { known: false } } }, complete: true });
    await settled(env, first);
    let done = false;
    const mine = broker
      .snapshot({ scope: "game", entities: ["1"], fields: ["a.x", "a.y"] })
      .finally(() => {
        done = true;
      });
    await env.advance(0);
    broker.invalidate("a", { fields: ["a.x"] });
    await env.advance(0);
    const other = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] });
    await env.advance(0);
    expect(a.calls.slice(1).map((c) => c.fields)).toEqual([["a.y"], ["a.x"]]);
    a.held[1]?.({ cells: { 1: { "a.y": { known: true, value: 5 } } }, complete: true });
    await env.advance(0);
    expect(done).toBe(false);
    a.held[2]?.({ cells: { 1: { "a.x": { known: true, value: 7 } } }, complete: true });
    const snap = await settled(env, mine);
    expect(snap.cells.get("a.x")?.get("1")).toEqual({ state: "known", value: 7 });
    await settled(env, other);
  });

  it("keeps two calls per provider in flight, in order, and aborts one silent past 10 s", async () => {
    const a = recording("a", [field("a.x")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const asks = [];
    for (const e of ["1", "2", "3", "4"]) {
      asks.push(broker.snapshot({ scope: "game", entities: [e], fields: ["a.x"] }));
      await env.advance(0);
    }
    expect(a.calls.map((c) => c.entities[0])).toEqual(["1", "2"]);
    a.held[0]?.({ cells: { 1: { "a.x": { known: true, value: 1 } } }, complete: true });
    await env.advance(0);
    expect(a.calls.map((c) => c.entities[0])).toEqual(["1", "2", "3"]);
    await env.advance(10_000);
    const snaps = await settled(env, Promise.all(asks), 10_000);
    expect(a.signals[1]?.aborted).toBe(true);
    expect(snaps[1]?.cells.get("a.x")?.get("2")?.state).toBe("error");
    expect(broker.diagnostics()[0]?.failures.timedOut).toBeGreaterThan(0);
  });

  it("waits 1, 2 and 4 s after failures, shows a cached value as stale, and resets on success", async () => {
    let fail = false;
    let calls = 0;
    const a = recording("a", [field("a.x", { maxAge: 1 })], (q) => {
      calls += 1;
      if (fail) throw new Error("down");
      return each(q, () => 5);
    });
    const { env, broker } = brokerWith([a.descriptor]);
    const ask = (entities: string[]) =>
      settled(env, broker.snapshot({ scope: "game", entities, fields: ["a.x"] }));
    await ask(["1"]);
    fail = true;
    await env.advance(2_000);
    const waits: number[] = [];
    let last = calls;
    for (let i = 0; i < 3; i++) {
      const before = env.clock.now();
      let snap = await ask(["1", "2"]);
      while (calls === last) {
        await env.advance(250);
        snap = await ask(["1", "2"]);
      }
      waits.push(env.clock.now() - before);
      last = calls;
      if (i === 2) {
        expect(snap.cells.get("a.x")?.get("1")?.state).toBe("stale");
        expect(snap.cells.get("a.x")?.get("2")?.state).toBe("error");
      }
    }
    expect(waits).toEqual([0, 1_000, 2_000]);
    fail = false;
    await env.advance(4_000);
    expect((await ask(["2"])).cells.get("a.x")?.get("2")?.state).toBe("known");
    expect(broker.diagnostics()[0]?.status).toBe("registered");
  });

  it("reads known, unknown, ill-typed and missing cells, and tells partial and offline answers", async () => {
    const a = recording(
      "a",
      [
        field("a.x"),
        field("a.s", { type: "string" }),
        field("a.set", { type: "set" }),
        field("a.b", { type: "boolean" }),
      ],
      (q): DataEnvelope =>
        q.entities.includes("9")
          ? { cells: {}, complete: true, offline: true }
          : {
              cells: {
                1: {
                  "a.x": { known: true, value: 0 },
                  "a.s": { known: true, value: "" },
                  "a.set": { known: true, value: [] },
                  "a.b": { known: true, value: false },
                },
                2: {
                  "a.x": { known: false },
                  "a.s": { known: true, value: 3 as never },
                  "a.set": { known: true, value: Array.from({ length: 300 }, (_, i) => `t${i}`) },
                  "a.b": { known: true, value: "x".repeat(2000) as never },
                },
              },
              complete: false,
            },
    );
    const { env, broker } = brokerWith([a.descriptor]);
    const snap = await settled(
      env,
      broker.snapshot({
        scope: "game",
        entities: ["1", "2", "3"],
        fields: ["a.x", "a.s", "a.set", "a.b"],
      }),
    );
    const at = (f: string, e: string) => snap.cells.get(f)?.get(e);
    expect([at("a.x", "1"), at("a.s", "1"), at("a.set", "1"), at("a.b", "1")]).toEqual([
      { state: "known", value: 0 },
      { state: "known", value: "" },
      { state: "known", value: [] },
      { state: "known", value: false },
    ]);
    expect(["a.x", "a.s", "a.set", "a.b"].map((f) => at(f, "2"))).toEqual(
      Array(4).fill({ state: "unknown" }),
    );
    expect(at("a.x", "3")).toEqual({ state: "unknown" });
    expect(snap.completeness).toBe("partial");
    expect(broker.diagnostics()[0]?.misfits).toBe(3);
    const offline = await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["9"], fields: ["a.x"] }),
    );
    expect(offline.cells.get("a.x")?.get("9")?.state).toBe("offline");
    const absent = await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["1"], fields: ["z.none"] }),
    );
    expect(absent.cells.get("z.none")?.get("1")?.state).toBe("absent");
  });

  it("keeps an offline answer in place of a known value until a change is named", async () => {
    let offline = false;
    const a = recording("a", [field("a.x", { maxAge: 60 })], (q) =>
      offline ? { cells: {}, complete: false, offline } : each(q, () => 1),
    );
    const { env, broker } = brokerWith([a.descriptor]);
    const query = { scope: "game" as const, entities: ["1"], fields: ["a.x"] };
    const read = async () =>
      (await settled(env, broker.snapshot(query))).cells.get("a.x")?.get("1")?.state;
    expect(await read()).toBe("known");
    offline = true;
    await env.advance(61_000);
    expect(await read()).toBe("offline");
    offline = false;
    await env.advance(3_600_000);
    broker.suspend();
    broker.resume();
    expect(await read()).toBe("offline");
    expect(a.calls).toHaveLength(2);
    a.notify({ fields: ["a.x"] });
    expect(await read()).toBe("known");
  });

  it("reads any truthy offline mark, as a plugin without types may send", async () => {
    const answer = { cells: {}, complete: true, offline: "yes" } as unknown as DataEnvelope;
    const a = recording("a", [field("a.x")], () => answer);
    const { env, broker } = brokerWith([a.descriptor]);
    const query = { scope: "game" as const, entities: ["1"], fields: ["a.x"] };
    const snap = await settled(env, broker.snapshot(query));
    expect(snap.cells.get("a.x")?.get("1")?.state).toBe("offline");
  });

  it("keeps a held provider's cells loading with no call until released, then tells its readers", async () => {
    const a = recording("game", [field("game.x")], (q) => each(q, () => 1));
    const env = manualEnvironment();
    const registry = createRegistry({ dataProvider: dataProviderReason });
    registry.register("dataProvider", "core", a.descriptor);
    const broker = createBroker({ registry, environment: env });
    broker.hold("game");
    const heard: unknown[] = [];
    broker.subscribe({ scope: "game", entities: ["1"], fields: ["game.x"] }, (c) => heard.push(c));
    const loading = await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["1"], fields: ["game.x"] }),
    );
    expect(loading.completeness).toBe("loading");
    // Also where no app is listed yet.
    const none = await settled(
      env,
      broker.snapshot({ scope: "game", entities: [], fields: ["game.x"] }),
    );
    expect(none.completeness).toBe("loading");
    expect(a.calls).toHaveLength(0);
    broker.release("game");
    await env.advance(0);
    expect(heard).toEqual([[{ field: "game.x", entity: "1" }]]);
    const ready = await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["1"], fields: ["game.x"] }),
    );
    expect(ready.cells.get("game.x")?.get("1")?.state).toBe("known");
  });

  it("reads an account's cells only under it, and asks them again after a switch", async () => {
    let current = "acct-1";
    const listeners = new Set<() => void>();
    const account: AccountPort = {
      current: () => current,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const a = recording("a", [field("a.mine", { dependsOnAccount: true }), field("a.all")], (q) =>
      each(q, () => (q.account === "acct-1" ? 1 : 2)),
    );
    const { env, broker } = brokerWith([a.descriptor], account);
    const ask = () =>
      settled(
        env,
        broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.mine", "a.all"] }),
      );
    await ask();
    current = "acct-2";
    for (const l of listeners) l();
    const after = await ask();
    expect(after.cells.get("a.mine")?.get("1")).toEqual({ state: "known", value: 2 });
    expect(a.calls.map((c) => [c.account, c.fields])).toEqual([
      ["acct-1", ["a.all", "a.mine"]],
      ["acct-2", ["a.mine"]],
    ]);
  });

  it("tells each provider its own value for the account, not the account its cells are kept under", async () => {
    const account: AccountPort = { current: () => "key", subscribe: () => () => {} };
    const answer: Answer = (q) => each(q, () => 1);
    const a = recording("a", [field("a.mine", { dependsOnAccount: true })], answer);
    const b = recording("b", [field("b.mine", { dependsOnAccount: true }), field("b.all")], answer);
    const env = manualEnvironment(1_000_000);
    const registry = createRegistry({ dataProvider: dataProviderReason });
    for (const p of [a, b])
      registry.register("dataProvider", `owner-${p.descriptor.id}`, p.descriptor);
    const broker = createBroker({
      registry,
      environment: env,
      account,
      providerAccount: async (provider) => `${provider}'s own`,
    });
    await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.mine", "b.mine"] }),
    );
    await settled(env, broker.snapshot({ scope: "game", entities: ["1"], fields: ["b.all"] }));
    expect(a.calls.map((c) => c.account)).toEqual(["a's own"]);
    expect(b.calls.map((c) => c.account)).toEqual(["b's own", null]);
  });

  it("discards an answer asked under the account the user left", async () => {
    let current = "acct-1";
    const listeners = new Set<() => void>();
    const account: AccountPort = {
      current: () => current,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const a = recording("a", [field("a.mine", { dependsOnAccount: true })]);
    const { env, broker } = brokerWith([a.descriptor], account);
    const query = { scope: "game" as const, entities: ["1"], fields: ["a.mine"] };
    const first = broker.snapshot(query);
    await env.advance(0);
    current = "acct-2";
    for (const l of listeners) l();
    const second = broker.snapshot(query);
    await env.advance(0);
    a.held[0]?.({ cells: { 1: { "a.mine": { known: true, value: 1 } } }, complete: true });
    a.held[1]?.({ cells: { 1: { "a.mine": { known: true, value: 2 } } }, complete: true });
    await settled(env, first);
    const after = await settled(env, second);
    expect(a.signals[0]?.aborted).toBe(true);
    expect(a.calls.map((c) => c.account)).toEqual(["acct-1", "acct-2"]);
    expect(after.cells.get("a.mine")?.get("1")).toEqual({ state: "known", value: 2 });
    expect(broker.diagnostics()[0]?.discarded).toBe(1);
  });

  it("asks again a value past its maximum age, showing it stale meanwhile", async () => {
    let value = 1;
    const a = recording("a", [field("a.x", { maxAge: 60 })], (q) => each(q, () => value));
    const { env, broker } = brokerWith([a.descriptor]);
    const ask = () => broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] });
    await settled(env, ask());
    await env.advance(61_000);
    value = 2;
    const again = await settled(env, ask());
    expect(again.cells.get("a.x")?.get("1")).toMatchObject({ state: "known", value: 2 });
    expect(a.calls).toHaveLength(2);
  });

  it("keeps at most its cap of cells besides the ones a subscriber reads", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const { env, broker } = brokerWith([a.descriptor], undefined, 100);
    broker.subscribe({ scope: "game", entities: ["0"], fields: ["a.x"] }, () => {});
    await settled(env, broker.snapshot({ scope: "game", entities: ["0"], fields: ["a.x"] }));
    await settled(env, broker.snapshot({ scope: "game", entities: ids(150), fields: ["a.x"] }));
    const calls = a.calls.length;
    await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["0", "1149"], fields: ["a.x"] }),
    );
    expect(a.calls.length).toBe(calls);
    await settled(env, broker.snapshot({ scope: "game", entities: ["1000"], fields: ["a.x"] }));
    expect(a.calls.length).toBe(calls + 1);
  });

  it("answers a snapshot larger than its cap whole, in one call", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const { env, broker } = brokerWith([a.descriptor], undefined, 100);
    const query = { scope: "game" as const, entities: ids(150), fields: ["a.x"] };
    let passes = 0;
    let last = "";
    // As a shelf on show: every change heard asks for the snapshot again.
    const again = () => {
      passes += 1;
      if (passes < 10) void broker.snapshot(query).then((s) => (last = s.completeness));
    };
    broker.subscribe(query, again);
    again();
    for (let turn = 0; turn < 10; turn++) await env.advance(0);
    expect(last).toBe("complete");
    expect(a.calls).toHaveLength(1);
    expect(passes).toBe(2);
  });

  it("keeps past its cap what a subscriber reads, and drops only cells nobody reads", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const { env, broker } = brokerWith([a.descriptor], undefined, 100);
    const read = { scope: "game" as const, entities: ids(120), fields: ["a.x"] };
    broker.subscribe(read, () => {});
    const all = await settled(
      env,
      broker.snapshot({ scope: "game", entities: ids(200), fields: ["a.x"] }),
    );
    expect(all.completeness).toBe("complete");
    await settled(env, broker.snapshot(read));
    expect(a.calls).toHaveLength(1);
    await settled(env, broker.snapshot({ scope: "game", entities: ["1150"], fields: ["a.x"] }));
    expect(a.calls).toHaveLength(2);
  });

  it("makes stale only the cells a notice names, merges a flush's notices and raises the revision", async () => {
    const a = recording("a", [field("a.x"), field("a.y")], (q) => each(q, () => 1));
    const { env, broker } = brokerWith([a.descriptor]);
    const query = { scope: "game" as const, entities: ["1", "2", "3"], fields: ["a.x", "a.y"] };
    const heard: unknown[][] = [];
    broker.subscribe(query, (c) => heard.push([...c]));
    await settled(env, broker.snapshot(query));
    heard.length = 0;
    a.notify({ entities: ["1", "2"], fields: ["a.x"] });
    a.notify({ entities: ["3"], fields: ["a.x"] });
    a.notify({ fields: ["nope.z"] });
    await env.advance(0);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toHaveLength(3);
    const again = await settled(env, broker.snapshot(query));
    expect(a.calls.at(-1)).toMatchObject({
      entities: ["1", "2", "3"],
      fields: ["a.x"],
      revision: 2,
    });
    expect(again.cells.get("a.y")?.get("1")?.state).toBe("known");
    expect(broker.diagnostics()[0]?.ignoredNotices).toBe(1);
  });

  it("drops a leaving provider's cells, starts a new revision on its return, and ends at teardown", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const { env, broker, registry, unsubs } = brokerWith([a.descriptor]);
    const query = { scope: "game" as const, entities: ["1"], fields: ["a.x"] };
    await settled(env, broker.snapshot(query));
    unsubs[0]?.();
    expect((await settled(env, broker.snapshot(query))).cells.get("a.x")?.get("1")?.state).toBe(
      "absent",
    );
    registry.register("dataProvider", "owner-a", a.descriptor);
    await settled(env, broker.snapshot(query));
    expect(a.calls.at(-1)?.revision).toBe(2);
    broker.suspend();
    const during = broker.snapshot({ ...query, entities: ["2"] });
    await settled(env, during);
    expect(a.calls).toHaveLength(2);
    broker.resume();
    broker.teardown();
    await settled(env, broker.snapshot({ ...query, entities: ["3"] }));
    expect(a.calls).toHaveLength(2);
  });

  it("aborts a call no consumer waits for, and discards late answers", async () => {
    const a = recording("a", [field("a.x")]);
    const { env, broker } = brokerWith([a.descriptor]);
    const one = new AbortController();
    const two = new AbortController();
    const first = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] }, one.signal);
    const second = broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.x"] }, two.signal);
    await env.advance(0);
    one.abort();
    expect(a.signals[0]?.aborted).toBe(false);
    two.abort();
    await settled(env, Promise.all([first, second]));
    expect(a.signals[0]?.aborted).toBe(true);
    a.held[0]?.({ cells: { 1: { "a.x": { known: true, value: 9 } } }, complete: true });
    await env.advance(0);
    expect(broker.diagnostics()[0]?.discarded).toBe(1);
  });

  it("subscribes to a provider's notices only while a consumer reads its fields", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const { broker } = brokerWith([a.descriptor]);
    expect(a.subscriptions).toBe(0);
    const stop = broker.subscribe({ scope: "game", entities: ["1"], fields: ["a.x"] }, () => {});
    expect(a.subscriptions).toBe(1);
    stop();
    expect(a.subscriptions).toBe(0);
  });

  it("hears a provider's notices while it keeps its cells", async () => {
    let value = 1;
    const a = recording("a", [field("a.x")], (q) => each(q, () => value));
    const { env, broker } = brokerWith([a.descriptor]);
    const query = { scope: "game" as const, entities: ["1"], fields: ["a.x"] };
    const ask = async () => (await settled(env, broker.snapshot(query))).cells.get("a.x")?.get("1");
    const stop = broker.subscribe(query, () => {});
    await ask();
    stop();
    expect(a.subscriptions).toBe(1);
    value = 2;
    a.notify({ entities: ["1"] });
    await env.advance(0);
    expect(await ask()).toMatchObject({ state: "known", value: 2 });
    await ask();
    expect(a.calls).toHaveLength(2);
  });

  it("stops hearing a provider once the cache keeps none of its cells", async () => {
    const a = recording("a", [field("a.x")], (q) => each(q, () => 1));
    const b = recording("b", [field("b.x")], (q) => each(q, () => 1));
    const { env, broker, registry, unsubs } = brokerWith(
      [a.descriptor, b.descriptor],
      undefined,
      2,
    );
    const read = (name: string, entities: string[]) =>
      settled(env, broker.snapshot({ scope: "game", entities, fields: [name] }));
    const recheck = () =>
      broker.subscribe({ scope: "game", entities: ["9"], fields: ["b.x"] }, () => {})();
    await read("a.x", ["1"]);
    expect(a.subscriptions).toBe(1);
    await read("b.x", ["1", "2", "3"]);
    recheck();
    expect([a.subscriptions, b.subscriptions]).toEqual([0, 1]);
    unsubs[1]?.();
    registry.register("dataProvider", "owner-b", b.descriptor);
    expect(b.subscriptions).toBe(0);
  });

  it("stops hearing a provider whose cells left with the account", async () => {
    let current = "acct-1";
    const listeners = new Set<() => void>();
    const account: AccountPort = {
      current: () => current,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const a = recording("a", [field("a.mine", { dependsOnAccount: true })], (q) =>
      each(q, () => 1),
    );
    const { env, broker } = brokerWith([a.descriptor], account);
    await settled(env, broker.snapshot({ scope: "game", entities: ["1"], fields: ["a.mine"] }));
    expect(a.subscriptions).toBe(1);
    current = "acct-2";
    for (const l of listeners) l();
    broker.subscribe({ scope: "game", entities: [], fields: [] }, () => {})();
    expect(a.subscriptions).toBe(0);
  });

  it("keeps no game name, app id, account or value in its diagnostics", async () => {
    const account: AccountPort = { current: () => "76561190000000001", subscribe: () => () => {} };
    const a = recording("a", [field("a.title", { type: "string", dependsOnAccount: true })], (q) =>
      each(q, () => "Orchard Fury"),
    );
    const { env, broker } = brokerWith([a.descriptor], account);
    await settled(
      env,
      broker.snapshot({ scope: "game", entities: ["1015", "3100000001"], fields: ["a.title"] }),
    );
    const text = JSON.stringify(broker.diagnostics());
    for (const secret of ["Orchard Fury", "1015", "3100000001", "76561190000000001"])
      expect(text).not.toContain(secret);
    expect(broker.diagnostics()[0]).toMatchObject({
      id: "a",
      fields: 1,
      calls: 1,
      cellsAsked: 2,
      misses: 2,
    });
  });
});
