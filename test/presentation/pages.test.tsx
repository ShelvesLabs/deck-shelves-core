// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import english from "../../i18n/en-US.json";
import { sharedCoexistence } from "../../src/coexistence/shared";
import { settingsTabs } from "../../src/presentation/pages/settings";
import type { AppLanguages, ControllerButton, InputEvent, StoragePort } from "../../src/ports";
import { memoryStorage } from "../support/fakes";
import { fakeLibrary } from "../support/library";
import { focusProps, games, pressOn } from "../support/rows";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const SETTINGS = "/deck-shelves/settings";
const STAMPED = "3.5.0-test.20261210T2300Z";
const DOCS = "/deck-shelves/about";
const REWIND = "/deck-shelves/rewind";

const named = (root: ParentNode, selector: string, text: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent?.trim()) === text,
  );

async function settingsPage(fields: Doc = BASE, options: PanelOptions = {}) {
  const p = await drawPanel(fields, { pages: true, hostPage: true, ...options });
  await p.drawPage(SETTINGS);
  const page = p.page;
  const click = async (el: HTMLElement | undefined, what = "") => {
    if (!el) throw new Error(`nothing to press: ${what}`);
    await p.click(el);
  };
  return {
    ...p,
    tabs: () =>
      Array.from(page.querySelectorAll('[role="tab"]')).map((tab) => tab.textContent?.trim()),
    tab: (label: string) => click(named(page, '[role="tab"]', label), label),
    press: (label: string, root: ParentNode = document.body) =>
      click(named(root, "button, [role='button'], [role='switch'], .sh-tile", label), label),
    switchOf: (label: string) =>
      Array.from(page.querySelectorAll<HTMLElement>('[role="switch"]')).find(
        (row) => row.querySelector(".sh-row__label")?.textContent === label,
      ),
    pageText: () => page.textContent ?? "",
    wait: async (ms: number) => {
      await act(async () => {
        await p.env.advance(ms);
      });
    },
    open: async (id: string) => {
      const header = Array.from(page.querySelectorAll<HTMLElement>("[aria-expanded]")).find((h) =>
        h.textContent?.includes(id),
      );
      if (header?.getAttribute("aria-expanded") === "false") await p.click(header);
    },
  };
}

const SHELVES = {
  enabled: true,
  showcaseSeen: true,
  shelves: [
    { id: "a", title: "Alpha", enabled: true, source: { type: "tab", tab: "favorites" } },
    {
      id: "b",
      title: "Beta",
      enabled: true,
      source: { type: "filter", filter: { condition: { filter: "installed" } } },
    },
  ],
  smartShelves: [
    { id: "x", title: "Quick", mode: "quick_play", enabled: true },
    { id: "y", title: "Daily", mode: "daily_pick", enabled: true },
  ],
};

describe("the pages", () => {
  it("register under the plugin's paths, open the settings from the title row and go away at the teardown", async () => {
    const p = await drawPanel(BASE, { pages: true, hostPage: true });
    expect([...p.pages.keys()]).toEqual([SETTINGS, DOCS, REWIND]);
    const title = p.container.querySelector(".ds-title-row") as HTMLElement;
    await p.click(named(title, "button, [role='button']", t("settings_page_title")) as HTMLElement);
    expect(named(title, "button, [role='button']", t("about"))).toBeUndefined();
    expect(p.opened).toEqual([SETTINGS]);
    expect(named(title, "button, [role='button']", t("setup_wizard_open"))).toBeDefined();
    await p.close();
    expect(p.pages.size).toBe(0);
    const without = await drawPanel(BASE);
    const row = without.container.querySelector(".ds-title-row") as HTMLElement;
    expect(named(row, "button, [role='button']", t("settings_page_title"))).toBeUndefined();
    await without.close();
  });

  it("draw the header with the current page, no version line and back through the port", async () => {
    const p = await settingsPage();
    expect(p.pageText()).toContain(t("settings_page_title"));
    expect(p.pageText()).not.toContain(`${t("about_version")}: 3.5.0`);
    const current = named(p.page, "button, [role='button']", t("settings_page_title"));
    expect(current?.getAttribute("aria-current")).toBeTruthy();
    await p.press(t("setup_back"), p.page);
    expect(p.opened.at(-1)).toBe("back");
    await p.close();
  });

  it("show the tabs each mode allows", () => {
    expect(settingsTabs({})).toEqual([
      "shelves",
      "profiles",
      "alerts",
      "integrations",
      "bindings",
      "backup",
      "suggestions",
      "statistics",
    ]);
    expect(settingsTabs({ lightModeEnabled: true })).toEqual([
      "shelves",
      "profiles",
      "backup",
      "statistics",
    ]);
    expect(settingsTabs({ advancedModeEnabled: true, devModeEnabled: true })).toEqual([
      "shelves",
      "profiles",
      "alerts",
      "integrations",
      "bindings",
      "backup",
      "suggestions",
      "statistics",
      "advanced",
      "developer",
    ]);
  });

  it("show another tab from its top, with the focus back on the tab strip", async () => {
    const p = await settingsPage(SHELVES);
    const body = p.page.querySelector(".sh-page__body") as HTMLElement;
    body.scrollTop = 600;
    (p.page.querySelector("[data-sh-reorder-target]") as HTMLElement).focus();
    await p.tab(t("settings_card_profiles_title"));
    expect(body.scrollTop).toBe(0);
    expect(document.activeElement?.textContent).toContain(t("settings_card_profiles_title"));
    await p.close();
  });

  it("open on the tab asked for, once", async () => {
    const p = await drawPanel(SHELVES, {
      pages: true,
      methods: { was_settings_recovered: () => true },
    });
    await p.env.advance(5_000);
    p.toasts.find((x) => x.body === t("settings_recovered_toast_body"))?.onActivate?.();
    expect(p.opened).toEqual([SETTINGS]);
    const selected = () => p.page.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    await p.drawPage(SETTINGS);
    expect(selected()).toContain(t("settings_card_backup_title"));
    await p.close();
  });
});

describe("the Shelves tab", () => {
  it("lists both columns with their types and sources, moves and saves the unified order", async () => {
    const p = await settingsPage(SHELVES);
    const text = p.pageText();
    expect(text).toContain("Alpha");
    expect(text).toContain("tab: favorites");
    expect(text).toContain("filter");
    expect(text).toContain("mode: quick_play");
    expect(text).toContain(t("shelf_type_smart"));
    await p.press(t("settings_move_down"), p.page);
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["b", "a"]);
    await p.press(t("unified_list_enabled"), p.page);
    expect(p.saved().unifiedListEnabled).toBe(true);
    await p.press(t("settings_move_down"), p.page);
    expect(p.saved().allShelvesOrder).toEqual(["a", "b", "x", "y"]);
    await p.press(t("settings_delete_action"), p.page);
    expect(p.dialog().textContent).toContain(t("delete_shelf"));
    await p.close();
  });

  it("opens a row's editor from the row itself", async () => {
    const p = await settingsPage(SHELVES);
    await p.click(p.page.querySelector("[data-sh-reorder-target]") as HTMLElement);
    expect(p.dialog().textContent).toContain(t("editing", { name: "Alpha" }));
    await p.close();
  });
});

