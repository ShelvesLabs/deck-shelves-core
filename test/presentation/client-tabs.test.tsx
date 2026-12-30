// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { QamAnchorReason, QamSection, QamSectionAnchor, QamTab } from "../../src/ports";
import { tabSectionsOver } from "../../src/presentation/native/client-tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Offer = true | QamAnchorReason;

// The client's tabs as an edition hands them over: every anchor offered unless a test says why
// not, and what each anchor draws now.
function fakeClient() {
  const offers = new Map<string, Offer>();
  const listeners = new Set<() => void>();
  const drawn = new Map<string, unknown>();
  const asked = vi.fn();
  const client = {
    offer(tab: QamTab, anchor: QamSectionAnchor): Offer {
      asked();
      return offers.get(`${tab}/${anchor}`) ?? true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    draw(tab: QamTab, anchor: QamSectionAnchor, node: unknown) {
      if (node === null) drawn.delete(`${tab}/${anchor}`);
      else drawn.set(`${tab}/${anchor}`, node);
    },
  };
  return {
    client,
    drawn,
    asked,
    set(place: string, offer: Offer) {
      offers.set(place, offer);
      for (const listener of Array.from(listeners)) listener();
    },
  };
}

const SECTION: QamSection = {
  id: "profile",
  tab: "quick-settings",
  anchor: "top",
  label: "Profile",
  content: () => <button type="button">Pick</button>,
};

const roots: ReturnType<typeof createRoot>[] = [];

async function render(node: unknown): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node as ReactNode));
  return host;
}

const settled = () => act(async () => {});

