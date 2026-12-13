// Which copy acts: the first keeps acting, one that arrives stands by, the switch waits for the
// teardown, and a copy of the earlier line keeps the client effects.
import { describe, expect, it } from "vitest";
import {
  CLIENT_EFFECTS,
  copiesOf,
  EFFECTS,
  type Effect,
  onGain,
  TEARDOWN_WAIT_MS,
  whileHeld,
} from "../../src/coexistence/copies";
import { sharedCoexistence } from "../../src/coexistence/shared";
import type { CopyState } from "../../src/ports";
import { manualEnvironment, recordingLog } from "../support/fakes";
import { fakeCoexistence } from "../support/network";

const NOON = Date.parse("2026-10-15T12:00:00Z");

function place() {
  const host = {};
  const env = manualEnvironment(NOON);
  const log = recordingLog();
  const copy = (edition: string, version = "3.5.0") =>
    copiesOf({ port: sharedCoexistence(host), edition, version, environment: env, log });
  // Another copy that publishes whatever the test says.
  const other = (state: CopyState) => {
    const binding = sharedCoexistence(host);
    let withdraw = binding.publish(state);
    return {
      set(next: Partial<CopyState>) {
        state = { ...state, ...next };
        withdraw = binding.publish(state);
      },
      leave: () => withdraw(),
    };
  };
  return { env, log, copy, other };
}

const held = (copies: { holds(e: Effect): boolean }) => EFFECTS.filter((e) => copies.holds(e));
const acting = (edition: string, since = NOON - 1): CopyState => ({
  edition,
  version: "3.5.0",
  acts: true,
  state: "active",
  since,
});

describe("one copy", () => {
  it("acts on every effect alone, its state published before anything starts", () => {
    const port = fakeCoexistence();
    const env = manualEnvironment(NOON);
    const copies = copiesOf({ port, edition: "hub", version: "3.5.0", environment: env });
    expect(port.own()).toEqual({
      edition: "hub",
      version: "3.5.0",
      line: "core",
      acts: true,
      state: "active",
      since: NOON,
    });
    expect(held(copies)).toEqual([...EFFECTS]);
    copies.release();
    expect(port.own()).toMatchObject({ acts: false, state: "releasing" });
    expect(held(copies)).toEqual([...EFFECTS]);
    copies.withdraw();
    expect(port.own()).toBeUndefined();
    expect(held(copies)).toEqual([]);
  });

  it("acts on every effect and publishes nothing without the port", () => {
    const copies = copiesOf({ version: "3.5.0", environment: manualEnvironment(NOON) });
    expect(held(copies)).toEqual([...EFFECTS]);
    expect(copies.others()).toEqual([]);
    expect(copies.self()).toMatchObject({ edition: "", acts: true });
  });
});

describe("two copies", () => {
  it("stand by while another core copy acts, and act once it withdraws", async () => {
    const p = place();
    const first = p.other(acting("other"));
    const copies = p.copy("hub");
    expect(copies.self()).toMatchObject({
      acts: false,
      state: "standing-by",
      reason: "another-acts",
    });
    expect(held(copies)).toEqual([]);
    const told: boolean[] = [];
    copies.subscribe(() => told.push(copies.holds("home")));
    await p.env.advance(5_000);
    first.leave();
    expect(copies.self()).toMatchObject({ acts: true, state: "active", since: NOON + 5_000 });
    expect(held(copies)).toEqual([...EFFECTS]);
    expect(told).toEqual([true]);
  });

  it("let only the first of two cores on one registry act", () => {
    const p = place();
    const a = p.copy("hub");
    const b = p.copy("other");
    expect([a.self().acts, b.self().acts]).toEqual([true, false]);
    expect(a.others()).toEqual([b.self()]);
    expect(b.others()).toEqual([a.self()]);
  });

  it("leave the client effects to a copy of the earlier line, keeping the saves, the sync, the alerts and the history", () => {
    const p = place();
    const copies = p.copy("hub");
    const earlier = p.other({ edition: "", version: "3.4.2", acts: true, line: "earlier" });
    expect(held(copies)).toEqual(["settings", "sync", "alerts", "history"]);
    expect([...CLIENT_EFFECTS].some((e) => copies.holds(e))).toBe(false);
    earlier.leave();
    expect(held(copies)).toEqual([...EFFECTS]);
  });

  it("settle two that both act on the one that began first, or by edition and version", () => {
    const p = place();
    const copies = p.copy("hub");
    const late = p.other(acting("zeta", NOON + 1));
    expect(copies.self().acts).toBe(true);
    late.leave();
    p.other(acting("alpha", NOON));
    expect(copies.self()).toMatchObject({ acts: false, reason: "another-acts" });
    const q = place();
    const own = q.copy("hub");
    q.other(acting("zeta", NOON));
    expect(own.self().acts).toBe(true);
  });

  it("wait for a releasing copy's teardown, say once when it goes unconfirmed, and act at the withdrawal", async () => {
    const p = place();
    const first = p.other(acting("other"));
    const copies = p.copy("hub");
    first.set({ acts: false, state: "releasing" });
    expect(copies.self()).toMatchObject({ reason: "teardown-pending" });
    await p.env.advance(TEARDOWN_WAIT_MS);
    expect(copies.self()).toMatchObject({ acts: false, reason: "teardown-unconfirmed" });
    first.set({ acts: false, state: "releasing" });
    await p.env.advance(TEARDOWN_WAIT_MS);
    expect(p.log.entries.filter((e) => e.level === "warn")).toHaveLength(1);
    first.leave();
    expect(copies.self()).toMatchObject({ acts: true, state: "active" });
  });

  it("withdraw at the teardown of a copy that stands by, without releasing", () => {
    const p = place();
    const first = p.other(acting("other"));
    const copies = p.copy("hub");
    copies.release();
    expect(copies.self()).toMatchObject({ state: "standing-by" });
    copies.withdraw();
    first.leave();
    expect(copies.self()).toMatchObject({ state: "standing-by" });
    expect(held(copies)).toEqual([]);
  });
});

describe("following an effect", () => {
  it("starts and stops what holds it, and hears each gain", () => {
    const p = place();
    const first = p.other(acting("other"));
    const copies = p.copy("hub");
    const calls: string[] = [];
    const stop = whileHeld(copies, "home", () => {
      calls.push("start");
      return () => calls.push("stop");
    });
    const unheard = onGain(copies, "sync", () => calls.push("gained"));
    first.leave();
    const earlier = p.other({ edition: "", version: "3.4.2", acts: true, line: "earlier" });
    earlier.leave();
    stop();
    unheard();
    expect(calls).toEqual(["start", "gained", "stop", "start", "stop"]);
  });
});