describe("the Profiles tab", () => {
  const PROFILES = {
    ...SHELVES,
    advancedModeEnabled: true,
    activeProfileName: "Night",
    profileTriggersEnabled: true,
    profiles: [
      {
        id: "p1",
        name: "Night",
        createdAt: "2026-11-01T10:00:00Z",
        snapshot: {},
        linkShelves: true,
      },
      { id: "p2", name: "Day", createdAt: "2026-11-02T10:00:00Z", snapshot: {} },
    ],
  };

  it("draws the Default first, the marks, and asks before applying by kind", async () => {
    const p = await settingsPage(PROFILES);
    await p.tab(t("settings_card_profiles_title"));
    const text = p.pageText();
    expect(text.indexOf(t("profile_factory_name"))).toBeLessThan(text.indexOf("Night"));
    expect(text).toContain(t("settings_profiles_active"));
    expect(text).toContain(t("profile_includes_shelves"));
    expect(text).toContain("2026-11-01");
    expect(text).toContain(t("settings_profiles_factory_badge"));
    const applies = Array.from(
      p.page.querySelectorAll<HTMLElement>(`[aria-label="${t("settings_profiles_apply")}"]`),
    );
    await p.click(applies[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("settings_profiles_factory_confirm_message"));
    await p.click(applies[1] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("settings_profiles_apply_confirm_message"));
    await p.click(applies[2] as HTMLElement);
    expect(p.dialog().textContent).toContain(
      t("settings_profiles_apply_confirm_message_keep_shelves"),
    );
    expect(
      p.page.querySelectorAll(`[aria-label="${t("settings_profiles_set_trigger")}"]`),
    ).toHaveLength(3);
    expect(text).toContain(t("settings_profiles_active_title"));
    await p.press(t("settings_profiles_clear_active"), p.page);
    expect(p.saved().activeProfileName).toBeNull();
    await p.close();
  });

  it("exports one profile and all of them to the default folder", async () => {
    const p = await settingsPage(PROFILES);
    await p.tab(t("settings_card_profiles_title"));
    await p.press(t("settings_profiles_export_all"), p.page);
    const exports = Object.keys(p.files);
    expect(exports).toContain("/home/user/Downloads/deck-shelves-profiles.json");
    const one = Array.from(
      p.page.querySelectorAll<HTMLElement>(`[aria-label="${t("settings_profiles_export")}"]`),
    );
    await p.click(one[0] as HTMLElement);
    expect(Object.keys(p.files)).toContain("/home/user/Downloads/profile-night.json");
    await p.close();
  });
});

describe("the Integrations tab", () => {
  it("lists the core's entries built in and saves the switch", async () => {
    const p = await settingsPage({ ...SHELVES, advancedModeEnabled: true });
    await p.tab(t("settings_card_integrations_title"));
    const text = p.pageText();
    expect(text).toContain(t("settings_integration_sources"));
    expect(text).toContain(t("settings_integration_builtin"));
    await p.open(t("settings_integration_smart"));
    expect(p.pageText()).toContain(t("smart_template_quick_play"));
    expect(p.pageText()).toContain(t("smart_template_cloud_games"));
    expect(p.pageText()).not.toContain("smart_template_");
    const row = () =>
      Array.from(p.page.querySelectorAll<HTMLElement>('[role="switch"]')).find((r) =>
        r.querySelector(".sh-row__label")?.textContent?.startsWith(t("smart_template_quick_play")),
      ) as HTMLElement;
    await p.click(row());
    expect(p.saved().integrationsEnabled).toEqual({ quick_play: false });
    await p.click(row());
    expect(p.saved().integrationsEnabled).toEqual({});
    await p.close();
  });

  it("names a plugin's entry by the text it gave, in the user's language", async () => {
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { locale: "pt-BR", screens: { catalogs: async () => ({}) } },
    );
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        api.registerTranslations("PT-br", { "integration_acme.picks": "Escolhas da Acme" });
        api.registerTranslations("pt-BR", { "integration_acme.picks": "Outro nome" });
        api.registerShelfSource({ id: "acme.picks", displayName: "Acme picks", resolve: () => [] });
      },
    });
    await p.wait(0);
    await p.tab(t("settings_card_integrations_title"));
    expect(p.pageText()).toContain("Escolhas da Acme");
    expect(p.pageText()).not.toContain("Outro nome");
    await p.close();
  });
});

const named_ = (name: string, button = 1): InputEvent => ({
  device: "controller",
  button,
  name: name as ControllerButton,
  pressed: true,
});

describe("the Bindings tab", () => {
  it("captures a combination through the Input port, refuses one, deletes and resets the section", async () => {
    const p = await settingsPage(SHELVES, { input: true });
    await p.tab(t("settings_card_bindings_title"));
    const text = p.pageText();
    expect(text).toContain(t("binding_card_hide_remove"));
    expect(text).not.toContain(t("binding_nav_search"));
    const captures = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
      (b) => b.getAttribute("aria-label") === t("binding_capture"),
    );
    await p.click(captures[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("binding_waiting"));
    await p.env.advance(300);
    await p.sendInput(named_("L4", 44));
    expect(p.dialog().textContent).toContain("raw id 44 → L4");
    await p.env.advance(300);
    expect((p.saved().buttonBindings as Doc).cardHideRemove).toBe("L4");
    await p.click(captures[0] as HTMLElement);
    await p.env.advance(300);
    await p.sendInput(named_("X"));
    await p.env.advance(100);
    await p.sendInput(named_("X"));
    await p.env.advance(300);
    expect((p.saved().buttonBindings as Doc).cardHideRemove).toBe("X+X");
    const deletes = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
      (b) => b.getAttribute("aria-label") === t("binding_delete"),
    );
    await p.click(deletes[0] as HTMLElement);
    expect((p.saved().buttonBindings as Doc).cardHideRemove).toBeNull();
    await p.press(t("binding_reset_scope"), p.page);
    await p.press(t("binding_reset_scope"), p.dialog());
    expect(p.saved().buttonBindings).toMatchObject({
      cardHideRemove: "X",
      cardHighlightToggle: "Y",
      cardQuickLaunch: "VIEW",
    });
    await p.close();
  });

  it("marks two colliding rows and hides capture without the Input port", async () => {
    const p = await settingsPage({ ...SHELVES, buttonBindings: { cardHideRemove: "Y" } });
    await p.tab(t("settings_card_bindings_title"));
    expect(p.page.querySelectorAll(".ds-binding--collides")).toHaveLength(2);
    expect(p.pageText()).toContain(t("binding_collision"));
    expect(p.page.querySelector(`[aria-label="${t("binding_capture")}"]`)).toBeNull();
    await p.close();
  });

  it("opens and closes the column by a remapped combination while the panel shows", async () => {
    const p = await drawPanel(
      { ...SHELVES, buttonBindings: { navSidecarOpen: "L5", navSidecarClose: "R5" } },
      { sidecar: true, input: true, shown: true },
    );
    await p.sendInput(named_("L5"));
    await p.sendInput(named_("R5"));
    expect(p.columnCalls).toEqual(["open general", "close"]);
    expect(p.start.features?.usage.summary().featureUse.sidecar).toBe(1);
    await p.close();
  });
});

