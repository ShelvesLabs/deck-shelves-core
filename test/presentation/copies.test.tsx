// @vitest-environment jsdom
// The Home, the app menu's entries and the client's idle timeouts belong to the copy that holds them.
import { act } from "react";
import { describe, expect, it } from "vitest";
import { sharedCoexistence } from "../../src/coexistence/shared";
import type { CopyState } from "../../src/ports";
import { byName, drawHome } from "../support/rows";

const ACTING: CopyState = {
  edition: "other",
  version: "3.5.0",
  acts: true,
  state: "active",
  since: 0,
};
const EARLIER: CopyState = { edition: "", version: "3.4.2", acts: true, line: "earlier" };

async function beside(
  fields: Record<string, unknown>,
  idle?: { onPower: number; onBattery: number },
) {
  const registry = {};
  const leave = sharedCoexistence(registry).publish(ACTING);
  const menu: string[] = [];
  const h = await drawHome(fields, {
    idle,
    ports: {
      coexistence: sharedCoexistence(registry),
      appMenu: {
        entries() {
          menu.push("given");
          return () => menu.push("taken");
        },
      },
    },
  });
  const later = async (ms: number) => {
    await act(async () => {
      await h.env.advance(ms);
    });
    await h.flush();
  };
  return { h, menu, leave, later, registry };
}

describe("a copy that stands by", () => {
  it("mounts no area and gives no entries until it acts, and takes both back for the earlier line", async () => {
    const { h, menu, leave, later, registry } = await beside({
      enabled: true,
      hideRecents: true,
      shelves: [byName("a")],
    });
    expect(h.areas()).toHaveLength(0);
    expect([...h.hidden]).toEqual([]);
    expect(menu).toEqual([]);
    leave();
    await later(0);
    expect(h.areas().filter((a) => !a.removed)).toHaveLength(1);
    expect(menu).toEqual(["given"]);
    const gone = sharedCoexistence(registry).publish(EARLIER);
    await later(0);
    expect(h.areas().every((a) => a.removed)).toBe(true);
    expect(menu).toEqual(["given", "taken"]);
    gone();
    await h.close();
  });

  it("leaves the client's idle timeouts alone until it holds the Home", async () => {
    const { h, leave, later } = await beside(
      { enabled: true, screensaverShelvesEnabled: true, shelves: [byName("a")] },
      { onPower: 300, onBattery: 120 },
    );
    await later(1_000);
    expect(h.idleWrites).toEqual([]);
    leave();
    await later(1_000);
    expect(h.idleWrites).toEqual([{ onPower: 0, onBattery: 0 }]);
    await h.close();
  });
});
