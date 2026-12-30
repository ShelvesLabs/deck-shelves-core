// @vitest-environment jsdom
import { act } from "react";
import React from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { BASE, drawPanel } from "../support/screens";
import { fakeTabSections } from "../support/tab-sections";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const labels = (root: ParentNode) =>
  Array.from(root.querySelectorAll(".sh-row__label")).map((l) => l.textContent ?? "");
const headers = (root: ParentNode) =>
  Array.from(root.querySelectorAll(".sh-collapsible__title")).map((h) => h.textContent ?? "");

async function openSections(root: HTMLElement, click: (e: HTMLElement) => Promise<void>) {
  for (const header of Array.from(
    root.querySelectorAll<HTMLElement>('.sh-collapsible__main[aria-expanded="false"]'),
  ))
    await click(header);
}

// Everything that draws more rows: every native area on and accepted, and every switch with rows
// under it.
const EVERYTHING_ON = {
  nativeIntegrationsEnabled: true,
  nativeIntegrationsConsented: ["quick-settings"],
  nativeIntegrationAreas: ["quick-settings"],
  advancedModeEnabled: true,
  smartShelvesEnabled: true,
  hideRecents: true,
  onlineFeaturesEnabled: true,
  onlinePrivacyAccepted: true,
  onlineHideOwnedGames: true,
  onlineHideOwnedNonSteam: true,
  globalEnableDescription: true,
  globalEnableLogo: true,
};

const NATIVE_ROWS = [
  "native_integrations_enabled",
  "native_area_quick_settings",
  "native_hide_from_panel",
];

const EYE = ".sh-circle-btn[aria-pressed]";
const SECTION_EYE = `> .sh-collapsible__header .sh-collapsible__after ${EYE}`;
const rowLabel = (row: Element) =>
  row.querySelector(".sh-row__label")?.textContent ?? row.className;
// A row's own eye, or the one of the rows hidden with it.
const eyed = (row: Element) =>
  row.querySelector(`:scope > .sh-row__after ${EYE}`) !== null ||
  row.closest(".ds-hide-row")?.querySelector(`:scope > ${EYE}`) != null;

async function openAllSections(root: HTMLElement, click: (e: HTMLElement) => Promise<void>) {
  while (root.querySelector('.sh-collapsible__main[aria-expanded="false"]'))
    await openSections(root, click);
}

