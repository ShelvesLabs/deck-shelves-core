// A whole start beside other copies: one that stands by writes nothing and holds nothing, one that
// comes to act takes everything at once, and the teardown says releasing before it stops anything.
import { describe, expect, it } from "vitest";
import { sharedCoexistence } from "../../src/coexistence/shared";
import type { CoexistencePort, CopyState, RecentsPort } from "../../src/ports";
import { parseSettings } from "../../src/settings/model";
import { startCore } from "../../src/start";
import { scriptedBackend } from "../support/fakes";
import { fakeHost } from "../support/host";
import { FILE, kit, THURSDAY_3PM } from "../support/kit";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const ACTING: CopyState = {
  edition: "other",
  version: "3.5.0",
  acts: true,
  state: "active",
  since: THURSDAY_3PM - 1,
};
const EARLIER: CopyState = { edition: "", version: "3.4.2", acts: true, line: "earlier" };

// The kit's start over a settings file of its own, beside the copies the registry holds.
// A recents row that records each claim and release.
function recentsRow(calls: string[]): RecentsPort {
  let holder: "self" | "none" = "none";
  return {
    claim() {
      calls.push("claim");
      holder = "self";
      return true;
    },
    holder: {
      current: () => holder,
      subscribe: () => () => {},
      release() {
        calls.push("release");
        holder = "none";
      },
    },
    provide: () => () => {},
    statuses: () => () => {},
    requestRender: () => true,
  };
}

async function beside(registry: object, more: Doc = {}, recents?: RecentsPort) {
  const k = kit();
  const written: Doc[] = [];
  const file = parseSettings({ ...FILE, ...more }).document;
  const backend = scriptedBackend({
    get_settings: () => ({ ok: true, state: written.at(-1) ?? file, rev: written.length + 1 }),
    set_settings: ({ settings }) => {
      written.push(settings as Doc);
      return true;
    },
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    earlier_import_marker: () => undefined,
    was_settings_recovered: () => false,
  });
  const host = fakeHost();
  const start = startCore(
    { ...k.bindings, backend, coexistence: sharedCoexistence(registry), recents },
    { host, edition: "hub", pluginVersion: "3.5.0" },
  );
  if (start.features) await settled(k.env, start.features.started, 1_000);
  const reads = () => backend.calls.filter((c) => c.method === "get_settings").length;
  return { ...k, start, host, written, reads };
}

function other(registry: object, state: CopyState) {
  const binding: CoexistencePort = sharedCoexistence(registry);
  return binding.publish(state);
}

describe("a copy that stands by", () => {
  it("writes nothing and installs no global, then takes everything at once", async () => {
    const registry = {};
    const leave = other(registry, ACTING);
    const b = await beside(registry);
    expect(b.start.copies.self()).toMatchObject({ acts: false, reason: "another-acts" });
    expect(b.host.deckShelves).toBeUndefined();
    const doc = b.start.features?.store.current() as Doc;
    expect(await b.start.features?.store.save({ ...doc, enabled: false } as never)).toBe(true);
    expect(b.start.features?.store.current()).toMatchObject({ enabled: false });
    await b.env.advance(4 * 60_000);
    expect(b.written).toEqual([]);
    const readsBefore = b.reads();
    leave();
    await b.env.advance(0);
    expect(b.start.copies.self()).toMatchObject({ acts: true, state: "active" });
    expect(b.host.deckShelves).toBeDefined();
    expect(b.host.heard).toEqual(["deck-shelves:ready"]);
    expect(b.reads()).toBeGreaterThan(readsBefore);
    expect(b.start.features?.store.current()).toMatchObject({ enabled: true });
    const now = b.start.features?.store.current() as Doc;
    await b.start.features?.store.save({ ...now, smartShelvesEnabled: false } as never);
    expect(b.written.at(-1)).toMatchObject({ smartShelvesEnabled: false });
    await b.start.teardown();
  });

  it("claims the recents row only once it acts", async () => {
    const registry = {};
    const leave = other(registry, ACTING);
    const calls: string[] = [];
    const b = await beside(registry, { hideRecents: true }, recentsRow(calls));
    await b.env.advance(1_000);
    expect(calls).toEqual([]);
    leave();
    await b.env.advance(1_000);
    expect(calls).toEqual(["claim"]);
    other(registry, EARLIER);
    await b.env.advance(0);
    expect(calls).toEqual(["claim", "release"]);
    await b.start.teardown();
  });

  it("gives the global back when a copy of the earlier line arrives, and keeps its saves", async () => {
    const registry = {};
    const b = await beside(registry);
    expect(b.host.deckShelves).toBeDefined();
    const leave = other(registry, EARLIER);
    await b.env.advance(0);
    expect(b.host.deckShelves).toBeUndefined();
    expect(b.host.heard).toEqual(["deck-shelves:ready", "deck-shelves:teardown"]);
    expect(b.start.copies.holds("ownTab")).toBe(false);
    expect(b.start.copies.holds("settings")).toBe(true);
    const told: boolean[] = [];
    b.start.copies.subscribe(() => told.push(b.start.copies.holds("ownTab")));
    leave();
    await b.env.advance(0);
    expect(told).toEqual([true]);
    expect(b.host.deckShelves).toBeDefined();
    await b.start.teardown();
  });
});