describe("the Backup and Advanced tabs", () => {
  const SNAPSHOT = {
    name: "settings-20261120-manual.json",
    mtime: 1_700_000_000,
    size: 2048,
    summary: { shelves: 2, smartShelves: 1, profiles: 0, filters: 0 },
  };

  for (const level of ["lightModeEnabled", "advancedModeEnabled"])
    it(`list the snapshots under the way to restore one, with ${level}`, async () => {
      const p = await settingsPage({ ...SHELVES, [level]: true }, { snapshots: [SNAPSHOT] });
      await p.tab(t("settings_card_backup_title"));
      await p.open(t("snapshot_title"));
      const text = p.pageText();
      const order = ["snapshot_recovery_button", "snapshot_desc", "account_per_account_title"];
      const at = order.map((key) => text.indexOf(t(key)));
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at[0]).toBeGreaterThanOrEqual(0);
      expect(text).toContain(t("snapshot_origin_manual"));
      expect(text).toContain("2.0 KB");
      for (const action of ["create", "restore", "delete"])
        expect(p.page.querySelector(`[aria-label="${t(`snapshot_${action}`)}"]`)).not.toBeNull();
      await p.close();
    });

  it("say a manual snapshot was created only when it was kept", async () => {
    let answer: unknown = { ok: false, error: "write_failed", backups: [] };
    const p = await settingsPage(SHELVES, { methods: { create_backup: () => answer } });
    await p.tab(t("settings_card_backup_title"));
    await p.open(t("snapshot_title"));
    await p.press(t("snapshot_create"), p.page);
    await p.flush();
    expect(p.toasts.at(-1)?.body).toBe(t("toast_failed_save"));
    expect(p.pageText()).toContain(t("snapshot_empty"));
    answer = { ok: true, backups: [SNAPSHOT] };
    await p.press(t("snapshot_create"), p.page);
    await p.flush();
    expect(p.toasts.at(-1)?.body).toBe(t("snapshot_created"));
    expect(p.pageText()).toContain(t("snapshot_origin_manual"));
    await p.close();
  });

  it("restore a snapshot's history too only when the switch under the question is on", async () => {
    const point = {
      ...SNAPSHOT,
      name: "snapshot-20261120-120000-manual-0123456789abcdef",
      history: true,
    };
    const p = await settingsPage(SHELVES, { snapshots: [point, SNAPSHOT] });
    await p.tab(t("settings_card_backup_title"));
    await p.open(t("snapshot_title"));
    const [withHistory, plain] = Array.from(
      p.page.querySelectorAll<HTMLElement>(`[aria-label="${t("snapshot_restore")}"]`),
    );
    await p.click(plain as HTMLElement);
    expect(p.dialog().querySelector('[role="switch"]')).toBeNull();
    await p.press(t("confirm_continue"), p.dialog());
    await p.flush();
    await p.click(withHistory as HTMLElement);
    expect(p.dialog().textContent).toContain(t("snapshot_restore_history_desc"));
    await p.click(p.dialog().querySelector<HTMLElement>('[role="switch"]') as HTMLElement);
    await p.press(t("confirm_continue"), p.dialog());
    await p.flush();
    const restores = p.backend.calls.filter((c) => c.method === "restore_backup");
    expect(restores.map((c) => [c.args.name, c.args.history])).toEqual([
      [SNAPSHOT.name, false],
      [point.name, true],
    ]);
    await p.close();
  });

  it("draw the Backup groups and open each one's dialog", async () => {
    const p = await settingsPage(SHELVES, { snapshots: [SNAPSHOT] });
    await p.tab(t("settings_card_backup_title"));
    const text = p.pageText();
    for (const key of [
      "settings_backup_snapshots_title",
      "account_per_account_title",
      "settings_backup_shelves_title",
      "settings_backup_custom_title",
    ])
      expect(text).toContain(t(key));
    expect(text).toContain(t("settings_backup_path_hint", { path: "/home/user/Downloads" }));
    const exports = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
      (b) => b.textContent === t("settings_backup_export"),
    );
    // The four groups, then the shared items' own.
    expect(exports).toHaveLength(5);
    await p.click(exports[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("export_shelves"));
    await p.close();
  });

  it("say where the settings came from and import the earlier line's after a confirmation", async () => {
    let answer: unknown = { ok: true, state: { ...SHELVES, shelves: [] } };
    const p = await settingsPage(SHELVES, {
      methods: {
        earlier_import_marker: () => ({
          source: "record",
          rev: 42,
          updatedAt: 1_791_600_000_000,
          copied: { document: true },
        }),
        earlier_settings: () => ({
          rev: 43,
          updatedAt: 0,
          shelves: 3,
          smartShelves: 1,
          profiles: 2,
        }),
        import_earlier_settings: () => answer,
      },
    });
    await p.tab(t("settings_card_backup_title"));
    const text = p.pageText();
    const saved = t("earlier_import_saved", { when: new Date(1_791_600_000_000).toLocaleString() });
    expect(text).toContain(`${t("earlier_import_origin", { rev: 42 })} · ${saved}`);
    expect(text).toContain(t("earlier_import_counts", { shelves: 3, smart: 1, profiles: 2 }));
    expect(text.indexOf(t("earlier_import_title"))).toBeGreaterThan(
      text.indexOf(t("settings_backup_custom_title")),
    );
    const importEarlier = async () => {
      const buttons = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
        (b) => b.textContent === t("settings_backup_import"),
      );
      // The shared items' import comes last.
      await p.click(buttons.at(-2) as HTMLElement);
      expect(p.dialog().textContent).toContain(t("earlier_import_confirm"));
      await p.click(p.button(t("confirm_continue"), p.dialog()));
      await p.flush();
    };
    await importEarlier();
    expect(p.start.features?.store.current()?.shelves).toEqual([]);
    expect(p.toasts.at(-1)?.body).toBe(t("earlier_import_toast"));
    answer = { ok: false, error: "not_written" };
    await importEarlier();
    expect(p.toasts.at(-1)?.body).toBe(t("snapshot_import_failed"));
    expect(p.start.features?.store.current()?.shelves).toEqual([]);
    await p.close();
  });

  it("write the earlier line's date the way the screens' language does", async () => {
    const updatedAt = 1_791_600_000_000;
    const p = await settingsPage(SHELVES, {
      locale: "pt-BR",
      screens: { catalogs: async () => ({}) },
      methods: {
        earlier_import_marker: () => ({ rev: 42, updatedAt, copied: { document: true } }),
      },
    });
    await p.tab(t("settings_card_backup_title"));
    const when = new Date(updatedAt).toLocaleString("pt-BR");
    expect(when).not.toBe(new Date(updatedAt).toLocaleString("en-US"));
    expect(p.pageText()).toContain(when);
    await p.close();
  });

  it("show nothing of the earlier line without its import or its record", async () => {
    const p = await settingsPage(SHELVES);
    await p.tab(t("settings_card_backup_title"));
    expect(p.pageText()).not.toContain("Deck Shelves 3.x");
    await p.close();
  });

  it("offer removing the history and the archive, each asked first", async () => {
    const p = await settingsPage(SHELVES);
    await p.tab(t("settings_card_backup_title"));
    await p.wait(10);
    expect(p.pageText()).toContain(t("history_remove_archive"));
    await p.press(t("history_remove_all"));
    expect(p.dialog().textContent).toContain(t("history_remove_all_confirm"));
    await p.click(p.button(t("history_remove"), p.dialog()));
    await p.wait(10);
    expect(p.toasts.at(-1)?.body).toBe(t("history_removed"));
    await p.close();
  });

  const DATA_ON = {
    data_status: () => ({ on: true, reason: "" }),
    data_protocol: () => ({ ok: true, protocol: 1, version: "0.1.0" }),
    data_sizes: () => ({
      ok: true,
      settings: 2048,
      snapshots: 300 * 1024 * 1024,
      datasets: { "ds.history": 1024, "ds.rewind": 512 },
    }),
    data_recovery: () => ({ settings: true, data: {} }),
  };

  const switchIn = (root: ParentNode, label: string) => {
    const row = Array.from(root.querySelectorAll<HTMLElement>(".sh-row__label")).find(
      (el) => el.textContent === label,
    );
    const found = row?.closest<HTMLElement>("[role='switch']") ?? undefined;
    if (!found) throw new Error(`no switch ${label}`);
    return found;
  };

  // Shelves with no owner make the start ask which account they belong to, and that prompt opens over
  // the dialog under test whenever its round ends.
  const OWNED: Doc = { ...SHELVES, schemaVersion: 3, accountSettings: { mode: "shared" } };
  const sectionOf = (page: ParentNode, title: string) =>
    Array.from(page.querySelectorAll<HTMLElement>(".sh-section")).find(
      (s) => s.querySelector(".sh-section__title")?.textContent === title,
    );

  it("draw the data sections after the backup groups, with the warning past the set size", async () => {
    const p = await settingsPage(SHELVES, { methods: DATA_ON });
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    const text = p.pageText();
    const at = (key: string) => text.indexOf(t(key));
    const order = [
      "settings_backup_snapshots_title",
      "data_size_archive",
      "backup_export_all",
      "recovery_title",
      "history_privacy_title",
      "data_erase_all",
    ].map(at);
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain(t("data_size_archive"));
    expect(text).toContain(t("snapshot_size_warning", { size: "300.0 MB" }));
    expect(text).toContain(t("recovery_settings"));
    expect(p.switchOf(t("history_enabled_label"))?.getAttribute("aria-checked")).toBe("true");
    await p.close();
  });

  it("leave the full backup and erase all out while the data library is off", async () => {
    const p = await settingsPage(SHELVES);
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    const text = p.pageText();
    expect(text).toContain(t("data_size_title"));
    expect(text).toContain(t("recovery_none"));
    expect(text).not.toContain(t("backup_export_all_desc"));
    expect(text).not.toContain(t("data_erase_all_desc"));
    await p.close();
  });

  it("export all data, every account as a separate choice, and offer the partial file", async () => {
    const written: Doc[] = [];
    const p = await settingsPage(OWNED, {
      methods: {
        ...DATA_ON,
        export_full_backup: (args) => {
          written.push(args);
          return args.partial
            ? { ok: true }
            : { ok: false, error: "backup_incomplete", missing: ["ds.history"] };
        },
      },
    });
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    await p.press(t("settings_backup_export"), sectionOf(p.page, t("backup_export_all")));
    expect(p.dialog().textContent).toContain(t("backup_private_notice"));
    await p.click(switchIn(p.dialog(), t("backup_export_all_accounts")));
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect(p.dialog().textContent).toContain(
      t("backup_incomplete_desc", { missing: "ds.history" }),
    );
    await p.click(p.button(t("backup_save_partial"), p.dialog()));
    await p.flush();
    expect(written.map((w) => [w.scope, w.partial])).toEqual([
      ["all", false],
      ["all", true],
    ]);
    expect(String(written[0]?.dest_path)).toMatch(/\/deck-shelves-\d{4}-\d{2}-\d{2}\.slvault$/);
    expect(String(written[1]?.dest_path)).toMatch(/-partial\.slvault$/);
    expect(p.toasts.at(-1)?.body).toMatch(/^Saved deck-shelves-.*-partial\.slvault$/);
    await p.close();
  });

  it("import a backup after its preview, replacing only when asked twice", async () => {
    const modes: unknown[] = [];
    const file = "/home/user/Downloads/deck-shelves-2026-12-11.slvault";
    const p = await settingsPage(SHELVES, {
      picks: [file, file],
      methods: {
        ...DATA_ON,
        inspect_full_backup: () => ({
          ok: true,
          createdAt: "2026-12-11T10:00:00Z",
          scope: "account",
          complete: true,
          settings: { shelves: [{ id: "z" }] },
        }),
        import_full_backup: ({ mode }) => {
          modes.push(mode);
          return { ok: true, state: { shelves: [{ id: "z", title: "Zed", enabled: true }] } };
        },
      },
    });
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    await p.press(t("backup_import_all"));
    await p.flush();
    expect(p.dialog().textContent).toContain("1 shelves, 0 smart shelves, 0 profiles");
    await p.click(p.button(t("settings_backup_import"), p.dialog()));
    await p.flush();
    expect(p.toasts.at(-1)?.body).toBe(t("backup_imported"));
    expect(p.start.features?.store.current()?.shelves?.map((s) => s.id)).toEqual(["z"]);
    await p.press(t("backup_import_all"));
    await p.flush();
    await p.click(switchIn(p.dialog(), t("backup_import_replace")));
    await p.click(p.button(t("settings_backup_import"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("backup_import_replace_confirm"));
    await p.click(p.button(t("confirm_continue"), p.dialog()));
    await p.flush();
    expect(modes).toEqual(["merge", "replace"]);
    await p.close();
  });

  it("read the sizes again after an import", async () => {
    let measured = 0;
    const file = "/home/user/Downloads/deck-shelves-2026-12-11.slvault";
    const p = await settingsPage(SHELVES, {
      picks: [file],
      methods: {
        ...DATA_ON,
        data_sizes: () => {
          measured += 1;
          return DATA_ON.data_sizes();
        },
        inspect_full_backup: () => ({ ok: true, scope: "account", complete: true, settings: {} }),
        import_full_backup: () => ({ ok: true, state: { shelves: [] } }),
      },
    });
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    const before = measured;
    await p.press(t("backup_import_all"));
    await p.flush();
    await p.click(p.button(t("settings_backup_import"), p.dialog()));
    await p.flush();
    expect(measured).toBeGreaterThan(before);
    await p.close();
  });

  it("erase all data only after two questions", async () => {
    let erased = 0;
    const p = await settingsPage(OWNED, {
      methods: { ...DATA_ON, erase_all_data: () => ({ ok: true, removed: ++erased }) },
    });
    await p.tab(t("settings_card_backup_title"));
    await p.flush();
    await p.press(t("data_erase_all"));
    expect(p.dialog().textContent).toContain(t("data_erase_all_confirm"));
    await p.click(p.button(t("confirm_continue"), p.dialog()));
    expect(erased).toBe(0);
    expect(p.dialog().textContent).toContain(t("data_erase_all_confirm_again"));
    await p.click(p.button(t("data_erase_all"), p.dialog()));
    await p.flush();
    expect(erased).toBe(1);
    expect(p.toasts.at(-1)?.body).toBe(t("data_erased"));
    await p.close();
  });

  it("reset by scope, clear the caches and turn the developer mode on", async () => {
    const p = await settingsPage({ ...SHELVES, advancedModeEnabled: true });
    await p.tab(t("settings_card_advanced_title"));
    await p.press(t("settings_advanced_reset_shelves"), p.page);
    expect(p.dialog().textContent).toContain(t("reset_shelves_confirm_title"));
    await p.open(t("cache_management_title"));
    for (const id of ["images", "smart_shelves", "theme_discovery", "languages"])
      expect(p.pageText()).toContain(t(`cache_group_${id}`));
    await p.press(t("dev_mode_title"), p.page);
    expect(p.saved().devModeEnabled).toBe(true);
    await p.close();
  });

  it("show the Diagnostics' hardware and copy, and report through the edition's address", async () => {
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      {
        methods: {
          system_info: () => ({
            name: "SteamOS",
            version: "3.7",
            machine: "x86_64",
            supported: true,
          }),
          hardware_info: () => ({
            model: "Steam Deck (OLED)",
            cpu: "APU",
            cpuCores: 8,
            memTotalBytes: 12 * 1024 ** 3,
            memInstalledBytes: 16 * 1024 ** 3,
            memGpuBytes: 4 * 1024 ** 3,
            externalDisks: [],
            supported: true,
          }),
        },
        screens: {
          report: {
            address: "https://example.org/new",
            fields: (_, safeMode) => ({ os: "SteamOS", safe_mode: safeMode }),
          },
        },
      },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await p.wait(10);
    const text = p.pageText();
    expect(text).toContain("Steam Deck (OLED)");
    expect(text).toContain("APU (8)");
    expect(text).toContain(
      t("hw_ram_split", { installed: "16 GB", system: "12 GB", gpu: "4.0 GB" }),
    );
    expect(p.page.querySelectorAll(".ds-diag-specs .ds-diag-spec")).toHaveLength(2);
    expect(text).toContain("SteamOS 3.7 (x86_64)");
    expect(text).toContain("Master: on");
    await p.drawPage(DOCS);
    await p.tab(t("about"));
    await p.press(t("about_report_bug"), p.page);
    await p.wait(10);
    const sent = new URL(p.addresses[0] as string);
    expect(sent.origin + sent.pathname).toBe("https://example.org/new");
    expect(sent.searchParams.get("template")).toBe("bug_report.yml");
    expect(sent.searchParams.get("os")).toBe("SteamOS");
    expect(sent.searchParams.get("safe_mode")).toBe("off");
    expect(sent.searchParams.get("context")).toContain("OS: SteamOS 3.7 (x86_64)");
    expect(sent.searchParams.get("context")).not.toContain("Other copy");
    expect(text).not.toContain("Other copy");
    await p.close();
  });

  it("show the version the edition refines on the panel, the pages and the Diagnostics, and copy it", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { screens: { report: { address: "https://example.org/new" } } },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await act(async () => p.start.version.refine(STAMPED));
    const older = (text: string) => text.replaceAll(STAMPED, "").includes("3.5.0");
    expect(p.text()).toContain(`Deck Shelves · ${t("about_version")} ${STAMPED}`);
    expect(older(p.text() + p.pageText())).toBe(false);
    await p.press(t("diag_copy"), p.page);
    await p.wait(10);
    expect(copied[0]).toContain(`${t("diag_version")}: ${STAMPED}`);
    const after = (label: string) => (copied[0] as string).split(`${t(label)}:`)[1] ?? "";
    expect(after("perf_title")).toContain(`\n${t("boot_title")}:\n  ${t("boot_origin")}: `);
    expect(after("boot_title")).toContain(`  ${t("boot_supervisor")}: `);
    expect(after("boot_title")).toContain(`${t("diag_config")}:`);
    await p.drawPage(DOCS);
    await p.tab(t("about"));
    expect(p.pageText()).toContain(`${t("about_version")}: ${STAMPED}`);
    expect(older(p.pageText())).toBe(false);
    await p.press(t("about_report_bug"), p.page);
    await p.wait(10);
    const sent = new URL(p.addresses[0] as string);
    expect(sent.searchParams.get("context")).toContain(`Version: ${STAMPED}`);
    await p.close();
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("list each source refused for its parameters until it registers", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    const p = await settingsPage({ ...SHELVES, advancedModeEnabled: true });
    let register = (_: object[]) => {};
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        register = (parameters) =>
          void api.registerShelfSource({
            id: "acme.picks",
            parameters,
            resolve: () => [1],
          } as never);
      },
    });
    const refused = `acme.picks: ${t("diag_plugin_refused")} (parameter-type)`;
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    expect(p.pageText()).not.toContain("acme.picks");
    register([{ name: "a", type: "date", default: 1 }]);
    await p.press(t("diag_refresh"), p.page);
    expect(p.pageText()).toContain(refused);
    await p.press(t("diag_copy"), p.page);
    await p.wait(10);
    expect(copied[0]).toContain(refused);
    register([{ name: "a", type: "boolean", default: true }]);
    await p.press(t("diag_refresh"), p.page);
    expect(p.pageText()).not.toContain("acme.picks");
    await p.close();
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("list each other copy in the Diagnostics and in the report, in English", async () => {
    const registry = {};
    sharedCoexistence(registry).publish({
      edition: "",
      version: "3.4.2",
      acts: true,
      line: "earlier",
    });
    const later = sharedCoexistence(registry);
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      {
        ports: { coexistence: sharedCoexistence(registry) },
        screens: { report: { address: "https://example.org/new" } },
      },
    );
    later.publish({
      edition: "other",
      version: "3.5.1",
      acts: false,
      state: "standing-by",
      reason: "another-acts",
    });
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await p.wait(10);
    const lines = [
      "Other copy: 3.4.2, earlier line, acts",
      "Other copy: other 3.5.1, standing by (another copy acts)",
    ];
    for (const line of lines) expect(p.pageText()).toContain(line);
    await p.drawPage(DOCS);
    await p.tab(t("about"));
    await p.press(t("about_report_bug"), p.page);
    await p.wait(10);
    const context = new URL(p.addresses[0] as string).searchParams.get("context");
    for (const line of lines) expect(context).toContain(line);
    await p.close();
  });
});

