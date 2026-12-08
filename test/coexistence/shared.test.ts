// The copies' registry over one global object: every binding sees the others, never itself.
import { describe, expect, it } from "vitest";
import { sharedCoexistence } from "../../src/coexistence/shared";
import { runPortKit } from "../../src/port-kit";
import { PORTS_VERSION } from "../../src/port-set";
import type { CopyState } from "../../src/ports";

const copy = (edition: string, acts = true): CopyState => ({ edition, version: "3.5.0", acts });

describe("the copies' registry", () => {
  it("lists every other copy, the latest state of each, and tells the published ones", () => {
    const host = {};
    const a = sharedCoexistence(host);
    const b = sharedCoexistence(host);
    const heard: string[] = [];
    b.subscribe(() => heard.push("b"));
    a.subscribe(() => {
      throw new Error("a listener that throws");
    });
    a.subscribe(() => heard.push("a"));
    const first = a.publish(copy("one", false));
    const leaveB = b.publish(copy("two", false));
    a.publish(copy("one"));
    expect(a.others()).toEqual([copy("two", false)]);
    expect(b.others()).toEqual([copy("one")]);
    const c = sharedCoexistence(host);
    expect(c.others()).toEqual([copy("one"), copy("two", false)]);
    first();
    expect(c.others()).toHaveLength(2);
    leaveB();
    expect(a.others()).toEqual([]);
    expect(heard).toEqual(["a", "b", "a"]);
  });

  it("skips an entry another version left in a shape it cannot read", () => {
    const host: Record<symbol, unknown> = {};
    const a = sharedCoexistence(host);
    a.publish(copy("one"));
    (host[Symbol.for("deck-shelves/copies")] as unknown[]).push({ state: { acts: true } }, null);
    expect(sharedCoexistence(host).others()).toEqual([copy("one")]);
  });

  it("starts over when the global object holds something else under its key", () => {
    const host: Record<symbol, unknown> = { [Symbol.for("deck-shelves/copies")]: "broken" };
    const a = sharedCoexistence(host);
    a.publish(copy("one"));
    expect(sharedCoexistence(host).others()).toEqual([copy("one")]);
  });

  it("passes the port kit, and fails it when it lists the earlier line standing by", async () => {
    const host = {};
    const binding = sharedCoexistence(host);
    const failed = async (coexistence: object) =>
      (await runPortKit({ coexistence }, { statedVersion: PORTS_VERSION }))
        .filter((r) => !r.ok && r.check.startsWith("coexistence"))
        .map((r) => r.check);
    expect(await failed(binding)).toEqual([]);
    const kitOf = (state: CopyState) =>
      failed({ ...binding, others: () => [...binding.others(), state] });
    expect(await kitOf({ ...copy("3.4.2"), line: "earlier", state: "active" })).toEqual([]);
    expect(await kitOf({ ...copy("3.4.2", false), line: "earlier" })).toEqual([
      "coexistence never lists this copy among the others",
    ]);
    expect(await kitOf({ ...copy("other"), state: "asleep" as never })).toEqual([
      "coexistence never lists this copy among the others",
    ]);
  });
});
