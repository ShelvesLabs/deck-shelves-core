// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import type { QamAnchorReason } from "../../src/ports";
import { historyOf } from "../../src/presentation/native/history";
import { placeNative } from "../../src/presentation/native/place";
import type { Presentation } from "../../src/presentation/facade";
import { toast } from "../../src/presentation/toast";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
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

async function draw(fields: Doc = BASE, reason?: QamAnchorReason, options: PanelOptions = {}) {
  const tabs = fakeTabSections(reason);
  const p = await drawPanel(fields, { ...options, ports: { tabSections: tabs.port } });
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

function noticeIn(within: ParentNode, text: string): HTMLElement {
  const found = Array.from(within.querySelectorAll<HTMLElement>(".sh-notice")).find((row) =>
    row.querySelector(".sh-notice__body")?.textContent?.includes(text),
  );
  if (!found) throw new Error(`no notice "${text}"`);
  return found;
}

const dots = (within: ParentNode) => within.querySelectorAll(".sh-notice__dot").length;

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
    expect(p.row(t("native_integrations_enabled")).querySelector(".sh-row__desc")).toBeNull();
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
    tabs.set("notifications", "top", "pending");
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

describe("keeping an area only in the client's tab", () => {
  const hideRows = (p: Panel) =>
    p.rows().filter((r) => p.labelOf(r) === t("native_hide_from_panel"));

  it("takes the whole Profiles section out of the panel, the column's eye showing it hidden", async () => {
    const { p } = await draw(ACCEPTED);
    await p.openAll();
    const [quickSettings] = hideRows(p);
    if (!quickSettings) throw new Error("no hide row");
    await p.click(quickSettings);
    expect(p.written).toHaveLength(1);
    expect(p.saved()).toMatchObject({ qamHiddenSections: ["profiles"] });
    expect(labels(p)).not.toContain(t("settings_profile_triggers_label"));
    expect(p.text()).not.toContain(t("profile_section_title"));
    await p.close();
  });

  it("reads the Profiles section's eye in the column, and leaves the rows' own keys alone", async () => {
    const { p } = await draw({ ...ACCEPTED, qamHiddenToggles: ["profileDropdown"] });
    await p.openAll();
    const [quickSettings] = hideRows(p);
    expect(quickSettings?.getAttribute("aria-checked")).toBe("false");
    expect(p.text()).not.toContain(t("native_hide_partial"));
    await p.close();
    const hidden = await draw({ ...ACCEPTED, qamHiddenSections: ["profiles"] });
    await hidden.p.openAll();
    expect(hideRows(hidden.p)[0]?.getAttribute("aria-checked")).toBe("true");
    await hidden.p.click(hideRows(hidden.p)[0] as HTMLElement);
    expect(hidden.p.saved()).toMatchObject({ qamHiddenSections: [] });
    await hidden.p.openAll();
    expect(labels(hidden.p)).toContain(t("settings_profile_triggers_label"));
    await hidden.p.close();
  });

  it("draws the whole Profiles section while its section is away, and hides it once it is back", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, qamHiddenSections: ["profiles"] }, "pending");
    await p.openAll();
    expect(labels(p)).toContain(t("settings_profile_triggers_label"));
    expect(p.text()).toContain(t("profile_active_label"));
    tabs.set("quick-settings", "top");
    await p.flush();
    expect(labels(p)).not.toContain(t("settings_profile_triggers_label"));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("draws the silence row while its section is away, and hides it once it is back", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, qamHiddenSections: ["behavior"] }, "pending");
    await p.openAll();
    expect(labels(p)).toContain(t("notifications_disabled_label"));
    expect(labels(p)).not.toContain(t("hide_recents"));
    expect(p.text()).toContain(t("native_hide_shown_meanwhile"));
    tabs.set("notifications", "top");
    await p.flush();
    expect(labels(p)).not.toContain(t("notifications_disabled_label"));
    expect(p.written).toHaveLength(0);
    await p.close();
  });
});

describe("the sections' content", () => {
  it("holds one row with the active profile that opens the settings on Profiles", async () => {
    const { p, tabs } = await draw(
      { ...ACCEPTED, profileTriggersEnabled: true, activeProfileName: "Handheld" },
      undefined,
      { pages: true },
    );
    const triggers = p.start.features?.triggers;
    if (triggers) triggers.held = () => "Docked";
    const section = await drawSection(tabs, "quick-settings");
    expect(tabs.live.get("quick-settings")?.label).toBe(t("native_section_quick_settings"));
    const rows = section.container.querySelectorAll(".sh-row");
    expect(rows).toHaveLength(1);
    expect(section.container.textContent).toContain(t("native_qs_manage_profiles"));
    expect(section.container.textContent).toContain("Handheld");
    expect(section.container.textContent).toContain("Held by a trigger: Docked");
    expect(section.container.querySelector('[role="switch"]')).toBeNull();
    await act(async () => (rows[0] as HTMLElement).click());
    expect(p.opened).toEqual(["/deck-shelves/settings"]);
    await p.drawPage("/deck-shelves/settings");
    const selected = p.page.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    expect(selected).toContain(t("settings_card_profiles_title"));
    await section.close();
    await p.close();
  });

  it("puts the sections in again under the new language's labels", async () => {
    const tabs = fakeTabSections();
    const p = await drawPanel(ACCEPTED, {
      ports: { tabSections: tabs.port },
      locale: "en-US",
      screens: {
        catalogs: async () => ({ native_section_quick_settings: "Perfil" }),
      },
    });
    await p.setLocale("pt-BR");
    expect(tabs.calls.slice(2)).toEqual(['add quick-settings quick-settings top "Perfil"']);
    expect(tabs.live.size).toBe(2);
    await p.close();
  });

  it("goes at the top of Notifications under the plugin's name alone", async () => {
    const { p, tabs } = await draw(ACCEPTED);
    expect(tabs.live.get("notifications")).toMatchObject({ anchor: "top", label: "Deck Shelves" });
    await p.close();
  });

  it("lists the newest five toasts of this activation, the silence switch and its areas", async () => {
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
    const entry = noticeIn(section.container, "Toast 7");
    await act(async () => entry.querySelector<HTMLElement>(".sh-notice__main")?.click());
    expect(pressed).toBe(1);
    expect(section.container.querySelector(".ds-native-divider")).not.toBeNull();
    expect(() => switchIn(section.container, t("notifications_area_shelves"))).toThrow();
    await p.click(switchIn(section.container, t("notifications_disabled_label")));
    expect(p.saved()).toMatchObject({ notificationsDisabled: true });
    const silenced = switchIn(section.container, t("notifications_area_shelves"));
    expect(silenced.getAttribute("aria-checked")).toBe("true");
    await p.click(silenced);
    expect((p.saved().notificationsDisabledAreas as string[]).includes("shelves")).toBe(false);
    await section.close();
    stop();
    expect(tabs.live.size).toBe(0);
    await p.close();
  });
});