describe("the teardown beside other copies", () => {
  it("says releasing before any effect stops, and withdraws after the last", async () => {
    const registry = {};
    const order: string[] = [];
    const bystander = sharedCoexistence(registry);
    bystander.publish({ ...ACTING, acts: false, state: "standing-by", edition: "bystander" });
    bystander.subscribe(() => {
      const [copy] = bystander.others();
      order.push(copy ? String(copy.state) : "withdrawn");
    });
    const b = await beside(registry);
    order.length = 0;
    b.host.addEventListener("deck-shelves:teardown", () => order.push("global removed"));
    await b.start.teardown();
    expect(order).toEqual(["releasing", "global removed", "withdrawn"]);
  });

  it("only withdraws for a copy that stood by", async () => {
    const registry = {};
    other(registry, ACTING);
    const bystander = sharedCoexistence(registry);
    const seen: string[] = [];
    bystander.publish({ ...ACTING, acts: false, state: "standing-by", edition: "bystander" });
    bystander.subscribe(() =>
      seen.push(
        bystander
          .others()
          .map((c) => c.state)
          .join(" "),
      ),
    );
    const b = await beside(registry);
    seen.length = 0;
    await b.start.teardown();
    expect(seen).toEqual(["active"]);
  });
});

describe("what the start says of the copies", () => {
  it("lists this copy and the others in its diagnostics", async () => {
    const registry = {};
    other(registry, EARLIER);
    const b = await beside(registry);
    expect(b.start.diagnostics().copies).toEqual({
      self: {
        edition: "hub",
        version: "3.5.0",
        line: "core",
        acts: true,
        state: "active",
        since: THURSDAY_3PM,
      },
      others: [EARLIER],
    });
    await b.start.teardown();
  });

  it("adds to the global object only the public API's global and the two registered symbols", async () => {
    const k = kit();
    const host = fakeHost();
    const before = new Set(Reflect.ownKeys(host));
    const start = startCore(
      { ...k.bindings, coexistence: sharedCoexistence(host) },
      { host, edition: "hub" },
    );
    if (start.features) await settled(k.env, start.features.started, 1_000);
    const added = Reflect.ownKeys(host).filter((key) => !before.has(key));
    expect(added.map(String).sort()).toEqual([
      "Symbol(deck-shelves/copies)",
      "Symbol(deck-shelves/pending)",
      "deckShelves",
    ]);
    await start.teardown();
  });

  it("holds every effect and lists no other copy without the port", async () => {
    const k = kit();
    const start = startCore(k.bindings, { host: fakeHost() });
    expect(start.copies.holds("home")).toBe(true);
    expect(start.diagnostics().copies.others).toEqual([]);
    await start.teardown();
    expect(startCore({}, { host: fakeHost() }).diagnostics().copies.others).toEqual([]);
  });
});
