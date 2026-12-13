// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import type { QamAnchorReason } from "../../src/ports";
import { historyOf } from "../../src/presentation/native/history";
import { placeNative } from "../../src/presentation/native/place";
import type { Presentation } from "../../src/presentation/facade";
import { toast } from "../../src/presentation/toast";
import { BASE, drawPanel } from "../support/screens";
import { type FakeTabSections, fakeTabSections } from "../support/tab-sections";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const BOTH = ["quick-settings", "notifications"];
const ACCEPTED: Doc = {
  ...BASE,
  nativeIntegrationsEnabled: true,
  nativeIntegrationAreas: BOTH,
  nativeIntegrationsConsented: BOTH,
};

async function draw(fields: Doc = BASE, reason?: QamAnchorReason) {
  const tabs = fakeTabSections(reason);
  const p = await drawPanel(fields, { ports: { tabSections: tabs.port } });
  return { p, tabs };
}

type Panel = Awaited<ReturnType<typeof drawPanel>>;

const labels = (p: Panel) => p.rows().map(p.labelOf);

function switchIn(within: ParentNode, label: string): HTMLElement {
  const found = Array.from(within.querySelectorAll<HTMLElement>('[role="switch"]')).find(
    (row) => row.querySelector(".sh-row__label")?.textContent === label,
  );
  if (!found) throw new Error(`no switch "${label}"`);
  return found;
}

// Draws a section's content the way the client's tab calls it.
async function drawSection(tabs: FakeTabSections, id: string) {
  const content = tabs.live.get(id)?.content as (() => ReactNode) | undefined;
  if (!content) throw new Error(`no section ${id}`);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => {
    root.render(content());
  });
  return {
    container,
    async close() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("the Native integrations row", () => {
  it("is drawn right after Enabled, and not at all without the Tab sections port", async () => {
    const without = await drawPanel(BASE);
    expect(labels(without)).not.toContain(t("native_integrations_enabled"));
    await without.close();
    const { p } = await draw();
    const drawn = labels(p);
    expect(drawn.indexOf(t("native_integrations_enabled"))).toBe(drawn.indexOf(t("enabled")) + 1);
    expect(p.text()).toContain(t("native_integrations_desc"));
    expect(p.text()).not.toContain(t("native_integrations_manage"));
    await p.close();
  });

  it("asks first, then saves what was accepted in one save and adds the sections kept on", async () => {
    const { p, tabs } = await draw();
    await p.click(p.row(t("native_integrations_enabled")));
    expect(p.written).toHaveLength(0);
    const dialog = p.dialog();
    for (const key of [
      "native_consent_title",
      "native_consent_body",
      "native_consent_keep",
      "native_consent_restore",
      "native_consent_network",
    ])
      expect(dialog.textContent).toContain(t(key));
    await p.click(switchIn(dialog, t("native_consent_area_quick_settings")));
    await p.click(p.button(t("native_consent_accept"), dialog));
    expect(p.written).toHaveLength(1);
    expect(p.saved()).toMatchObject({
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: ["notifications"],
      nativeIntegrationsConsented: BOTH,
    });
    expect([...tabs.live.keys()]).toEqual(["notifications"]);
    await p.close();
    expect(tabs.live.size).toBe(0);
    expect(tabs.listeners()).toBe(0);
  });

  it("changes nothing when the dialog is cancelled", async () => {
    const { p, tabs } = await draw();
    await p.click(p.row(t("native_integrations_enabled")));
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.written).toHaveLength(0);
    expect(tabs.calls).toEqual([]);
    expect(document.querySelector(".ds-dialog-layer")?.textContent ?? "").not.toContain(
      t("native_consent_title"),
    );
    await p.close();
  });

  it("turns on again without a dialog when every area on was accepted", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, nativeIntegrationsEnabled: false });
    await p.click(p.row(t("native_integrations_enabled")));
    expect(p.saved()).toMatchObject({ nativeIntegrationsEnabled: true });
    expect(tabs.live.size).toBe(2);
    await p.close();
  });
});

describe("the integrations section", () => {
  it("counts the areas on and gives each its switch and status", async () => {
    const { p, tabs } = await draw(ACCEPTED);
    expect(p.text()).toContain(t("native_integrations_manage"));
    await p.openAll();
    expect(p.text().split(t("native_status_live")).length - 1).toBe(2);
    await p.click(p.row(t("native_area_quick_settings")));
    expect(p.saved()).toMatchObject({ nativeIntegrationAreas: ["notifications"] });
    expect([...tabs.live.keys()]).toEqual(["notifications"]);
    await p.close();
  });

  it("asks for an area that was never accepted, listing it alone", async () => {
    const { p, tabs } = await draw({
      ...ACCEPTED,
      nativeIntegrationAreas: ["notifications"],
      nativeIntegrationsConsented: ["notifications"],
    });
    await p.openAll();
    await p.click(p.row(t("native_area_quick_settings")));
    const dialog = p.dialog();
    expect(dialog.textContent).toContain(t("native_consent_area_quick_settings"));
    expect(dialog.textContent).not.toContain(t("native_consent_area_notifications"));
    await p.click(p.button(t("native_consent_accept"), dialog));
    expect(p.saved()).toMatchObject({
      nativeIntegrationAreas: ["notifications", "quick-settings"],
    });
    expect(tabs.live.size).toBe(2);
    await p.close();
  });

  it("tells why a section is away, and tries a failed one again", async () => {
    const { p, tabs } = await draw(ACCEPTED, "unsupported");
    await p.openAll();
    expect(p.text()).toContain(t("native_status_unsupported"));
    tabs.set("quick-settings", "top");
    tabs.set("notifications", "end", "pending");
    await p.flush();
    expect(p.text()).toContain(t("native_status_waiting"));
    tabs.end("quick-settings", { kind: "failed", failure: "thrown", detail: "boom" });
    await p.flush();
    expect(p.text()).toContain(t("native_status_failed"));
    await p.click(p.button(t("native_retry")));
    expect([...tabs.live.keys()]).toEqual(["quick-settings"]);
    await p.close();
  });

  it("tells a pause while Deck Shelves is off", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, enabled: false });
    await p.openAll();
    expect(p.text()).toContain(t("native_status_paused"));
    expect(tabs.live.size).toBe(0);
    await p.close();
  });
});

