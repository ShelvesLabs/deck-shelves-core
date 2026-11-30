// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import { settingsTabs } from "../../src/presentation/pages/settings";
import type { InputEvent } from "../../src/ports";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";

type Doc = Record<string, any>;
const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const SETTINGS = "/deck-shelves/settings";
const DOCS = "/deck-shelves/about";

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
  it("register under the plugin's paths, open from the title row and go away at the teardown", async () => {
    const p = await drawPanel(BASE, { pages: true, hostPage: true });
    expect([...p.pages.keys()]).toEqual([SETTINGS, DOCS]);
    const title = p.container.querySelector(".ds-title-row") as HTMLElement;
    await p.click(named(title, "button, [role='button']", t("settings_page_title")) as HTMLElement);
    await p.click(named(title, "button, [role='button']", t("about")) as HTMLElement);
    expect(p.opened).toEqual([SETTINGS, DOCS]);
    expect(named(title, "button, [role='button']", t("setup_wizard_open"))).toBeDefined();
    await p.close();
    expect(p.pages.size).toBe(0);
    const without = await drawPanel(BASE);
    const row = without.container.querySelector(".ds-title-row") as HTMLElement;
    expect(named(row, "button, [role='button']", t("about"))).toBeUndefined();
    await without.close();
  });

  it("draw the header with the current page, the version line and back through the port", async () => {
    const p = await settingsPage();
    expect(p.pageText()).toContain(t("settings_page_title"));
    expect(p.pageText()).toContain(`${t("about_version")}: 3.5.0`);
    const current = named(p.page, "button, [role='button']", t("settings_page_title"));
    expect(current?.getAttribute("aria-current")).toBeTruthy();
    await p.press(t("setup_back"), p.page);
    expect(p.opened.at(-1)).toBe("back");
    await p.close();
  });

  it("show the tabs each mode allows", () => {
    expect(settingsTabs({}, false)).toEqual([
      "shelves",
      "profiles",
      "bindings",
      "backup",
      "suggestions",
      "statistics",
    ]);
    expect(settingsTabs({}, true)).toEqual([
      "shelves",
      "profiles",
      "integrations",
      "bindings",
      "backup",
      "suggestions",
      "statistics",
    ]);
    expect(settingsTabs({ lightModeEnabled: true }, true)).toEqual([
      "shelves",
      "profiles",
      "backup",
    ]);
    expect(settingsTabs({ advancedModeEnabled: true, devModeEnabled: true }, false)).toEqual([
      "shelves",
      "profiles",
      "integrations",
      "bindings",
      "backup",
      "suggestions",
      "statistics",
      "advanced",
      "developer",
    ]);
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
    expect(p.saved().shelves.map((s: Doc) => s.id)).toEqual(["b", "a"]);
    await p.press(t("unified_list_enabled"), p.page);
    expect(p.saved().unifiedListEnabled).toBe(true);
    await p.press(t("settings_move_down"), p.page);
    expect(p.saved().allShelvesOrder).toEqual(["a", "b", "x", "y"]);
    await p.press(t("settings_delete_action"), p.page);
    expect(p.dialog().textContent).toContain(t("delete_shelf"));
    await p.close();
  });
});

describe("the Profiles tab", () => {
  const PROFILES = {
    ...SHELVES,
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
});

const named_ = (name: string, button = 1): InputEvent => ({
  device: "controller",
  button,
  name: name as any,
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
      (b) => b.textContent === t("binding_capture"),
    );
    await p.click(captures[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("binding_waiting"));
    await p.env.advance(300);
    await p.sendInput(named_("L4", 44));
    expect(p.dialog().textContent).toContain("raw id 44 → L4");
    await p.env.advance(300);
    expect(p.saved().buttonBindings.cardHideRemove).toBe("L4");
    await p.click(captures[0] as HTMLElement);
    await p.env.advance(300);
    await p.sendInput(named_("X"));
    await p.env.advance(100);
    await p.sendInput(named_("X"));
    await p.env.advance(300);
    expect(p.saved().buttonBindings.cardHideRemove).toBe("X+X");
    const deletes = Array.from(p.page.querySelectorAll<HTMLElement>("button")).filter(
      (b) => b.textContent === t("binding_delete"),
    );
    await p.click(deletes[0] as HTMLElement);
    expect(p.saved().buttonBindings.cardHideRemove).toBeNull();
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
    expect(p.pageText()).not.toContain(t("binding_capture"));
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
    expect(exports).toHaveLength(4);
    await p.click(exports[0] as HTMLElement);
    expect(p.dialog().textContent).toContain(t("export_shelves"));
    await p.close();
  });

  it("reset by scope, list the snapshots, clear the caches and turn the developer mode on", async () => {
    const p = await settingsPage(
      { ...SHELVES, advancedModeEnabled: true },
      { snapshots: [SNAPSHOT] },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.press(t("settings_advanced_reset_shelves"), p.page);
    expect(p.dialog().textContent).toContain(t("reset_shelves_confirm_title"));
    await p.open(t("snapshot_title"));
    expect(p.pageText()).toContain(t("snapshot_origin_manual"));
    expect(p.pageText()).toContain("2.0 KB");
    await p.open(t("cache_management_title"));
    for (const id of ["images", "smart_shelves", "theme_discovery"])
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
            memTotalBytes: 16 * 1024 ** 3,
            externalDisks: [],
            supported: true,
          }),
        },
        screens: {
          report: { address: "https://example.org/new", fields: () => ({ os: "SteamOS" }) },
        },
      },
    );
    await p.tab(t("settings_card_advanced_title"));
    await p.open(t("diagnostics_title"));
    await p.wait(10);
    const text = p.pageText();
    expect(text).toContain("Steam Deck (OLED)");
    expect(text).toContain("APU (8)");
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
    expect(sent.searchParams.get("context")).toContain("OS: SteamOS 3.7 (x86_64)");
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
    const tiles = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-tile"));
    await p.click(
      tiles.find((x) => x.textContent?.includes(t("setup_pack_living_room_title"))) as HTMLElement,
    );
    expect(p.dialog().textContent).toContain(t("setup_count_shelves", { count: 1 }));
    expect(p.dialog().textContent).toContain(t("setup_preview_have"));
    await p.click(named(p.dialog(), "button", t("setup_apply")) as HTMLElement);
    expect(p.written).toHaveLength(2);
    expect(p.written[0]).toMatchObject({ lastSetupApply: { packId: "living_room" } });
    expect(p.saved().setupWizardSeen).toBe(true);
    expect(p.dialog().textContent).toContain(t("setup_done_title"));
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
    await p.press(t("settings_statistics_usage_clear"), p.page);
    await p.press(t("settings_statistics_usage_clear"), p.dialog());
    expect(usage?.summary().totalDays).toBe(0);
    await p.close();
  });

  it("offer a first shelf, add it, and mark the suggestions seen", async () => {
    const p = await settingsPage({ enabled: true, shelves: [], showcaseSeen: true });
    await p.tab(t("settings_card_suggestions_title"));
    await p.wait(100);
    expect(p.pageText()).toContain(t("stat_suggestion_first_shelf"));
    expect(p.pageText()).toContain(t("settings_suggestions_new"));
    await p.click(
      Array.from(p.page.querySelectorAll<HTMLElement>(".sh-tile")).find((x) =>
        x.textContent?.includes(t("settings_statistics_suggestion_apply")),
      ) as HTMLElement,
    );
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