describe("the column beside the panel", () => {
  it("puts one tab and opens and closes it from the panel's row", async () => {
    const p = await drawPanel(BASE, { sidecar: true });
    expect(p.tabs.at(-1)?.map((tab) => [tab.id, tab.title])).toEqual([
      ["general", t("settings_title")],
    ]);
    const row = p.button(t("qam_sidecar_toggle"), p.container);
    const order = labels(p.container);
    expect(order.indexOf(t("interface_level"))).toBe(order.indexOf(t("enabled")) + 1);
    expect(order.indexOf(t("qam_sidecar_toggle"))).toBe(order.indexOf(t("interface_level")) + 1);
    await p.click(row);
    await p.click(row);
    expect(p.columnCalls).toEqual(["open general", "close"]);
    await p.close();
    expect(p.columnCalls.at(-1)).toBe("removed");
  });

  it("draws Native integrations after its row, and first in the column with its eyes", async () => {
    const tabs = fakeTabSections();
    const on = { ...BASE, advancedModeEnabled: true, nativeIntegrationsEnabled: true };
    const p = await drawPanel(on, { sidecar: true, ports: { tabSections: tabs.port } });
    const order = labels(p.container);
    const column = order.indexOf(t("qam_sidecar_toggle"));
    expect(order.indexOf(t("native_integrations_enabled"))).toBe(column + 1);
    await p.drawColumn();
    const inColumn = labels(p.column);
    expect(inColumn[0]).toBe(t("native_integrations_enabled"));
    const manage = Array.from(p.column.querySelectorAll<HTMLElement>(".sh-collapsible")).find((c) =>
      c.textContent?.includes(t("native_integrations_manage")),
    );
    expect(manage?.querySelector(".sh-collapsible__after .sh-circle-btn")).not.toBeNull();
    await p.click(manage?.querySelector(".sh-collapsible__main") as HTMLElement);
    expect(labels(p.column)).toContain(t("native_area_quick_settings"));
    await p.close();
  });

  it("gives every row and every section of the General tab its eye", async () => {
    const tabs = fakeTabSections();
    const doc = {
      ...BASE,
      ...EVERYTHING_ON,
      shelves: [{ id: "a", title: "A", enabled: true, source: { type: "tab", tab: "all" } }],
    };
    const p = await drawPanel(doc, { sidecar: true, ports: { tabSections: tabs.port } });
    await p.drawColumn();
    await openAllSections(p.column, p.click);
    const tab = p.column.querySelector(".ds-general-tab") as HTMLElement;
    const rows = Array.from(tab.querySelectorAll<HTMLElement>(".sh-row"));
    const sections = Array.from(tab.querySelectorAll<HTMLElement>(".sh-collapsible"));
    expect(labels(tab)).toEqual(expect.arrayContaining(NATIVE_ROWS.map(t)));
    expect(rows.filter((row) => !eyed(row)).map((row) => rowLabel(row))).toEqual([]);
    expect(sections.length).toBeGreaterThanOrEqual(11);
    const blind = sections.filter((s) => !s.querySelector(`:scope ${SECTION_EYE}`));
    expect(blind.map((s) => s.querySelector(".sh-collapsible__title")?.textContent)).toEqual([]);
    await p.close();
  });

  it("draws the copies' switch and cleaning under the sync's row, hidden from the panel by its eye", async () => {
    const held = new Map<string, string>();
    const roamingStorage = {
      read: async (key: string) => held.get(key),
      write: async (key: string, value: string) => void held.set(key, value),
      remove: async (key: string) => void held.delete(key),
    };
    const doc = { ...BASE, advancedModeEnabled: true, cloudSyncEnabled: true };
    const p = await drawPanel(doc, { sidecar: true, ports: { roamingStorage } });
    await p.env.advance(2_000);
    await act(async () => p.screen().facade.accounts.resumeSync());
    await p.drawColumn();
    await openAllSections(p.column, p.click);
    const row = Array.from(p.column.querySelectorAll<HTMLElement>(".sh-row")).find(
      (r) => rowLabel(r) === t("cloud_sync_keep_latest"),
    );
    expect(row && eyed(row)).toBe(true);
    expect(p.column.textContent).toContain(t("cloud_sync_clean_now"));
    await p.openAll();
    expect(p.container.textContent).toContain(t("cloud_sync_clean_now"));
    await p.click(row?.querySelector(EYE) as HTMLElement);
    expect(p.saved().qamHiddenToggles).toEqual(["cloudSyncKeepLatestOnly"]);
    expect(p.container.textContent).not.toContain(t("cloud_sync_clean_now"));
    expect(p.column.textContent).toContain(t("cloud_sync_clean_now"));
    await p.close();
  });

  it("leaves Native integrations' hidden rows and section out of the panel", async () => {
    const tabs = fakeTabSections();
    const doc = {
      ...BASE,
      ...EVERYTHING_ON,
      qamHiddenToggles: ["nativeHideQuickSettings"],
    };
    const p = await drawPanel(doc, { ports: { tabSections: tabs.port } });
    await p.openAll();
    const shown = labels(p.container);
    expect(shown).toContain(t("native_area_quick_settings"));
    expect(shown).not.toContain(t("native_hide_from_panel"));
    await p.close();
    const area = await drawPanel(
      { ...doc, qamHiddenToggles: ["nativeAreaQuickSettings"] },
      { ports: { tabSections: tabs.port } },
    );
    await area.openAll();
    for (const key of ["native_area_quick_settings", "native_hide_from_panel"])
      expect(labels(area.container)).not.toContain(t(key));
    await area.close();
    const hidden = await drawPanel(
      {
        ...doc,
        qamHiddenToggles: ["nativeIntegrationsEnabled"],
        qamHiddenSections: ["nativeIntegrations"],
      },
      { ports: { tabSections: tabs.port } },
    );
    expect(labels(hidden.container)).not.toContain(t("native_integrations_enabled"));
    expect(headers(hidden.container)).not.toContain(t("native_integrations_manage"));
    await hidden.close();
  });

  it("closes before a shelf row's menu opens as the client's, and stays for the library's own", async () => {
    const opened: string[] = [];
    const MenuItem = () => null;
    const choice = {
      openMenu: () => opened.push("menu"),
      ActionMenu: MenuItem,
      ActionMenuItem: MenuItem,
    };
    const doc = {
      ...BASE,
      shelves: [{ id: "a", title: "A", enabled: true, source: { type: "tab", tab: "all" } }],
    };
    const p = await drawPanel(doc, {
      sidecar: true,
      ports: { ui: { components: { choice }, react: React } },
    });
    await p.click(p.button(t("qam_sidecar_toggle"), p.container));
    await p.click(p.button(t("actions"), p.container));
    expect(p.columnCalls).toEqual(["open general", "close"]);
    expect(opened).toEqual(["menu"]);
    await p.click(p.button(t("qam_sidecar_toggle"), p.container));
    await p.click(p.container.querySelector("[data-sh-reorder-target]") as HTMLElement);
    expect(p.columnCalls).toEqual(["open general", "close", "open general", "close"]);
    expect(opened).toEqual(["menu", "menu"]);
    await p.close();
    const own = await drawPanel(doc, { sidecar: true });
    await own.click(own.button(t("qam_sidecar_toggle"), own.container));
    await own.click(own.button(t("actions"), own.container));
    expect(own.columnCalls).toEqual(["open general"]);
    expect(own.container.querySelector('[role="menuitem"]')).not.toBeNull();
    await own.close();
  });

  it("puts the tab and the back control's label again when the client's language changes", async () => {
    const p = await drawPanel(BASE, {
      sidecar: true,
      locale: "en-US",
      screens: {
        catalogs: async () => ({ settings_title: "Exibir ou ocultar", sidecar_back: "Voltar" }),
      },
    });
    await p.setLocale("pt-BR");
    expect(p.tabs.map((put) => put[0]?.title)).toEqual([t("settings_title"), "Exibir ou ocultar"]);
    expect(p.backLabels).toEqual([t("sidecar_back"), "Voltar"]);
    await p.close();
  });

  it("draws no row where the place cannot open it, and no tab without the port", async () => {
    const fixed = await drawPanel(BASE, { sidecar: "fixed" });
    expect(fixed.tabs).toHaveLength(1);
    expect(labels(fixed.container)).not.toContain(t("qam_sidecar_toggle"));
    await fixed.close();
    const none = await drawPanel(BASE);
    expect(none.tabs).toHaveLength(0);
    expect(labels(none.container)).not.toContain(t("qam_sidecar_toggle"));
    await none.close();
  });

  it("draws every section in 3.4.2's order, hidden ones too, each with its eye", async () => {
    const p = await drawPanel(
      {
        ...BASE,
        advancedModeEnabled: true,
        smartShelvesEnabled: true,
        qamHiddenSections: ["online"],
      },
      { sidecar: true },
    );
    await p.drawColumn();
    expect(headers(p.column)).toEqual([
      t("profile_section_title"),
      t("section_behavior"),
      t("section_additional_features"),
      t("section_navigation"),
      t("section_online"),
      t("section_experimental"),
      t("smart_section_header"),
      t("section_visual_global"),
      t("saved_filters_section"),
      t("saved_smart_filters_section"),
    ]);
    const eyes = p.column.querySelectorAll(".sh-collapsible .sh-circle-btn");
    expect(eyes.length).toBeGreaterThanOrEqual(10);
    expect(headers(p.container)).not.toContain(t("section_online"));
    await p.close();
  });

  it("hides the interface level's row by the two mode switches' keys", async () => {
    const levelShown = (root: ParentNode) => labels(root).includes(t("interface_level"));
    const p = await drawPanel(
      { ...BASE, advancedModeEnabled: true, qamHiddenToggles: ["lightModeEnabled"] },
      { sidecar: true },
    );
    await openSections(p.container, p.click);
    expect(levelShown(p.container)).toBe(true);
    await p.drawColumn();
    await openSections(p.column, p.click);
    const eye = () =>
      Array.from(p.column.querySelectorAll<HTMLElement>(".sh-row"))
        .find((r) => r.querySelector(".sh-row__label")?.textContent === t("interface_level"))
        ?.querySelector<HTMLElement>(".sh-row__after .sh-circle-btn") as HTMLElement;
    await p.click(eye());
    expect(p.saved().qamHiddenToggles).toEqual(["lightModeEnabled", "advancedModeEnabled"]);
    expect(levelShown(p.container)).toBe(false);
    await p.click(eye());
    expect(p.saved().qamHiddenToggles).toEqual([]);
    expect(levelShown(p.container)).toBe(true);
    await p.close();
  });

  it("hides a row and a section from the panel by their eyes, and shows them again", async () => {
    const p = await drawPanel({ ...BASE, advancedModeEnabled: true }, { sidecar: true });
    await p.drawColumn();
    await openSections(p.column, p.click);
    const eyeOf = (label: string) =>
      Array.from(p.column.querySelectorAll<HTMLElement>(".sh-row"))
        .find((r) => r.querySelector(".sh-row__label")?.textContent === label)
        ?.querySelector<HTMLElement>(".sh-row__after .sh-circle-btn") as HTMLElement;
    await p.click(eyeOf(t("hide_home_tabs")));
    expect(p.saved().qamHiddenToggles).toEqual(["hideHomeTabs"]);
    await p.click(eyeOf(t("hide_home_tabs")));
    expect(p.saved().qamHiddenToggles).toEqual([]);
    const sectionEye = p.column.querySelector<HTMLElement>(".sh-collapsible .sh-circle-btn");
    await act(async () => sectionEye?.click());
    await p.flush();
    expect(p.saved().qamHiddenSections).toEqual(["profiles"]);
    await p.close();
  });

  it("holds the rows of 3.4.2's tab and the description switch, none disabled while the Home failed", async () => {
    const p = await drawPanel(
      {
        ...BASE,
        advancedModeEnabled: true,
        hideRecents: true,
        contextSearchEnabled: true,
        smartShelvesEnabled: true,
        globalEnableDescription: true,
        globalEnableLogo: true,
      },
      { sidecar: true },
    );
    p.start.features?.mounts.report("home", true, "broke");
    await p.drawColumn();
    await openSections(p.column, p.click);
    const shown = labels(p.column);
    for (const key of [
      "game_context_menu_enabled",
      "shelf_hero_background",
      "recents_replace_source",
      "context_search_keyboard",
      "unified_list_enabled",
      "enable_description",
      "global_description_size_same",
      "full_page_shelves_label",
      "profile_active_label",
    ])
      expect(shown).toContain(t(key));
    for (const key of [
      "auto_collapse_enabled",
      "notifications_disabled_label",
      "discount_badge_mode",
      "logo_below_shelf_label",
    ])
      expect(shown).not.toContain(t(key));
    expect(shown.indexOf(t("enable_description"))).toBeLessThan(
      shown.indexOf(t("global_description_size_same")),
    );
    expect(p.column.textContent).not.toContain(t("settings_profile_triggers_qam_hint"));
    expect(p.column.textContent).toContain(t("profile_list_label"));
    expect(p.column.querySelectorAll('[role="switch"][aria-disabled="true"]')).toHaveLength(0);
    await p.close();
  });

  it("draws the edition's place in both, with its eye in the column", async () => {
    const p = await drawPanel(
      { ...BASE, advancedModeEnabled: true },
      {
        sidecar: true,
        screens: {
          places: {
            experimental: (_facade, rows) =>
              rows.row("ownQamTabEnabled", <div className="own-row">own tab</div>),
          },
        },
      },
    );
    await p.openAll();
    expect(p.container.querySelector(".own-row")).not.toBeNull();
    await p.drawColumn();
    await openSections(p.column, p.click);
    const own = p.column.querySelector(".own-row")?.closest(".ds-hide-row");
    expect(own?.querySelector(".sh-circle-btn")).not.toBeNull();
    await act(async () => own?.querySelector<HTMLElement>(".sh-circle-btn")?.click());
    await p.flush();
    expect((p.saved() as Doc).qamHiddenToggles).toEqual(["ownQamTabEnabled"]);
    expect(p.container.querySelector(".own-row")).toBeNull();
    await p.close();
  });
});