describe("a plugin's import previewed", () => {
  const SNAPSHOT = {
    deckShelvesSnapshot: 1,
    state: {
      shelves: [
        { id: "t1", title: "Alpha", enabled: true, source: { type: "tab", tab: "favorites" } },
        { id: "t2", title: "Role-playing", hidden: true, source: { type: "tab", tab: "all" } },
        { id: "t3", title: "Off", enabled: false, source: { type: "tab", tab: "all" } },
      ],
    },
    report: { file: ["Two tabs were left out."], shelves: { t2: ["The sort was left out."] } },
  };
  type Panel = Awaited<ReturnType<typeof drawPanel>>;
  function register(p: Pick<Panel, "start">, importer: () => unknown) {
    let ran = 0;
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        api.registerImportType({ id: "acme.tabs", displayName: "Acme tabs", importer });
        api.registerImportHandler({
          id: "acme.tabs",
          displayName: "Acme tabs",
          fileExtension: "json",
          import: (raw: string) => (raw === "tabs" ? JSON.stringify(SNAPSHOT) : "{"),
        });
        api.registerImportType({
          id: "acme.plain",
          displayName: "Acme plain",
          runImport: () => void ran++,
        });
      },
    });
    return () => ran;
  }
  // The panel draws the import types it finds when it draws, as it does once a plugin is up.
  const shown = async (p: Pick<Panel, "env" | "screen" | "flush" | "openAll">) => {
    await act(async () => p.env.advance(10));
    await act(async () => void p.screen().facade.preferences.set("showcaseSeen", false));
    await p.flush();
    await p.openAll();
  };
  const choices = (dialog: HTMLElement) =>
    Array.from(dialog.querySelectorAll<HTMLElement>('[role="switch"]')).map(
      (row) => row.textContent,
    );

  it("runs an import type with a handler of its id as that handler's import, previewed first", async () => {
    const p = await drawPanel({ ...SHELVES, showcaseSeen: true });
    const ran = register(p, () => "tabs");
    await shown(p);
    await p.click(p.button(t("import_more_options"), p.container));
    await p.click(p.button("Acme plain"));
    expect(ran()).toBe(1);
    await p.click(p.button(t("import_more_options"), p.container));
    await p.click(p.button("Acme tabs"));
    const dialog = p.dialog();
    expect(dialog.textContent).toContain("Acme tabs");
    expect(dialog.textContent).toContain("Two tabs were left out.");
    const [all, ...rows] = choices(dialog);
    expect(all).toBe(t("select_items_all"));
    expect(rows).toEqual([
      `Alpha${t("import_preview_shown")}${t("import_preview_same_title")}`,
      `Role-playing${t("import_preview_hidden")}The sort was left out.`,
      `Off${t("import_preview_off")}`,
    ]);
    const third = Array.from(dialog.querySelectorAll<HTMLElement>('[role="switch"]'))[3];
    await p.click(third as HTMLElement);
    await p.click(p.button(t("settings_backup_import"), dialog));
    await p.flush();
    const shelves = (p.saved().shelves ?? []) as Doc[];
    expect(shelves.map((shelf) => shelf.id)).toEqual(["a", "b", "t1", "t2"]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_imported"));
    await p.close();
  });

  it("shows an import type a plugin registers after the panel drew", async () => {
    const p = await drawPanel({ ...SHELVES, showcaseSeen: true });
    await p.flush();
    await p.openAll();
    register(p, () => "tabs");
    await act(async () => p.env.advance(10));
    await p.flush();
    await p.openAll();
    await p.click(p.button(t("import_more_options"), p.container));
    expect(p.button("Acme plain")).toBeTruthy();
    await p.close();
  });

  it("names a handler by the text its plugin gave for it, in the Backup tab", async () => {
    const p = await settingsPage(SHELVES);
    p.start.activation?.runtime.global.register({
      name: "acme",
      apiRange: ">=5.0.0-0 <6.0.0",
      onMount(api) {
        api.registerTranslations("en-US", { "integration_acme.tabs": "Tabs from Acme" });
        api.registerImportHandler({
          id: "acme.tabs",
          displayName: "Acme tabs",
          import: () => "{}",
        });
      },
    });
    await p.wait(0);
    await p.tab(t("settings_card_backup_title"));
    expect(p.page.textContent).toContain("Tabs from Acme");
    expect(p.page.textContent).not.toContain("Acme tabs");
    await p.close();
  });

  it("previews a handler's file in the Backup tab, and creates nothing when it fails", async () => {
    const files = { "/home/user/Downloads/deck-shelves.json": "tabs" };
    const p = await settingsPage(SHELVES, {
      methods: {
        read_json_file: ({ path }: Doc) =>
          String(path) in files
            ? { ok: true, content: files[String(path) as keyof typeof files] }
            : { ok: false },
      },
    });
    register(p, () => {
      throw new Error("no file");
    });
    await p.wait(0);
    await p.tab(t("settings_card_backup_title"));
    const imports = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
      (b) => b.textContent === t("settings_backup_import"),
    );
    await p.click(imports.at(-1) as HTMLElement);
    await p.click(p.button(t("settings_backup_import"), p.dialog()));
    await p.flush();
    expect(choices(p.dialog())).toHaveLength(4);
    await p.click(p.button(t("cancel"), p.dialog()));
    await shown(p);
    await p.click(p.button(t("import_more_options"), p.container));
    await p.click(p.button("Acme tabs"));
    await p.flush();
    expect(p.toasts.at(-1)?.body).toBe(t("import_error_failed", { path: "Acme tabs" }));
    expect(((p.saved().shelves ?? []) as Doc[]).map((shelf) => shelf.id)).toEqual(["a", "b"]);
    await p.close();
  });
});