describe("the notices in the client's tab", () => {
  async function placed() {
    const { p } = await draw(ACCEPTED);
    await p.openAll();
    const screen = p.screen();
    const tabs = fakeTabSections();
    placeNative(screen, tabs.port, () => undefined);
    return { p, tabs, screen };
  }

  it("draws each as the client's own, the message under the plugin's name, Open only when it opens something", async () => {
    const { p, tabs, screen } = await placed();
    toast(screen, "info", "Plain");
    toast(screen, "success", "Opens", undefined, { onActivate: () => undefined });
    const section = await drawSection(tabs, "notifications");
    const plain = noticeIn(section.container, "Plain");
    expect(plain.querySelector(".sh-notice__title")?.textContent?.trim()).toBe("Deck Shelves");
    expect(plain.querySelector(".sh-notice__title svg")).not.toBeNull();
    expect(plain.querySelector(".sh-notice__body")?.textContent).toBe("Plain");
    expect(plain.querySelector(".sh-notice__time")?.textContent).not.toBe("");
    expect(plain.querySelector(".sh-notice__media svg")).not.toBeNull();
    expect(plain.querySelector(".sh-notice__actions")).toBeNull();
    const opens = noticeIn(section.container, "Opens");
    expect(opens.querySelector(".sh-notice__actions")?.textContent).toBe(t("native_notice_open"));
    await section.close();
    await p.close();
  });

  it("draws a new edition of the recap with the recap's icon by its title", async () => {
    const { p, tabs, screen } = await placed();
    toast(screen, "rewind", "Ready");
    toast(screen, "info", "Plain");
    const section = await drawSection(tabs, "notifications");
    const icon = (text: string) =>
      noticeIn(section.container, text).querySelector(".sh-notice__title svg")?.innerHTML;
    expect(icon("Ready")).toContain('points="11 19 2 12 11 5 11 19"');
    expect(icon("Plain")).not.toBe(icon("Ready"));
    await section.close();
    await p.close();
  });

  it("marks the new ones until the section closes, unless the dot is turned off", async () => {
    const { p, tabs, screen } = await placed();
    toast(screen, "info", "First");
    toast(screen, "info", "Second");
    const first = await drawSection(tabs, "notifications");
    expect(dots(first.container)).toBe(2);
    await first.close();
    toast(screen, "info", "Third");
    const again = await drawSection(tabs, "notifications");
    expect(dots(again.container)).toBe(1);
    expect(noticeIn(again.container, "Third").querySelector(".sh-notice__dot")).not.toBeNull();
    await again.close();
    await p.click(switchIn(document.body, t("native_unread_dot")));
    expect(p.saved()).toMatchObject({ notificationsUnreadDotHidden: true });
    toast(screen, "info", "Fourth");
    const off = await drawSection(tabs, "notifications");
    expect(dots(off.container)).toBe(0);
    await off.close();
    await p.close();
  });

  it("deletes one notice by its button and all of them by the list's", async () => {
    const { p, tabs, screen } = await placed();
    for (const body of ["One", "Two", "Three"]) toast(screen, "info", body);
    const section = await drawSection(tabs, "notifications");
    const two = noticeIn(section.container, "Two");
    await act(async () =>
      two.querySelector<HTMLElement>(`[aria-label="${t("native_notice_delete")}"]`)?.click(),
    );
    expect(() => noticeIn(section.container, "Two")).toThrow();
    expect(section.container.querySelectorAll(".sh-notice")).toHaveLength(2);
    const all = Array.from(section.container.querySelectorAll<HTMLElement>("button")).find(
      (button) => button.textContent === t("native_notices_delete_all"),
    );
    await act(async () => all?.click());
    expect(section.container.querySelectorAll(".sh-notice")).toHaveLength(0);
    expect(section.container.textContent).toContain(t("native_history_empty"));
    await section.close();
    await p.close();
  });

  it("tells the toast it is listed in the client's tab only while the panel leaves it there", async () => {
    const { p, screen } = await placed();
    toast(screen, "info", "Both");
    expect(p.toasts.at(-1)?.listedInClientTab).toBe(false);
    const notificationsRow = p
      .rows()
      .filter((r) => p.labelOf(r) === t("native_hide_from_panel"))[1];
    await p.click(notificationsRow as HTMLElement);
    expect(p.saved().qamHiddenToggles).toContain("notificationsDisabled");
    toast(screen, "info", "Tab only");
    expect(p.toasts.at(-1)?.listedInClientTab).toBe(true);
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
