// @vitest-environment jsdom
import * as React from "react";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { BASE, drawPanel } from "../support/screens";
import { fakeTabSections } from "../support/tab-sections";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const LABEL = t("settings_profile_triggers_label");
const AREAS = ["quick-settings"];
// The level that draws every section of the panel.
const ADVANCED: Doc = { ...BASE, advancedModeEnabled: true };

// The client's switch as the place lends it, told apart from the library's own row.
function ClientSwitch(p: { label: string }) {
  return <div data-client-switch="">{p.label}</div>;
}

const lending = {
  components: { controls: { ToggleRow: ClientSwitch } },
  react: React,
};

const clientSwitches = (within: ParentNode) =>
  Array.from(within.querySelectorAll("[data-client-switch]")).map((row) => row.textContent);

const ownSwitch = (within: ParentNode) =>
  Array.from(within.querySelectorAll<HTMLElement>('[role="switch"]')).find(
    (row) => row.querySelector(".sh-row__label")?.textContent === LABEL,
  );

async function drawn(fields: Doc = ADVANCED) {
  const tabs = fakeTabSections();
  const p = await drawPanel(fields, {
    pages: true,
    ports: { ui: lending, tabSections: tabs.port },
  });
  return { p, tabs };
}

async function drawContent(content: unknown) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render((content as () => ReactNode)()));
  return { container, close: () => act(async () => root.unmount()) };
}

describe("the triggers' switch", () => {
  it("is the library's own row in the client's Quick Settings tab", async () => {
    const accepted = {
      ...ADVANCED,
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: AREAS,
      nativeIntegrationsConsented: AREAS,
    };
    const { p, tabs } = await drawn(accepted);
    const section = await drawContent(tabs.live.get("quick-settings")?.content);
    expect(ownSwitch(section.container)).toBeDefined();
    expect(clientSwitches(section.container)).toEqual([]);
    await section.close();
    await p.close();
  });

  it("is the library's own row in the panel, beside the client's switches", async () => {
    const { p } = await drawn();
    await p.openAll();
    expect(ownSwitch(p.container)).toBeDefined();
    expect(clientSwitches(p.container)).toContain(t("enabled"));
    expect(clientSwitches(p.container)).not.toContain(LABEL);
    await p.close();
  });

  it("is the library's own row on the settings page's Profiles tab", async () => {
    const { p } = await drawn();
    await p.drawPage("/deck-shelves/settings");
    expect(clientSwitches(p.page).length).toBeGreaterThan(0);
    const tab = Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]')).find((el) =>
      el.textContent?.includes(t("settings_card_profiles_title")),
    );
    await p.click(tab as HTMLElement);
    expect(ownSwitch(p.page)).toBeDefined();
    expect(clientSwitches(p.page)).not.toContain(LABEL);
    await p.close();
  });
});