describe("the edition's places in the pages", () => {
  it("draw the software rows after the system line and tell both places each refresh", async () => {
    const registry = {};
    sharedCoexistence(registry).publish({
      edition: "",
      version: "3.4.2",
      acts: true,
      line: "earlier",
    });
    const places = {
      diagnosticsSoftware: (_: unknown, refreshes: number) => (
        <span className="edition-row">{`Client: ${refreshes}`}</span>
      ),
      diagnostics: (_: unknown, refreshes: number) => (
        <span className="edition-block">{`Block: ${refreshes}`}</span>
      ),
    };
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { ports: { coexistence: sharedCoexistence(registry) }, screens: { places } },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await p.wait(10);
    const row = p.page.querySelector(".edition-row") as HTMLElement;
    const card = row.closest(".ds-diag-card") as HTMLElement;
    expect(card.textContent).toContain(t("diag_software"));
    const text = card.textContent ?? "";
    expect(text.indexOf(t("diag_os"))).toBeLessThan(text.indexOf("Client: 0"));
    expect(text.indexOf("Client: 0")).toBeLessThan(text.indexOf("Other copy"));
    expect(p.page.querySelector(".edition-block")?.closest(".ds-diag-card")).toBeNull();
    await p.press(t("diag_refresh"), p.page);
    await p.press(t("diag_refresh"), p.page);
    expect(p.page.querySelector(".edition-row")?.textContent).toBe("Client: 2");
    expect(p.page.querySelector(".edition-block")?.textContent).toBe("Block: 2");
    await p.close();
  });

  it("put the edition's overview items first, after the item they name or at the group's end", async () => {
    const places = {
      overviewFeatures: (_: unknown, group: string) =>
        group === "about_group_shelves_filters"
          ? [
              "Plain",
              { text: "After sources", after: "about_feature_sources" },
              { text: "First", after: "start" },
              { text: "Unknown", after: "about_feature_nothing" },
            ]
          : [],
    };
    const p = await drawPanel(BASE, { pages: true, hostPage: true, screens: { places } });
    await p.drawPage(DOCS);
    const group = Array.from(p.page.querySelectorAll<HTMLElement>(".sh-collapsible")).find((c) =>
      c.textContent?.startsWith(t("about_group_shelves_filters")),
    );
    const header = group?.querySelector<HTMLElement>("[aria-expanded]");
    if (header?.getAttribute("aria-expanded") === "false") await p.click(header);
    const items = Array.from(group?.querySelectorAll("li") ?? []).map((li) => li.textContent);
    expect(items[0]).toBe("First");
    expect(items.slice(1, 4)).toEqual([
      t("about_feature_shelves"),
      t("about_feature_sources"),
      "After sources",
    ]);
    expect(items.slice(-2)).toEqual(["Plain", "Unknown"]);
    await p.close();
  });
});