function start() {
  const c = fakeClient();
  const warn = vi.fn();
  const log = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
  const over = tabSectionsOver(c.client, { owner: "Deck Shelves", log });
  return { ...c, ...over, warn };
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("the Tab sections port over the client's tabs", () => {
  it("asks nothing before its first use, then answers each tab in on-screen order", () => {
    const t = start();
    expect(t.asked).not.toHaveBeenCalled();
    t.set("performance/after-overlay-level", "not-found");
    t.set("help/top", "unsupported");
    t.set("help/end", "unsupported");
    expect(t.port.anchors("quick-settings")).toEqual({ anchors: ["top", "end"], reasons: {} });
    expect(t.port.anchors("performance")).toEqual({
      anchors: ["top", "before-overlay-level", "end"],
      reasons: { "after-overlay-level": "not-found" },
    });
    expect(t.port.anchors("help")).toEqual({
      anchors: [],
      reasons: { top: "unsupported", end: "unsupported" },
    });
    expect(t.port.anchors("voice-chat" as QamTab)).toEqual({ anchors: [], reasons: {} });
  });

  it("takes a section before the overlay level, on the performance tab alone", () => {
    const t = start();
    const before = { ...SECTION, anchor: "before-overlay-level" } as const;
    expect(() => t.port.add({ ...before, tab: "help" })).toThrow("a tab and one of");
    t.port.add({ ...before, tab: "performance" }).remove();
  });

  it("refuses a section by its first fault, an anchor not offered by its reason, and a fifth", () => {
    const t = start();
    t.set("notifications/end", "pending");
    t.port.anchors("notifications");
    const refused = (section: Partial<QamSection>) => () =>
      t.port.add({ ...SECTION, ...section } as QamSection);
    expect(refused({ id: " ", label: "" })).toThrow("an id of 1 to 64 code points");
    expect(refused({ id: "x".repeat(65) })).toThrow("an id of 1 to 64 code points");
    expect(refused({ tab: "help", anchor: "after-overlay-level" })).toThrow("a tab and one of");
    expect(refused({ label: "y".repeat(61) })).toThrow("a label of 1 to 60 code points");
    expect(refused({ content: undefined })).toThrow("content");
    expect(refused({ ready: "yes" as unknown as boolean })).toThrow("a ready flag");
    expect(refused({ tab: "notifications", anchor: "end" })).toThrow("(pending)");
    for (const id of ["a", "b", "c", "d"]) t.port.add({ ...SECTION, id });
    expect(refused({ id: "e" })).toThrow("4 live sections");
    expect(() => t.port.add({ ...SECTION, id: "d", label: "Again" })).not.toThrow();
    expect(t.drawn.size).toBe(1);
  });

  it("draws each anchor's ready sections in the order added, under titles with the plugin's name", async () => {
    const t = start();
    t.port.add({ ...SECTION, id: "one", label: "Layouts" });
    const later = t.port.add({ ...SECTION, id: "two", label: "<b>x</b>", ready: false });
    t.port.add({ ...SECTION, id: "three", tab: "notifications", anchor: "end", label: "Recent" });
    let host = await render(t.drawn.get("quick-settings/top"));
    expect(Array.from(host.querySelectorAll("section")).map((s) => s.ariaLabel)).toEqual([
      "Layouts",
    ]);
    expect(host.textContent).toBe("LayoutsDeck ShelvesPick");

    later.markReady();
    host = await render(t.drawn.get("quick-settings/top"));
    expect(Array.from(host.querySelectorAll("section")).map((s) => s.ariaLabel)).toEqual([
      "Layouts",
      "<b>x</b>",
    ]);
    expect(host.querySelector("b")).toBeNull();
    expect(t.drawn.has("notifications/end")).toBe(true);
  });

  it("draws the plugin's name once over a section titled with it", async () => {
    const t = start();
    t.port.add({ ...SECTION, tab: "notifications", label: "Deck Shelves" });
    const host = await render(t.drawn.get("notifications/top"));
    expect(host.textContent).toBe("Deck ShelvesPick");
  });

  it("replaces a section's content in place, and takes an anchor away once its last section ends", async () => {
    const t = start();
    const status = vi.fn();
    const handle = t.port.add({ ...SECTION, onStatus: status });
    expect(handle.update(<i>new</i>)).toBe(true);
    const host = await render(t.drawn.get("quick-settings/top"));
    expect(host.querySelector("i")?.textContent).toBe("new");
    expect(() => handle.update(null)).toThrow("content");

    handle.remove();
    handle.remove();
    await settled();
    expect(t.drawn.has("quick-settings/top")).toBe(false);
    expect(handle.update(<i>late</i>)).toBe(false);
    expect(status).not.toHaveBeenCalled();
  });

  it("ends a replaced section without a status, its handle doing nothing after", () => {
    const t = start();
    const status = vi.fn();
    const first = t.port.add({ ...SECTION, onStatus: status });
    t.port.add({ ...SECTION, tab: "notifications", anchor: "end" });
    expect(first.update(<i>old</i>)).toBe(false);
    expect(Array.from(t.drawn.keys())).toEqual(["notifications/end"]);
    expect(status).not.toHaveBeenCalled();
  });

  it("ends the sections of an anchor that stops being offered, then tells the listeners once", async () => {
    const t = start();
    const heard = vi.fn();
    t.port.onChange(heard);
    const top = vi.fn();
    const end = vi.fn();
    t.port.add({ ...SECTION, id: "top", onStatus: top });
    t.port.add({ ...SECTION, id: "end", anchor: "end", onStatus: end });
    t.port.add({ ...SECTION, id: "bell", tab: "notifications", anchor: "end" });

    t.set("quick-settings/top", "pending");
    t.set("quick-settings/end", "not-found");
    t.set("quick-settings/end", "not-found");
    await settled();
    expect(top).toHaveBeenCalledWith({ kind: "unavailable" });
    expect(end).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "failed", failure: "not-found" }),
    );
    expect(heard.mock.calls).toEqual([
      ["quick-settings", { anchors: ["end"], reasons: { top: "pending" } }],
      ["quick-settings", { anchors: [], reasons: { top: "pending", end: "not-found" } }],
    ]);
    expect(Array.from(t.drawn.keys())).toEqual(["notifications/end"]);
  });

  it("keeps a throwing listener or status callback to the log", async () => {
    const t = start();
    t.port.onChange(() => {
      throw new Error("listener");
    });
    const second = vi.fn();
    t.port.onChange(second);
    t.port.add({
      ...SECTION,
      onStatus: () => {
        throw new Error("callback");
      },
    });
    t.set("quick-settings/top", "paused");
    await settled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(t.warn.mock.calls.map(([what]) => what)).toEqual([
      "a listener of the tab sections threw",
      "a section's status callback threw",
    ]);
  });

  it("ends a section whose content throws alone, with the thrown status", async () => {
    const t = start();
    const status = vi.fn();
    const Broken = () => {
      throw new Error("drawn");
    };
    t.port.add({ ...SECTION, id: "broken", content: () => <Broken />, onStatus: status });
    t.port.add({ ...SECTION, id: "fine", label: "Fine" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render(t.drawn.get("quick-settings/top"));
    await settled();
    expect(status).toHaveBeenCalledWith(expect.objectContaining({ failure: "thrown" }));
    const host = await render(t.drawn.get("quick-settings/top"));
    expect(Array.from(host.querySelectorAll("section")).map((s) => s.ariaLabel)).toEqual(["Fine"]);
    vi.restoreAllMocks();
  });

  it("ends every section without a status at stop, and offers nothing after", async () => {
    const t = start();
    const status = vi.fn();
    t.port.add({ ...SECTION, onStatus: status });
    t.stop();
    await settled();
    expect(t.drawn.size).toBe(0);
    expect(status).not.toHaveBeenCalled();
    t.set("quick-settings/top", "pending");
    expect(t.port.anchors("quick-settings")).toEqual({ anchors: [], reasons: {} });
  });
});
