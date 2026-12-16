// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import type { QamAnchorReason } from "../../src/ports";
import { toast } from "../../src/presentation/toast";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import { type FakeTabSections, fakeTabSections } from "../support/tab-sections";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const AREAS = ["quick-settings"];
const ACCEPTED: Doc = {
  ...BASE,
  nativeIntegrationsEnabled: true,
  nativeIntegrationAreas: AREAS,
  nativeIntegrationsConsented: AREAS,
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

  it("asks first, then saves what was accepted in one save and adds the section", async () => {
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
    expect(switchIn(dialog, t("native_consent_area_quick_settings")).ariaChecked).toBe("true");
    await p.click(p.button(t("native_consent_accept"), dialog));
    expect(p.written).toHaveLength(1);
    expect(p.saved()).toMatchObject({
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: AREAS,
      nativeIntegrationsConsented: AREAS,
    });
    expect([...tabs.live.keys()]).toEqual(AREAS);
    await p.close();
    expect(tabs.live.size).toBe(0);
    expect(tabs.listeners()).toBe(0);
  });

  it("accepts an area left off in the dialog without adding its section", async () => {
    const { p, tabs } = await draw();
    await p.click(p.row(t("native_integrations_enabled")));
    const dialog = p.dialog();
    await p.click(switchIn(dialog, t("native_consent_area_quick_settings")));
    await p.click(p.button(t("native_consent_accept"), dialog));
    expect(p.saved()).toMatchObject({
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: [],
      nativeIntegrationsConsented: AREAS,
    });
    expect(tabs.live.size).toBe(0);
    await p.close();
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
    expect(tabs.live.size).toBe(1);
    await p.close();
  });
});

describe("the integrations section", () => {
  it("counts the areas on and gives each its switch and status", async () => {
    const { p, tabs } = await draw(ACCEPTED);
    expect(p.text()).toContain(t("native_integrations_manage"));
    await p.openAll();
    expect(p.text().split(t("native_status_live")).length - 1).toBe(1);
    await p.click(p.row(t("native_area_quick_settings")));
    expect(p.saved()).toMatchObject({ nativeIntegrationAreas: [] });
    expect(tabs.live.size).toBe(0);
    await p.close();
  });

  it("asks for an area that was never accepted, listing it alone", async () => {
    const { p, tabs } = await draw({
      ...ACCEPTED,
      nativeIntegrationAreas: [],
      nativeIntegrationsConsented: [],
    });
    await p.openAll();
    await p.click(p.row(t("native_area_quick_settings")));
    const dialog = p.dialog();
    expect(dialog.querySelectorAll('[role="switch"]')).toHaveLength(1);
    expect(dialog.textContent).toContain(t("native_consent_area_quick_settings"));
    await p.click(p.button(t("native_consent_accept"), dialog));
    expect(p.saved()).toMatchObject({ nativeIntegrationAreas: AREAS });
    expect(tabs.live.size).toBe(1);
    await p.close();
  });

  it("tells why a section is away, and tries a failed one again", async () => {
    const { p, tabs } = await draw(ACCEPTED, "unsupported");
    await p.openAll();
    expect(p.text()).toContain(t("native_status_unsupported"));
    tabs.set("quick-settings", "top", "pending");
    await p.flush();
    expect(p.text()).toContain(t("native_status_waiting"));
    tabs.set("quick-settings", "top");
    await p.flush();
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
});

describe("the sections' content", () => {
  it("holds the profile choice, the triggers' switch, the held profile and a short row", async () => {
    const { p, tabs } = await draw({ ...ACCEPTED, profileTriggersEnabled: true }, undefined, {
      pages: true,
    });
    const triggers = p.start.features?.triggers;
    if (triggers) triggers.held = () => "Docked";
    const section = await drawSection(tabs, "quick-settings");
    expect(tabs.live.get("quick-settings")?.label).toBe(t("native_section_quick_settings"));
    const text = () => section.container.textContent ?? "";
    expect(text()).toContain(t("profile_active_label"));
    expect(text()).toContain("Held by a trigger: Docked");
    expect(text().indexOf(t("settings_profile_triggers_label"))).toBeLessThan(
      text().indexOf(t("native_qs_manage_profiles")),
    );
    await p.click(switchIn(section.container, t("settings_profile_triggers_label")));
    expect(p.saved()).toMatchObject({ profileTriggersEnabled: false });
    const manage = section.container.querySelector<HTMLElement>(".ds-short-row");
    expect(manage?.textContent).toContain(t("native_qs_manage_profiles"));
    expect(manage?.querySelector(".sh-row__icon svg, svg")).not.toBeNull();
    await act(async () => manage?.click());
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
    expect(tabs.calls.slice(1)).toEqual(['add quick-settings quick-settings top "Perfil"']);
    expect(tabs.live.size).toBe(1);
    await p.close();
  });
});

describe("a toast", () => {
  it("carries its kind's icon, the recap's own for a new edition", async () => {
    const { p } = await draw();
    const screen = p.screen();
    const drawn = async () => {
      const container = document.body.appendChild(document.createElement("div"));
      const root = createRoot(container);
      await act(async () => root.render(p.toasts.at(-1)?.icon as ReactNode));
      const markup = container.innerHTML;
      await act(async () => root.unmount());
      container.remove();
      return markup;
    };
    toast(screen, "rewind", "Ready");
    const rewind = await drawn();
    expect(rewind).toContain('points="11 19 2 12 11 5 11 19"');
    toast(screen, "info", "Plain");
    expect(await drawn()).not.toBe(rewind);
    await p.close();
  });
});