describe("the Developer tab", () => {
  it("shows the overlay's options, simulates a device, inspects a shelf and lists the log", async () => {
    const p = await settingsPage({
      ...SHELVES,
      advancedModeEnabled: true,
      devModeEnabled: true,
      debugOverlayEnabled: true,
    });
    p.start.log.logger().warn("something odd", { shelf: "a" });
    await p.tab(t("settings_card_developer_title"));
    const text = p.pageText();
    expect(text).toContain(t("dev_overlay_corner"));
    expect(text).toContain(t("dev_overlay_show_fps"));
    expect(text).toContain(t("perf_title"));
    await p.open(t("settings_advanced_logs_title"));
    expect(p.pageText()).toContain("something odd");
    await p.open(t("resolver_title"));
    await p.press(t("resolver_run"), p.page);
    await p.flush();
    expect(p.pageText()).toContain(t("resolver_total"));
    p.screen().facade.simulation.set({ kind: "frame" });
    expect(p.screen().facade.simulation.current()).toEqual({ kind: "frame" });
    await p.close();
  });
});

describe("the documentation", () => {
  it("has eight tabs, walks their texts and links only what the edition gives", async () => {
    const p = await drawPanel(BASE, {
      pages: true,
      hostPage: true,
      screens: {
        links: {
          repository: "https://example.org/repo",
          donation: { address: "https://example.org/give", label: "Give" },
        },
      },
    });
    await p.drawPage(DOCS);
    const tabs = Array.from(p.page.querySelectorAll('[role="tab"]')).map((x) =>
      x.textContent?.trim(),
    );
    expect(tabs).toEqual([
      t("docs_overview_title"),
      t("about_howto_title"),
      t("docs_shelves_title"),
      t("docs_smart_shelves_title"),
      t("docs_filters_title"),
      t("docs_sort_title"),
      t("docs_online_title"),
      t("about"),
    ]);
    expect(p.page.textContent).toContain(t("about_feature_settings_page"));
    await p.click(named(p.page, '[role="tab"]', t("docs_filters_title")) as HTMLElement);
    expect(p.page.textContent).toContain(t("filter_type_group"));
    await p.click(named(p.page, '[role="tab"]', t("about")) as HTMLElement);
    expect(p.page.querySelector("svg[role='img'], [aria-label='Give']")).not.toBeNull();
    await p.click(named(p.page, "button", t("about_learn_more_github")) as HTMLElement);
    expect(p.addresses).toEqual(["https://example.org/repo"]);
    expect(named(p.page, "button", t("about_discord"))).toBeUndefined();
    expect(named(p.page, "button", t("about_report_bug"))).toBeUndefined();
    await p.close();
  });
});

describe("the assistant and the tour", () => {
  it("reviews and applies the Living room in one save, then undoes it", async () => {
    const p = await drawPanel({
      ...BASE,
      showcaseSeen: true,
      shelves: [
        { id: "f", title: "Fav", enabled: true, source: { type: "tab", tab: "favorites" } },
      ],
    });
    const title = p.container.querySelector(".ds-title-row") as HTMLElement;
    await p.click(named(title, "button, [role='button']", t("setup_wizard_open")) as HTMLElement);
    const size = () => p.dialog().querySelector(".sh-modal")?.getAttribute("data-sh-size");
    expect(size()).toBe("full");
    const tiles = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-tile"));
    await p.click(
      tiles.find((x) => x.textContent?.includes(t("setup_pack_living_room_title"))) as HTMLElement,
    );
    expect(p.dialog().textContent).toContain(t("setup_count_shelves", { count: 1 }));
    expect(p.dialog().textContent).toContain(t("setup_preview_have"));
    expect(size()).toBe("full");
    await p.click(named(p.dialog(), "button", t("setup_apply")) as HTMLElement);
    expect(p.written).toHaveLength(2);
    expect(p.written[0]).toMatchObject({ lastSetupApply: { packId: "living_room" } });
    expect(p.saved().setupWizardSeen).toBe(true);
    expect(p.dialog().textContent).toContain(t("setup_done_title"));
    expect(size()).toBe("full");
    await p.click(named(p.dialog(), "button", t("setup_undo")) as HTMLElement);
    expect(p.saved().lastSetupApply).toBeUndefined();
    expect(p.toasts.map((x) => x.body)).toEqual([
      t("setup_applied_toast"),
      t("setup_reverted_toast"),
    ]);
    await p.close();
  });

  it("shows the tour once on a first run and adds the default shelves", async () => {
    const p = await drawPanel({ enabled: false, shelves: [] }, { methods: {} });
    expect(p.dialog().textContent).toContain(t("showcase_welcome_title"));
    await p.click(named(p.dialog(), "button", t("showcase_skip")) as HTMLElement);
    expect(p.dialog().textContent).toContain(t("showcase_final_title"));
    await p.click(named(p.dialog(), "button", t("showcase_choice_default")) as HTMLElement);
    expect(p.written[0]?.showcaseSeen).toBe(true);
    expect(p.saved().shelves).toHaveLength(3);
    await p.close();
  });
});

describe("what other screens open", () => {
  it("reports the Home's failure and opens Backup from the recovered toast", async () => {
    const p = await drawPanel(BASE, {
      pages: true,
      hostPage: true,
      methods: { was_settings_recovered: () => true },
      screens: { report: { address: "https://example.org/new" } },
    });
    p.start.features?.mounts.report("home", true, "it broke");
    await p.flush();
    await p.click(named(p.container, "button", t("mount_crash_report")) as HTMLElement);
    expect(p.dialog().textContent).toContain(t("report_issue_title"));
    await p.env.advance(5_000);
    const recovered = p.toasts.find((x) => x.body === t("settings_recovered_toast_body"));
    recovered?.onActivate?.();
    expect(p.opened).toEqual([SETTINGS]);
    await p.close();
  });
});

