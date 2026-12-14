import { describe, expect, it } from "vitest";
import { nativeSections } from "../../src/native/sections";
import { fakeTabSections } from "../support/tab-sections";

type Doc = Record<string, unknown>;

const ON: Doc = {
  enabled: true,
  nativeIntegrationsEnabled: true,
  nativeIntegrationAreas: ["quick-settings", "notifications"],
  nativeIntegrationsConsented: ["quick-settings", "notifications"],
};

function conditions(doc: Doc = ON) {
  const state = { doc, safeMode: false, holds: true };
  const listeners = new Set<() => void>();
  return {
    state,
    change(next: Partial<typeof state>) {
      Object.assign(state, next);
      for (const listener of [...listeners]) listener();
    },
    read: {
      document: () => state.doc,
      safeMode: () => state.safeMode,
      holds: () => state.holds,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
}

function start(doc?: Doc, reason?: Parameters<typeof fakeTabSections>[0]) {
  const tabs = fakeTabSections(reason);
  const c = conditions(doc);
  let language = "en";
  const sections = nativeSections({
    port: tabs.port,
    conditions: c.read,
    label: (area) => `${area} (${language})`,
    content: (area) => () => area,
  });
  const statuses = () => [sections.status("quick-settings"), sections.status("notifications")];
  return {
    tabs,
    c,
    sections,
    statuses,
    speak(next: string) {
      language = next;
      sections.relabel();
    },
  };
}

describe("the sections in the client's tabs", () => {
  it("adds one section per area on, at its tab and anchor, with its label and content", () => {
    const { tabs, statuses } = start();
    expect(tabs.calls).toEqual([
      'add quick-settings quick-settings top "quick-settings (en)"',
      'add notifications notifications top "notifications (en)"',
    ]);
    expect(statuses()).toEqual(["live", "live"]);
    const content = tabs.live.get("notifications")?.content as () => unknown;
    expect(content()).toBe("notifications");
  });

  it("adds nothing while the master, the area, the plugin, Safe Mode or another copy says no", () => {
    expect(start({ ...ON, nativeIntegrationsEnabled: false }).statuses()).toEqual(["off", "off"]);
    const one = start({ ...ON, nativeIntegrationAreas: ["notifications"] });
    expect(one.statuses()).toEqual(["off", "live"]);
    const { tabs, c, statuses } = start();
    c.change({ safeMode: true });
    expect(statuses()).toEqual(["paused", "paused"]);
    expect(tabs.live.size).toBe(0);
    c.change({ safeMode: false, doc: { ...ON, enabled: false } });
    expect(statuses()).toEqual(["paused", "paused"]);
    c.change({ doc: ON, holds: false });
    expect(statuses()).toEqual(["standing-by", "standing-by"]);
    expect(tabs.live.size).toBe(0);
    c.change({ holds: true });
    expect([...tabs.live.keys()]).toEqual(["quick-settings", "notifications"]);
  });

  it("removes only the area turned off, and the master's off removes both", () => {
    const { tabs, c } = start();
    c.change({ doc: { ...ON, nativeIntegrationAreas: ["notifications"] } });
    expect([...tabs.live.keys()]).toEqual(["notifications"]);
    c.change({ doc: { ...ON, nativeIntegrationsEnabled: false } });
    expect(tabs.live.size).toBe(0);
    expect(tabs.calls.filter((call) => call.startsWith("remove"))).toEqual([
      "remove quick-settings",
      "remove notifications",
    ]);
  });

  it("waits for a pending anchor and adds the section once it is offered", () => {
    const { tabs, statuses } = start(ON, "pending");
    expect(statuses()).toEqual(["waiting", "waiting"]);
    expect(tabs.listeners()).toBe(1);
    tabs.set("notifications", "top");
    expect(statuses()).toEqual(["waiting", "live"]);
  });

  it("tells an unsupported tab, and any other reason as unavailable", () => {
    const { tabs, statuses } = start(ON, "unsupported");
    expect(statuses()).toEqual(["unsupported", "unsupported"]);
    tabs.set("quick-settings", "top", "conflict");
    expect(statuses()).toEqual(["unavailable", "unsupported"]);
  });

  it("brings back a section that ended unavailable when its anchor is offered again", () => {
    const { tabs, statuses } = start();
    tabs.set("notifications", "top", "not-found");
    tabs.end("notifications", { kind: "unavailable" });
    expect(statuses()).toEqual(["live", "unavailable"]);
    tabs.set("notifications", "top");
    expect(statuses()).toEqual(["live", "live"]);
  });

  it("leaves a failed section out until a retry or the area off and on", () => {
    const { tabs, c, sections, statuses } = start();
    tabs.end("quick-settings", { kind: "failed", failure: "thrown", detail: "boom" });
    tabs.set("quick-settings", "top");
    expect(statuses()).toEqual(["failed", "live"]);
    sections.retry("quick-settings");
    expect(statuses()).toEqual(["live", "live"]);
    tabs.end("quick-settings", { kind: "failed", failure: "other", detail: "" });
    c.change({ doc: { ...ON, nativeIntegrationAreas: ["notifications"] } });
    c.change({ doc: ON });
    expect(statuses()).toEqual(["live", "live"]);
  });

  it("tells a section the port refused as unavailable", () => {
    const { tabs, c, statuses } = start({ ...ON, nativeIntegrationAreas: [] });
    tabs.port.add = () => {
      throw new Error("refused");
    };
    c.change({ doc: ON });
    expect(statuses()).toEqual(["unavailable", "unavailable"]);
  });

  it("adds a section again under its id when the language changes, and only then", () => {
    const { tabs, speak, sections } = start();
    sections.relabel();
    expect(tabs.calls).toHaveLength(2);
    speak("pt");
    expect(tabs.calls.slice(2)).toEqual([
      'add quick-settings quick-settings top "quick-settings (pt)"',
      'add notifications notifications top "notifications (pt)"',
    ]);
    expect(tabs.live.size).toBe(2);
  });

  it("keeps at most one section per area and one subscription through any number of switches", () => {
    const { tabs, c, sections } = start();
    for (let i = 0; i < 5; i++) {
      c.change({ doc: { ...ON, nativeIntegrationsEnabled: false } });
      c.change({ doc: ON });
    }
    expect(tabs.live.size).toBe(2);
    expect(tabs.listeners()).toBe(1);
    c.change({ doc: { ...ON, nativeIntegrationsEnabled: false } });
    expect(tabs.listeners()).toBe(0);
    c.change({ doc: ON });
    sections.stop();
    expect(tabs.live.size).toBe(0);
    expect(tabs.listeners()).toBe(0);
    c.change({ doc: { ...ON } });
    expect(tabs.live.size).toBe(0);
  });

  it("tells its listeners only when a status changes, and shows the mirrored rows meanwhile", () => {
    const { tabs, c, sections } = start();
    let told = 0;
    sections.subscribe(() => told++);
    c.change({ doc: { ...ON } });
    expect(told).toBe(0);
    expect(sections.meanwhile("notifications")).toBe(false);
    tabs.set("notifications", "top", "pending");
    tabs.end("notifications", { kind: "unavailable" });
    expect(told).toBe(1);
    expect(sections.meanwhile("notifications")).toBe(true);
    c.change({ doc: { ...ON, nativeIntegrationAreas: ["quick-settings"] } });
    expect(sections.meanwhile("notifications")).toBe(false);
  });
});
