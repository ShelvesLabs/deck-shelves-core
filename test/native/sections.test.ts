import { describe, expect, it } from "vitest";
import { nativeSections } from "../../src/native/sections";
import { fakeTabSections } from "../support/tab-sections";

type Doc = Record<string, unknown>;

const ON: Doc = {
  enabled: true,
  nativeIntegrationsEnabled: true,
  nativeIntegrationAreas: ["quick-settings"],
  nativeIntegrationsConsented: ["quick-settings"],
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
  const statuses = () => sections.status("quick-settings");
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

describe("the section in the client's tab", () => {
  it("is added while the area is on, at its tab and anchor, with its label and content", () => {
    const { tabs, statuses } = start();
    expect(tabs.calls).toEqual(['add quick-settings quick-settings top "quick-settings (en)"']);
    expect(statuses()).toBe("live");
    const content = tabs.live.get("quick-settings")?.content as () => unknown;
    expect(content()).toBe("quick-settings");
  });

  it("is not added while the master, the area, the plugin, Safe Mode or another copy says no", () => {
    expect(start({ ...ON, nativeIntegrationsEnabled: false }).statuses()).toBe("off");
    expect(start({ ...ON, nativeIntegrationAreas: ["other"] }).statuses()).toBe("off");
    const { tabs, c, statuses } = start();
    c.change({ safeMode: true });
    expect(statuses()).toBe("paused");
    expect(tabs.live.size).toBe(0);
    c.change({ safeMode: false, doc: { ...ON, enabled: false } });
    expect(statuses()).toBe("paused");
    c.change({ doc: ON, holds: false });
    expect(statuses()).toBe("standing-by");
    expect(tabs.live.size).toBe(0);
    c.change({ holds: true });
    expect([...tabs.live.keys()]).toEqual(["quick-settings"]);
  });

  it("is removed when the area or the master turns off", () => {
    const { tabs, c } = start();
    c.change({ doc: { ...ON, nativeIntegrationAreas: [] } });
    expect(tabs.live.size).toBe(0);
    c.change({ doc: ON });
    c.change({ doc: { ...ON, nativeIntegrationsEnabled: false } });
    expect(tabs.live.size).toBe(0);
    expect(tabs.calls.filter((call) => call.startsWith("remove"))).toEqual([
      "remove quick-settings",
      "remove quick-settings",
    ]);
  });

  it("is added once a pending anchor is offered", () => {
    const { tabs, statuses } = start(ON, "pending");
    expect(statuses()).toBe("waiting");
    expect(tabs.listeners()).toBe(1);
    tabs.set("quick-settings", "top");
    expect(statuses()).toBe("live");
  });

  it("tells an unsupported tab, and any other reason as unavailable", () => {
    const { tabs, statuses } = start(ON, "unsupported");
    expect(statuses()).toBe("unsupported");
    tabs.set("quick-settings", "top", "conflict");
    expect(statuses()).toBe("unavailable");
  });

  it("comes back after ending unavailable when its anchor is offered again", () => {
    const { tabs, statuses } = start();
    tabs.set("quick-settings", "top", "not-found");
    tabs.end("quick-settings", { kind: "unavailable" });
    expect(statuses()).toBe("unavailable");
    tabs.set("quick-settings", "top");
    expect(statuses()).toBe("live");
  });

  it("stays out after failing until a retry or the area off and on", () => {
    const { tabs, c, sections, statuses } = start();
    tabs.end("quick-settings", { kind: "failed", failure: "thrown", detail: "boom" });
    tabs.set("quick-settings", "top");
    expect(statuses()).toBe("failed");
    sections.retry("quick-settings");
    expect(statuses()).toBe("live");
    tabs.end("quick-settings", { kind: "failed", failure: "other", detail: "" });
    c.change({ doc: { ...ON, nativeIntegrationAreas: [] } });
    c.change({ doc: ON });
    expect(statuses()).toBe("live");
  });

  it("is unavailable when the port refuses it", () => {
    const { tabs, c, statuses } = start({ ...ON, nativeIntegrationAreas: [] });
    tabs.port.add = () => {
      throw new Error("refused");
    };
    c.change({ doc: ON });
    expect(statuses()).toBe("unavailable");
  });

  it("is added again under its id when the language changes, and only then", () => {
    const { tabs, speak, sections } = start();
    sections.relabel();
    expect(tabs.calls).toHaveLength(1);
    speak("pt");
    expect(tabs.calls.slice(1)).toEqual([
      'add quick-settings quick-settings top "quick-settings (pt)"',
    ]);
    expect(tabs.live.size).toBe(1);
  });

  it("is kept once, with one subscription, through any number of switches", () => {
    const { tabs, c, sections } = start();
    for (let i = 0; i < 5; i++) {
      c.change({ doc: { ...ON, nativeIntegrationsEnabled: false } });
      c.change({ doc: ON });
    }
    expect(tabs.live.size).toBe(1);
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

  it("tells its listeners only when its status changes, and the panel draws its section meanwhile", () => {
    const { tabs, c, sections } = start();
    let told = 0;
    sections.subscribe(() => told++);
    c.change({ doc: { ...ON } });
    expect(told).toBe(0);
    expect(sections.meanwhile("quick-settings")).toBe(false);
    tabs.set("quick-settings", "top", "pending");
    tabs.end("quick-settings", { kind: "unavailable" });
    expect(told).toBe(1);
    expect(sections.meanwhile("quick-settings")).toBe(true);
    c.change({ doc: { ...ON, nativeIntegrationAreas: [] } });
    expect(sections.meanwhile("quick-settings")).toBe(false);
  });
});