describe("the facade of the pages", () => {
  it("lists every statistics provider, one that throws empty, and counts the features its commands use", async () => {
    const p = await drawPanel(SHELVES);
    p.start.activation?.registry.register("statisticsProvider", "mount:1", {
      id: "plugin.stats",
      displayName: "Plugin",
      resolve: () => {
        throw new Error("no");
      },
    } as never);
    const facade = p.screen().facade;
    const groups = await facade.statistics();
    expect(groups.map((g) => [g.id, g.own, g.entries.length > 0])).toEqual([
      ["deck-shelves.library", true, true],
      ["deck-shelves.shelf-stats", true, true],
      ["plugin.stats", false, false],
    ]);
    await facade.commands.add({ title: "New" });
    await facade.commands.remove("a");
    await facade.profiles.applyFactory();
    expect(facade.usage.summary().featureUse).toEqual({
      shelf_create: 1,
      shelf_delete: 1,
      profile: 1,
    });
    await p.close();
  });
});

describe("the Statistics and Suggestions tabs", () => {
  it("draw the trends, the library and the usage, and clear the usage", async () => {
    const p = await settingsPage(SHELVES);
    const usage = p.start.features?.usage;
    usage?.cardLaunched("game", "a");
    usage?.featureUsed("search");
    await p.tab(t("settings_card_statistics_title"));
    await p.wait(100);
    const text = p.pageText();
    expect(text).toContain(t("settings_statistics_trends"));
    expect(text).toContain(t("settings_statistics_usage"));
    expect(text).toContain(`${t("settings_statistics_usage_days")}: 1`);
    // Each chart shows its title over it, as the 3.4.2 tab did.
    expect(text).toContain(t("settings_statistics_chart_activity"));
    expect(text).toContain(t("settings_statistics_chart_cumulative"));
    await p.press(t("settings_statistics_usage_clear"), p.page);
    await p.press(t("settings_statistics_usage_clear"), p.dialog());
    expect(usage?.summary().totalDays).toBe(0);
    await p.close();
  });

  it("count no hidden games where the place leaves them out", async () => {
    const bars = async (more: object) => {
      const library = Object.assign(fakeLibrary(games(3, (i) => ({ favorite: i === 0 }))), more);
      const p = await settingsPage(SHELVES, { ports: { library } });
      await p.tab(t("settings_card_statistics_title"));
      await p.wait(100);
      const list = named(p.page, '[role="list"]', t("settings_statistics_lib_composition"));
      const text = list?.textContent ?? "";
      await p.close();
      return text;
    };
    const told = await bars({});
    expect(told).toContain(t("stat_favorite_games"));
    expect(told).toContain(t("stat_hidden_games"));
    const leftOut = await bars({ tellsHidden: () => false });
    expect(leftOut).toContain(t("stat_favorite_games"));
    expect(leftOut).not.toContain(t("stat_hidden_games"));
    expect(leftOut).not.toContain("hidden_games");
  });

  it("ask no provider and read no usage at Light, whose tab holds the recap alone", async () => {
    const asked = vi.fn(() => []);
    const provider = { id: "plugin.stats", displayName: "Plugin", resolve: asked } as never;
    let read: boolean[] = [];
    const groupsAt = async (fields: Doc) => {
      const p = await settingsPage({ ...SHELVES, ...fields });
      p.start.activation?.registry.register("statisticsProvider", "mount:1", provider);
      const { usage } = p.start.features ?? {};
      if (!usage) throw new Error("no usage");
      const reads = [vi.spyOn(usage, "summary"), vi.spyOn(usage, "daily")];
      usage.featureUsed("search");
      await p.tab(t("settings_card_statistics_title"));
      await p.wait(100);
      read = reads.map((spy) => spy.mock.calls.length > 0);
      const marks = Array.from(p.page.querySelectorAll('[data-ds-target^="group:"]'));
      const groups = marks.map((mark) => mark.getAttribute("data-ds-target"));
      await p.close();
      return groups;
    };
    expect(await groupsAt({ lightModeEnabled: true })).toEqual(["group:stat-rewind"]);
    expect(asked).not.toHaveBeenCalled();
    expect(read).toEqual([false, false]);
    expect(await groupsAt({})).toContain("group:stat-usage");
    expect(asked).toHaveBeenCalledOnce();
    expect(read).toEqual([true, true]);
  });

  it("give the trends' figures a way across and each share bar a stop", async () => {
    const p = await settingsPage(SHELVES, { focus: true });
    p.start.features?.usage?.cardLaunched("game", "a");
    const tab = named(p.page, '[role="tab"]', t("settings_card_statistics_title")) as HTMLElement;
    await act(async () => pressOn(tab, "OK"));
    await p.wait(100);
    const kpis = p.page.querySelector(".ds-stat-kpis") as HTMLElement;
    expect(focusProps(kpis)["flow-children"]).toBe("grid");
    const meters = Array.from(p.page.querySelectorAll(".ds-stat-meter"));
    expect(meters.length).toBeGreaterThan(0);
    for (const meter of meters) expect(focusProps(meter).onActivate).toBeTypeOf("function");
    await p.close();
  });

  it("say the earlier records are pending the choice, with the way to it", async () => {
    const p = await settingsPage(SHELVES);
    const history = p.start.features?.history;
    if (history) history.unassigned.pending = async () => true;
    await p.tab(t("settings_card_statistics_title"));
    await p.wait(100);
    expect(p.pageText()).toContain(t("settings_statistics_earlier_pending"));
    await p.press(t("settings_statistics_earlier_open"), p.page);
    expect(p.opened.at(-1)).toBe(SETTINGS);
    await p.close();
  });

  it("offer a first shelf under its name, add it, and mark the suggestions seen", async () => {
    const p = await settingsPage({ enabled: true, shelves: [], showcaseSeen: true });
    await p.tab(t("settings_card_suggestions_title"));
    await p.wait(100);
    expect(p.pageText()).toContain(t("stat_suggestion_first_shelf"));
    expect(p.pageText()).toContain(t("settings_suggestions_new"));
    const tile = Array.from(p.page.querySelectorAll<HTMLElement>(".sh-tile")).find((x) =>
      x.textContent?.includes(t("stat_suggestion_first_shelf")),
    ) as HTMLElement;
    expect(tile.querySelector(".sh-tile__title")?.textContent).toBe(t("template_favorites"));
    expect(tile.querySelector(".ds-suggestion__action")?.textContent).toBe(
      t("settings_statistics_suggestion_apply"),
    );
    await p.click(tile);
    expect(p.saved().shelves).toHaveLength(1);
    await p.close();
  });

  it("toast an unseen suggestion 18 s after the start, opening the tab", async () => {
    const p = await drawPanel(
      { enabled: true, shelves: [], templateSuggestionsEnabled: true, showcaseSeen: true },
      { pages: true },
    );
    await p.env.advance(18_000);
    const told = p.toasts.find((x) => x.body === t("suggestion_toast_body"));
    expect(told).toBeDefined();
    told?.onActivate?.();
    expect(p.opened).toEqual([SETTINGS]);
    await p.close();
    const light = await drawPanel({
      enabled: true,
      shelves: [],
      templateSuggestionsEnabled: true,
      lightModeEnabled: true,
      showcaseSeen: true,
    });
    await light.env.advance(18_000);
    expect(light.toasts.some((x) => x.body === t("suggestion_toast_body"))).toBe(false);
    await light.close();
  });
});