describe("hiding an area's rows from the panel", () => {
  it("hides the mirrored rows by their keys and reads partial from the column's eyes", async () => {
    const { p } = await draw({ ...ACCEPTED, qamHiddenToggles: ["profileDropdown"] });
    await p.openAll();
    expect(p.text()).toContain(t("native_hide_partial"));
    const [quickSettings] = p.rows().filter((r) => p.labelOf(r) === t("native_hide_from_panel"));
    if (!quickSettings) throw new Error("no hide row");
    await p.click(quickSettings);
    expect(p.saved()).toMatchObject({ qamHiddenToggles: ["profileDropdown", "profileTriggers"] });
    expect(labels(p)).not.toContain(t("settings_profile_triggers_label"));
    await p.close();
  });

  it("draws the mirrored rows while their section is away, and hides them once it is back", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, qamHiddenSections: ["behavior"] }, "pending");
    await p.openAll();
    expect(labels(p)).toContain(t("notifications_disabled_label"));
    expect(labels(p)).not.toContain(t("hide_recents"));
    expect(p.text()).toContain(t("native_hide_shown_meanwhile"));
    tabs.set("notifications", "end");
    await p.flush();
    expect(labels(p)).not.toContain(t("notifications_disabled_label"));
    expect(p.written).toHaveLength(0);
    await p.close();
  });
});

describe("the sections' content", () => {
  it("holds the active profile, the triggers switch and the profile a trigger holds", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, profileTriggersEnabled: true });
    const triggers = p.start.features?.triggers;
    if (triggers) triggers.held = () => "Docked";
    const section = await drawSection(tabs, "quick-settings");
    expect(tabs.live.get("quick-settings")?.label).toBe(t("native_section_quick_settings"));
    expect(section.container.textContent).toContain(t("profile_active_label"));
    expect(section.container.textContent).toContain("Held by a trigger: Docked");
    await p.click(switchIn(section.container, t("settings_profile_triggers_label")));
    expect(p.saved()).toMatchObject({ profileTriggersEnabled: false });
    await section.close();
    await p.close();
  });

  it("puts the sections in again under the new language's labels", async () => {
    const tabs = fakeTabSections();
    const p = await drawPanel(ACCEPTED, {
      ports: { tabSections: tabs.port },
      locale: "en-US",
      screens: {
        catalogs: async () => ({ native_section_notifications: "Notificações recentes" }),
      },
    });
    await p.setLocale("pt-BR");
    expect(tabs.calls.slice(2)).toEqual([
      'add notifications notifications end "Notificações recentes"',
    ]);
    expect(tabs.live.size).toBe(2);
    await p.close();
  });

  it("lists the newest five toasts of this activation and the silence switch", async () => {
    const { p } = await draw();
    const screen = p.screen();
    const tabs = fakeTabSections();
    await p.click(p.row(t("native_integrations_enabled")));
    await p.click(p.button(t("native_consent_accept"), p.dialog()));
    const stop = placeNative(screen, tabs.port, () => undefined);
    const empty = await drawSection(tabs, "notifications");
    expect(empty.container.textContent).toContain(t("native_history_empty"));
    await empty.close();
    let pressed = 0;
    for (let i = 1; i <= 7; i++)
      toast(screen, "info", `Toast ${i}`, undefined, { onActivate: () => pressed++ });
    const section = await drawSection(tabs, "notifications");
    const text = section.container.textContent ?? "";
    expect(text).toContain("Toast 7");
    expect(text).toContain("Toast 3");
    expect(text).not.toContain("Toast 2");
    expect(text.indexOf("Toast 7")).toBeLessThan(text.indexOf("Toast 3"));
    const entry = Array.from(section.container.querySelectorAll<HTMLElement>(".sh-row")).find(
      (row) => row.textContent?.includes("Toast 7"),
    );
    await act(async () => entry?.click());
    expect(pressed).toBe(1);
    await p.click(switchIn(section.container, t("notifications_disabled_label")));
    expect(p.saved()).toMatchObject({ notificationsDisabled: true });
    await section.close();
    stop();
    expect(tabs.live.size).toBe(0);
    await p.close();
  });
});

describe("the toasts' history", () => {
  it("keeps the newest 20 of one activation, newest first", () => {
    const facade = {} as Presentation;
    const history = historyOf(facade);
    for (let i = 0; i < 25; i++) history.add({ title: "T", body: `${i}`, kind: "info", at: i });
    expect(history.current()).toHaveLength(20);
    expect(history.current()[0]?.body).toBe("24");
    expect(historyOf(facade)).toBe(history);
    expect(historyOf({} as Presentation).current()).toEqual([]);
  });
});