describe("Safe Mode in the Diagnostics, the recovery and the notice", () => {
  const BOOTS = "boot-outcomes-v1";
  const SAFE = {
    started: false,
    completed: false,
    boots: ["incomplete", "complete", "incomplete", "incomplete"],
    safeMode: true,
  };
  const LINE =
    "Safe Mode: on, after starts that did not finish · incomplete, complete, incomplete, incomplete";
  const REPORT = {
    address: "https://example.org/new",
    fields: (_: unknown, safeMode: string) => ({ safe_mode: safeMode }),
  };

  /** A first activation since the client started, over this storage. */
  const firstStart = (storage: StoragePort) => ({
    ports: { storage, lifecycle: { activationId: "a1", newSession: true } },
  });
  // Refuses only the boots' record, which is what the leave writes.
  function refusing(initial: Doc): StoragePort {
    const inner = memoryStorage(initial);
    return {
      ...inner,
      write: (key, value) =>
        key === BOOTS ? Promise.reject(new Error("full")) : inner.write(key, value),
    };
  }

  async function diagnostics(storage: StoragePort, options: PanelOptions = {}) {
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { ...firstStart(storage), screens: { report: REPORT }, ...options },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await p.wait(10);
    return p;
  }
  const recoveryButtons = (root: ParentNode) =>
    Array.from(root.querySelectorAll<HTMLElement>(".ds-diag-card button")).map((b) =>
      b.textContent?.trim(),
    );
  // The labels of the rows that carry a cache size, in the order drawn.
  const cacheRows = (root: ParentNode) =>
    Array.from(root.querySelectorAll(".ds-cache-size")).map(
      (size) => size.closest(".sh-row")?.querySelector(".sh-row__label")?.textContent,
    );
  async function confirm(p: Awaited<ReturnType<typeof settingsPage>>, label: string) {
    await p.press(label, p.page);
    const asked = p.dialog().textContent ?? "";
    await p.click(named(p.dialog(), "button", t("confirm_continue")) as HTMLElement);
    await p.wait(10);
    return asked;
  }

  it("carries the line with its source and the boots in the section and the report", async () => {
    const p = await diagnostics(memoryStorage({ [BOOTS]: SAFE }));
    expect(p.pageText()).toContain(
      `${t("diag_safe_mode")}${t("diag_safe_mode_boots")} · incomplete, complete, incomplete, incomplete`,
    );
    await p.drawPage(DOCS);
    await p.tab(t("about"));
    await p.press(t("about_report_bug"), p.page);
    await p.wait(10);
    const sent = new URL(p.addresses[0] as string).searchParams;
    expect(sent.get("context")).toContain(LINE);
    expect(`Safe Mode: ${sent.get("safe_mode")}`).toBe(LINE);
    await p.close();
    const off = await diagnostics(memoryStorage());
    expect(off.pageText()).toContain(`${t("diag_safe_mode")}${t("diag_safe_mode_off")}`);
    await off.close();
  });

  it("offers the four recovery actions, each asked with its scope and told with its result", async () => {
    const kept = new Map([["old", "x".repeat(2048)]]);
    const earlier = {
      size: () => [...kept.values()].reduce((n, v) => n + v.length, 0),
      clear: () => kept.clear(),
    };
    const p = await diagnostics(memoryStorage({ [BOOTS]: SAFE }), {
      screens: { report: REPORT, caches: { earlier } },
    });
    const actions = [
      t("recovery_export"),
      t("safe_mode_leave"),
      t("recovery_clear_run_state"),
      t("recovery_clear_caches"),
    ];
    expect(recoveryButtons(p.page).slice(-4)).toEqual(actions);
    p.start.features?.mounts.report("home", true, "boom");
    const asked = await confirm(p, t("recovery_clear_run_state"));
    expect(asked).toContain(t("recovery_clear_run_state_scope"));
    const parts = [t("recovery_part_boots"), t("recovery_part_home")].join(", ");
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_cleared", { parts }));
    expect(recoveryButtons(p.page)).not.toContain(t("safe_mode_leave"));
    await confirm(p, t("recovery_clear_run_state"));
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_nothing"));
    expect(await confirm(p, t("recovery_clear_caches"))).toContain(
      t("recovery_clear_caches_scope"),
    );
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_caches_cleared", { size: "2.0 KB" }));
    await confirm(p, t("recovery_clear_caches"));
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_nothing"));
    expect(p.written).toEqual([]);
    await p.close();
  });

  it("says the start record stayed when the storage refuses it", async () => {
    const p = await diagnostics(refusing({ [BOOTS]: SAFE }));
    await confirm(p, t("recovery_clear_run_state"));
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_refused"));
    expect(p.start.features?.safeMode.current()).toBe(true);
    await p.close();
  });

  it("lists the edition's earlier records last and clears them with the rest", async () => {
    const kept = new Map([["old", "x".repeat(2048)]]);
    const earlier = {
      size: () => [...kept.values()].reduce((n, v) => n + v.length, 0),
      clear: () => kept.clear(),
    };
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { screens: { caches: { earlier } } },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("cache_management_title"));
    await p.wait(10);
    expect(cacheRows(p.page).slice(-3)).toEqual([
      t("cache_group_adaptive_timeout"),
      t("cache_group_languages"),
      t("cache_group_earlier"),
    ]);
    await confirm(p, t("cache_clear_all"));
    expect(kept.size).toBe(0);
    await p.close();
    const none = await settingsPage({ ...SHELVES, advancedModeEnabled: true });
    await none.tab(t("settings_card_advanced_title"));
    await none.open(t("cache_management_title"));
    expect(none.pageText()).not.toContain(t("cache_group_earlier"));
    await none.close();
  });

  it("gives the games' languages their size last of the thirteen and clears them alone", async () => {
    const said = { complete: true, interface: ["en"], audio: ["en"], subtitles: ["en"] };
    let at = 0;
    const languages: AppLanguages = {
      of: () => ["en"],
      lists: async (ids, { arrived }) => arrived(new Map(ids.map((id) => [id, { at, ...said }]))),
    };
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true, onlineFeaturesEnabled: true },
      { ports: { library: fakeLibrary([], { languages }) } },
    );
    at = p.env.clock.now();
    p.start.features?.online.languages.ask(() => ({ unknown: [10, 20, 30], answered: [] }));
    await p.wait(6_000);
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("cache_management_title"));
    await p.wait(10);
    const texts = (selector: string) =>
      Array.from(p.page.querySelectorAll(selector)).map((el) => el.textContent);
    const clears = () =>
      Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
        (b) => b.textContent?.trim() === t("cache_clear"),
      );
    expect(cacheRows(p.page)).toHaveLength(13);
    expect(cacheRows(p.page).at(-1)).toBe(t("cache_group_languages"));
    expect(texts(".ds-cache-size").at(-1)).toMatch(/^\d+ B$/);
    await p.click(clears().at(-1) as HTMLElement);
    await p.wait(10);
    expect(p.toasts.at(-1)?.body).toBe(t("cache_cleared"));
    expect(texts(".ds-cache-size").at(-1)).toBe("—");
    expect(p.start.features?.online.languages.lists(10)).toBeUndefined();
    await p.close();
  });

  it("shows the notice with the recovery and a report with the line, and goes once the leave is written", async () => {
    const p = await drawPanel(BASE, {
      pages: true,
      hostPage: true,
      ...firstStart(memoryStorage({ [BOOTS]: SAFE })),
      screens: { report: REPORT },
    });
    expect(p.container.textContent).toContain(t("safe_mode_desc"));
    for (const label of [
      t("recovery_export"),
      t("recovery_clear_run_state"),
      t("recovery_clear_caches"),
      t("mount_crash_report"),
    ])
      expect(named(p.container, "button, [role='menuitem']", label)).toBeDefined();
    await p.click(
      named(p.container, "button, [role='menuitem']", t("mount_crash_report")) as HTMLElement,
    );
    await p.click(named(p.dialog(), "button", t("confirm_continue")) as HTMLElement);
    await p.env.advance(10);
    expect(new URL(p.addresses[0] as string).searchParams.get("context")).toContain(LINE);
    await p.click(named(p.container, "button", t("safe_mode_leave")) as HTMLElement);
    await p.flush();
    expect(p.container.textContent).not.toContain(t("safe_mode_title"));
    expect(p.toasts.at(-1)?.body).toBe(t("safe_mode_left"));
    await p.close();
  });

  it("keeps the notice when the storage refuses the leave", async () => {
    const p = await drawPanel(BASE, firstStart(refusing({ [BOOTS]: SAFE })));
    await p.click(named(p.container, "button", t("safe_mode_leave")) as HTMLElement);
    await p.flush();
    expect(p.container.textContent).toContain(t("safe_mode_title"));
    expect(p.toasts.at(-1)?.body).toBe(t("recovery_refused"));
    await p.close();
  });

  it("offers the place's Safe Mode the recovery but no leave", async () => {
    const p = await drawPanel(BASE, {
      ports: { lifecycle: { activationId: "a1", safeMode: true } },
    });
    expect(p.container.textContent).toContain(t("safe_mode_title"));
    expect(named(p.container, "button", t("safe_mode_leave"))).toBeUndefined();
    expect(named(p.container, "button", t("recovery_clear_caches"))).toBeDefined();
    await p.close();
  });
});
