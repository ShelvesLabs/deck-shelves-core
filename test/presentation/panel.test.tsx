// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import english from "../../i18n/en-US.json";
import { sharedCoexistence } from "../../src/coexistence/shared";
import { SCREEN_CSS } from "../../src/presentation/screen";
import { LANGUAGES } from "../../src/presentation/texts";
import { focusProps } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";
import { themeCss } from "../../src/presentation/theme";

const catalogOf = (language: string): Record<string, string> =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "i18n", `${language}.json`), "utf8"),
  );

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const shelf = (id: string, fields: Doc = {}) => ({
  id,
  title: id.toUpperCase(),
  enabled: true,
  source: { type: "filter", filter: { condition: { filter: "installed" } } },
  ...fields,
});

// Every parent on, so every switch of the row table is drawn.
const EVERYTHING: Doc = {
  ...BASE,
  hideRecents: true,
  notificationsDisabled: true,
  notificationsDisabledAreas: ["update"],
  onlineFeaturesEnabled: true,
  onlinePrivacyAccepted: true,
  onlineHideOwnedGames: true,
  onlineHideOwnedNonSteam: true,
  advancedModeEnabled: true,
  contextSearchEnabled: true,
  showcaseModeEnabled: true,
  screensaverShelvesEnabled: true,
  screensaverShelvesIncludeScreenshots: true,
  screensaverDescriptionEnabled: true,
  smartShelvesEnabled: true,
  globalEnableLogo: true,
  globalEnableDescription: true,
  globalFriendsPlayingOverlay: true,
  globalGameInfoAbove: true,
  globalHideShelfTitle: true,
};

// The row text, the field it saves and the value one press saves, in the panel's order.
const ROWS: readonly [string, string, unknown][] = [
  ["enabled", "enabled", false],
  ["game_context_menu_enabled", "gameContextMenuEnabled", false],
  ["hide_recents", "hideRecents", false],
  ["shelf_hero_background", "shelfHeroBackground", true],
  ["recents_replace_source", "recentsReplaceSource", true],
  ["hide_home_tabs", "hideHomeTabs", true],
  ["auto_collapse_enabled", "autoCollapseEnabled", true],
  ["notifications_disabled_label", "notificationsDisabled", false],
  ["notifications_area_shelves", "notificationsDisabledAreas", ["update", "shelves"]],
  ["check_for_updates", "updateNotifyEnabled", false],
  ["beta_channel_label", "betaChannelEnabled", true],
  ["offline_mode_enabled", "offlineModeEnabled", true],
  ["context_search_toggle", "contextSearchEnabled", false],
  ["context_search_keyboard", "contextSearchKeyboardEnabled", false],
  ["context_search_on_enter", "contextSearchOnEnter", true],
  ["side_nav_toggle", "sideNavEnabled", true],
  ["online_features", "onlineFeaturesEnabled", false],
  ["cloud_sync_enabled", "cloudSyncEnabled", true],
  ["online_wishlist", "onlineWishlistEnabled", false],
  ["online_metadata", "onlineMetadataEnabled", true],
  ["online_price_sort", "onlinePriceSortEnabled", false],
  ["hide_owned_non_steam", "onlineHideOwnedNonSteam", false],
  ["hide_owned_non_steam_cloud", "onlineHideOwnedNonSteamCloud", true],
  ["showcase_mode_enabled", "showcaseModeEnabled", false],
  ["showcase_randomize_label", "showcaseRandomize", true],
  ["showcase_stop_on_interaction_label", "showcaseStopOnInteraction", false],
  ["screensaver_shelves_enabled", "screensaverShelvesEnabled", false],
  ["screensaver_shelves_include_screenshots", "screensaverShelvesIncludeScreenshots", false],
  ["screensaver_online_screenshots", "screensaverOnlineScreenshotsEnabled", true],
  ["screensaver_logo_enabled", "screensaverLogoEnabled", false],
  ["screensaver_logo_at_top_label", "screensaverLogoAtTop", true],
  ["screensaver_logo_on_screenshots_label", "screensaverLogoOnScreenshots", false],
  ["screensaver_description_enabled", "screensaverDescriptionEnabled", false],
  ["screensaver_description_above_logo", "screensaverDescriptionAboveLogo", true],
  ["smart_shelves_enabled", "smartShelvesEnabled", false],
  ["smart_shelves_at_bottom", "smartShelvesAtBottom", true],
  ["match_native_size", "globalMatchNativeSize", true],
  ["highlight_first", "globalHighlightFirst", true],
  ["highlight_all", "globalHighlightAll", true],
  ["highlight_random", "globalHighlightRandom", true],
  ["enable_icon", "globalEnableIcon", true],
  ["description_below_logo", "globalDescriptionBelowLogo", true],
  ["logo_below_shelf_label", "globalLogoBelowShelf", true],
  ["hide_game_names", "globalHideGameNames", true],
  ["hide_status_line", "globalHideStatusLine", true],
  ["hide_install_indicators", "globalHideInstallIndicator", true],
  ["hide_new_badge", "globalHideNewBadge", true],
  ["hide_discount_badge", "globalHideDiscountBadge", true],
  ["hide_compat_icons", "globalHideCompatIcons", true],
  ["hide_see_more_card", "globalHideSeeMore", true],
  ["hide_refresh_card", "globalHideRefreshCard", true],
  ["global_dedupe_by_name", "globalDedupeByName", true],
  ["global_hero_enabled", "globalHeroEnabled", true],
  ["friends_overlay_recent_label", "globalFriendsPlayingOverlayRecent", true],
  ["full_page_shelves_label", "globalFullPageShelf", true],
];

const withSync = { roamingStorage: { read: async () => undefined, write: async () => {} } };
const withScreensaver = {
  clientSettings: { readIdle: async () => ({}), writeIdle: async () => {} },
};

type Drawn = Awaited<ReturnType<typeof drawPanel>>;

// The count a section shows once closed, empty without one, undefined with no section drawn.
function closedCount(root: ParentNode, title: string) {
  const section = Array.from(root.querySelectorAll<HTMLElement>(".sh-collapsible")).find(
    (el) => el.querySelector(".sh-collapsible__title")?.textContent === title,
  );
  if (!section) return undefined;
  const open = section.querySelector<HTMLElement>('[aria-expanded="true"]');
  if (open) act(() => open.click());
  return section.querySelector(".sh-count")?.textContent ?? "";
}

// The interface level's choice of three, under its row's label.
const levelChoice = (p: Drawn) =>
  p.container.querySelector<HTMLElement>(
    `[role="radiogroup"][aria-label="${t("interface_level")}"]`,
  ) as HTMLElement;

// The level the choice shows as chosen.
const chosenLevel = (p: Drawn) =>
  levelChoice(p).querySelector('[role="radio"][aria-checked="true"]')?.textContent;

const pickLevel = (p: Drawn, name: string) => p.click(p.button(t(name), levelChoice(p)));

describe("the panel", () => {
  it("registers once with its title, icon, title row and body, and goes at the teardown", async () => {
    const p = await drawPanel();
    expect(p.panels).toHaveLength(1);
    expect(p.panel?.title).toBe("Deck Shelves");
    expect(p.panel?.iconMarkup).toMatch(/^<svg /);
    expect(p.container.querySelector(".ds-title-row")?.textContent).toBe("Deck Shelves");
    await p.close();
    expect(p.removed).toEqual(p.panels);
  });

  it("lays the title row's buttons out as one row for the focus", async () => {
    const p = await drawPanel(BASE, { focus: true, pages: true });
    const title = p.container.querySelector(".ds-title-row") as Element;
    expect(focusProps(title)["flow-children"]).toBe("row");
    await p.close();
  });

  it("tells once what the history keeps, and counts it seen in that opening", async () => {
    const p = await drawPanel();
    await p.flush();
    expect(p.text()).toContain(t("history_notice"));
    expect(p.start.features?.history.notice.pending()).toBe(false);
    await p.click(p.button(t("dismiss"), p.container));
    expect(p.text()).not.toContain(t("history_notice"));
    await p.close();
  });

  it("shows only the loading text until the document arrives", async () => {
    const p = await drawPanel(BASE, { noDocument: true });
    expect(p.text()).toBe(`Deck Shelves${t("loading")}`);
    await p.close();
  });

  it("draws its parts in 3.4.2's order", async () => {
    const p = await drawPanel(
      {
        ...BASE,
        advancedModeEnabled: true,
        savedFilters: [{ id: "f", name: "Kept", group: {} }],
        savedSmartFilters: [{ id: "s", name: "Smart kept", mode: "quick_play" }],
      },
      { ports: { lifecycle: { activationId: "a1", safeMode: true } } },
    );
    p.start.features?.mounts.report("home", true, "boom");
    p.start.features?.mounts.report("recents", true, "bust");
    await p.flush();
    const order = [
      t("enabled"),
      t("mount_crash_title"),
      t("safe_mode_title"),
      t("profile_section_title"),
      t("section_behavior"),
      t("section_additional_features"),
      t("section_navigation"),
      t("section_online"),
      t("section_experimental"),
      t("recents_replace_error_title"),
      t("shelves_section"),
      t("smart_section_header"),
      t("section_visual_global"),
      t("saved_filters_section"),
      t("saved_smart_filters_section"),
      "Deck Shelves · Version 3.5.0",
    ];
    // Each part after the one before it; the title row comes first.
    const text = p.text();
    let from = "Deck Shelves".length;
    for (const part of order) {
      const at = text.indexOf(part, from);
      expect([part, at >= 0]).toEqual([part, true]);
      from = at + part.length;
    }
    await p.close();
  });

  it("leaves out by the interface level what that level does not draw", async () => {
    const titles = (doc: Doc) =>
      drawPanel({ ...BASE, savedFilters: [{ id: "f", name: "Kept", group: {} }], ...doc });
    const always = [
      "profile_section_title",
      "section_behavior",
      "section_additional_features",
      "section_navigation",
      "section_online",
      "shelves_section",
      "section_visual_global",
    ];
    const normal = ["section_experimental", "saved_filters_section"];
    const drawn = (p: Awaited<ReturnType<typeof drawPanel>>) => (key: string) =>
      p.text().includes(t(key));
    const light = await titles({ lightModeEnabled: true });
    expect(always.every(drawn(light))).toBe(true);
    expect(drawn(light)("section_experimental")).toBe(false);
    expect(light.container.querySelector('[data-ds-target="section:saved_filters"]')).toBeNull();
    await light.close();
    const middle = await titles({});
    expect([...always, ...normal].every(drawn(middle))).toBe(true);
    await middle.close();
    const advanced = await titles({ advancedModeEnabled: true });
    expect([...always, ...normal].every(drawn(advanced))).toBe(true);
    await advanced.close();
  });

  it("counts in a closed section only the options its level draws, and in the column every one", async () => {
    const on = {
      ...BASE,
      schemaVersion: 3,
      globalHighlightFirst: true,
      globalEnableLogo: true,
      globalDescriptionScale: 150,
      betaChannelEnabled: true,
      showcaseModeEnabled: true,
      screensaverShelvesEnabled: true,
    };
    const titles = ["section_additional_features", "section_experimental", "section_visual_global"];
    const counts = async (fields: Doc) => {
      const p = await drawPanel({ ...on, ...fields }, { ports: withScreensaver, sidecar: true });
      await p.drawColumn();
      const found = [p.container, p.column].map((root) =>
        titles.map((title) => closedCount(root, t(title))),
      );
      await p.close();
      return found;
    };
    const all = ["1", "2", "3"];
    expect(await counts({ lightModeEnabled: true })).toEqual([["", "", "1"], all]);
    expect(await counts({})).toEqual([["1", "1", "2"], all]);
    expect(await counts({ advancedModeEnabled: true })).toEqual([all, all]);
  });

  it("saves the field of each row, once, with the value pressed", async () => {
    const p = await drawPanel(EVERYTHING, { ports: { ...withSync, ...withScreensaver } });
    await p.openAll();
    for (const [key, field, value] of ROWS) {
      await p.click(p.row(t(key)));
      expect([key, p.saved()[field]]).toEqual([key, value]);
      expect([key, p.written.length]).toEqual([key, 1]);
      // Pressed again, so the rows under it stay for the next ones.
      await p.click(p.row(t(key)));
      p.written.length = 0;
    }
    await p.close();
  });

  it("leaves out the rows of a place with no Home, recents row or app menu, and says so", async () => {
    const bare = { home: undefined, recents: undefined, appMenu: undefined };
    const p = await drawPanel(EVERYTHING, { ports: bare });
    await p.openAll();
    const labels = p.rows().map((row) => row.querySelector(".sh-row__label")?.textContent);
    const gone = [
      "enabled",
      "game_context_menu_enabled",
      "hide_recents",
      "shelf_hero_background",
      "recents_replace_source",
      "hide_home_tabs",
      "context_search_toggle",
      "context_search_keyboard",
      "context_search_on_enter",
      "side_nav_toggle",
    ];
    expect(gone.filter((key) => labels.includes(t(key)))).toEqual([]);
    expect(labels).toContain(t("auto_collapse_enabled"));
    expect(labels).toContain(t("check_for_updates"));
    expect(p.text()).toContain(t("place_without_home"));
    expect(p.text()).not.toContain(t("place_controls_left_out"));
    expect(p.text()).not.toContain(t("section_navigation"));
    expect(p.text()).not.toContain(t("context_search_look"));
    await p.close();
  });

  it("leaves out only what the place's Home and app menu lack, with one line for it", async () => {
    const home = { mount: () => ({ ready() {}, remove() {} }), overlay: () => undefined };
    const p = await drawPanel(EVERYTHING, { ports: { home, appMenu: {} } });
    await p.openAll();
    const labels = p.rows().map((row) => row.querySelector(".sh-row__label")?.textContent);
    const drawn = (key: string) => labels.includes(t(key));
    expect(["enabled", "context_search_toggle", "side_nav_toggle"].filter(drawn)).toHaveLength(3);
    expect(
      [
        "game_context_menu_enabled",
        "hide_recents",
        "shelf_hero_background",
        "hide_home_tabs",
      ].filter(drawn),
    ).toEqual([]);
    expect(p.text()).toContain(t("place_controls_left_out"));
    expect(p.text()).not.toContain(t("place_without_home"));
    await p.close();
  });

  it("says nothing of its place where every row has what it acts through", async () => {
    const p = await drawPanel(EVERYTHING);
    expect(p.text()).not.toContain(t("place_controls_left_out"));
    expect(p.text()).not.toContain(t("place_without_home"));
    await p.close();
  });

  it("sets the line under a switch set in as far as the switch", async () => {
    const p = await drawPanel({ ...EVERYTHING, recentsReplaceSource: true });
    await p.openAll();
    for (const [row, note] of [
      ["online_metadata", "online_metadata_desc"],
      ["recents_replace_source", "recents_replace_source_desc"],
    ]) {
      const line = Array.from(p.container.querySelectorAll(".ds-note")).find(
        (shown) => shown.textContent === t(note),
      );
      const level = p.row(t(row)).closest("[data-sh-indent]");
      expect(line?.getAttribute("data-sh-indent")).toBe(level?.getAttribute("data-sh-indent"));
      expect(line?.getAttribute("data-sh-indent")).toBe("1");
    }
    expect(themeCss).toContain('.ds-note[data-sh-indent="1"]');
    await p.close();
  });

  it("keeps only the latest copy by default and cleans now, where the place removes a copy", async () => {
    const DAY = 86_400_000;
    const held = new Map<string, string>();
    let unread = false;
    const sync = {
      read: async (key: string) => {
        if (unread) throw new Error("not read");
        return held.get(key);
      },
      write: async (key: string, value: string) => void held.set(key, value),
    };
    const syncing = { ...BASE, advancedModeEnabled: true, cloudSyncEnabled: true };
    /** The panel with the sync let run for this account, and its copy in the account. */
    const drawSyncing = async (roamingStorage: Doc) => {
      const p = await drawPanel(syncing, { ports: { roamingStorage } });
      await p.openAll();
      await p.env.advance(2_000);
      expect(p.text()).not.toContain(t("cloud_sync_keep_latest"));
      await p.click(p.button(t("cloud_sync_account_resume")));
      await p.click(p.button(t("cloud_sync_account_resume"), p.dialog()));
      await p.env.advance(2_000);
      await p.flush();
      expect(held.has("deck-shelves-core-sync-v1")).toBe(true);
      return p;
    };
    const fixed = await drawSyncing(sync);
    expect(fixed.text()).toContain(t("cloud_sync_enabled"));
    expect(fixed.text()).not.toContain(t("cloud_sync_keep_latest"));
    expect(fixed.text()).not.toContain(t("cloud_sync_clean_now"));
    await fixed.close();

    held.clear();
    const p = await drawSyncing({ ...sync, remove: async (key: string) => void held.delete(key) });
    const own = JSON.parse(held.get("deck-shelves-core-sync-v1") ?? "{}");
    const earlier = JSON.stringify({ ...own, updatedAt: p.env.clock.now() - DAY });
    held.set("deck-shelves-settings-sync-v2", earlier);
    expect(p.row(t("cloud_sync_keep_latest")).getAttribute("aria-checked")).toBe("false");
    expect(p.text()).toContain(t("cloud_sync_keep_latest_desc"));
    // The words and the button sit one above the other, under the switch, as its other rows do.
    const words = Array.from(p.container.querySelectorAll(".ds-note")).find((el) =>
      el.textContent?.includes(t("cloud_sync_keep_latest_desc")),
    );
    expect(words?.getAttribute("data-sh-indent")).toBe("1");
    expect(words?.querySelector("button")).toBeNull();
    expect(
      p.button(t("cloud_sync_clean_now")).closest(".ds-note")?.getAttribute("data-sh-indent"),
    ).toBe("1");
    await p.click(p.button(t("cloud_sync_clean_now")));
    expect(p.dialog().textContent).toContain(t("cloud_sync_clean_in_use"));
    expect(held.has("deck-shelves-settings-sync-v2")).toBe(true);
    await p.click(p.button(t("cloud_sync_clean_now"), p.dialog()));
    await p.flush();
    expect(held.has("deck-shelves-settings-sync-v2")).toBe(false);
    expect(p.text()).toMatch(/Before: [\d.,]+ (B|KB) · After: [\d.,]+ (B|KB)/);
    unread = true;
    held.set("deck-shelves-settings-sync-v2", earlier);
    await p.click(p.button(t("cloud_sync_clean_now")));
    await p.flush();
    expect(p.text()).toContain(t("cloud_sync_clean_unread"));
    expect(held.has("deck-shelves-settings-sync-v2")).toBe(true);
    await p.click(p.row(t("cloud_sync_keep_latest")));
    expect(p.saved().cloudSyncKeepLatestOnly).toBe(true);
    await p.click(p.row(t("cloud_sync_enabled")));
    expect(p.saved().cloudSyncEnabled).toBe(false);
    expect(p.text()).not.toContain(t("cloud_sync_clean_now"));
    await p.close();
  });

  it("keeps a row's field in the settings table", async () => {
    const table = await import("../../backend/deck_shelves_backend/sanitizer/settings-fields.json");
    for (const [, field] of ROWS) expect(Object.keys(table.fields)).toContain(field);
  });

  it("disables the rows that act on the Home while it failed, and shows Enabled off", async () => {
    const p = await drawPanel(EVERYTHING);
    p.start.features?.mounts.report("home", true, "x".repeat(200));
    await p.flush();
    const enabled = p.row(t("enabled"));
    expect(enabled.getAttribute("aria-checked")).toBe("false");
    expect(enabled.getAttribute("aria-disabled")).toBe("true");
    expect(p.row(t("hide_home_tabs")).getAttribute("aria-disabled")).not.toBe("true");
    expect(p.row(t("highlight_first")).getAttribute("aria-disabled")).toBe("true");
    expect(p.text()).toContain("x".repeat(140));
    expect(p.text()).not.toContain("x".repeat(141));
    await p.click(p.button(t("mount_crash_reset")));
    expect(p.start.features?.mounts.failed()).toBe(false);
    await p.close();
  });

  it("keeps Hide recents off while no shown shelf has an app", async () => {
    const empty = {
      ...BASE,
      shelves: [
        shelf("none", {
          source: { type: "filter", filter: { condition: { filter: "favorite" } } },
        }),
      ],
    };
    const p = await drawPanel(empty);
    await p.openAll();
    expect(p.row(t("hide_recents")).getAttribute("aria-disabled")).toBe("true");
    await p.close();
    const q = await drawPanel(BASE);
    await q.openAll();
    expect(q.row(t("hide_recents")).getAttribute("aria-disabled")).not.toBe("true");
    await q.close();
  });

  it("draws the interface level as a choice of three under its label, with no list to open", async () => {
    const p = await drawPanel(BASE);
    await p.openAll();
    const choice = levelChoice(p);
    const row = choice.closest(".sh-row") as HTMLElement;
    expect(row.querySelector(".sh-row__label")?.textContent).toBe(t("interface_level"));
    expect(row.getAttribute("data-sh-below")).toBe("true");
    expect(row.classList.contains("ds-level-row")).toBe(true);
    expect(row.querySelector('[aria-haspopup="listbox"]')).toBeNull();
    expect(Array.from(choice.querySelectorAll('[role="radio"]'), (o) => o.textContent)).toEqual(
      ["light", "normal", "advanced"].map((level) => t(`interface_level_${level}`)),
    );
    await p.close();
  });

  it("draws the interface level's choice as a strip across the row", () => {
    const rule = (selector: string) => {
      const at = themeCss.indexOf(`.ds-level-row ${selector} {`);
      return { at, body: themeCss.slice(at, themeCss.indexOf("}", at)) };
    };
    const track = rule(".sh-segmented");
    expect(track.body).toContain("flex: 1 1 100%;");
    expect(track.body).toContain("background: var(--sh-surface);");
    expect(rule(".sh-segmented__opt").body).toContain("flex: 1 1 0;");
    const chosen = rule('.sh-segmented__opt[aria-checked="true"]');
    expect(chosen.body).toContain("var(--sh-look-control-bg, var(--sh-control-bg))");
    // Focus is drawn over the chosen option, so its rule comes after.
    expect(rule(".sh-segmented__opt:is(.sh-focus, .gpfocus, :focus-visible)").at).toBeGreaterThan(
      chosen.at,
    );
  });

  it("sets the interface level's eye at the end of its strip, as tall as the strip", () => {
    const at = themeCss.indexOf(".ds-level-row .sh-row__after {");
    const body = themeCss.slice(at, themeCss.indexOf("}", at));
    expect(at).toBeGreaterThan(-1);
    expect(body).toContain("align-self: flex-end;");
    expect(body).toContain("min-height: calc(var(--sh-segment-h) + 2 * var(--ds-level-pad));");
  });

  it("saves the interface level in the two mode fields, one of them on at most", async () => {
    const p = await drawPanel(BASE);
    await p.openAll();
    expect(chosenLevel(p)).toBe(t("interface_level_normal"));
    const picks: [string, boolean, boolean][] = [
      ["interface_level_light", true, false],
      ["interface_level_advanced", false, true],
      ["interface_level_normal", false, false],
    ];
    for (const [name, light, advanced] of picks) {
      await pickLevel(p, name);
      expect([p.saved().lightModeEnabled, p.saved().advancedModeEnabled]).toEqual([
        light,
        advanced,
      ]);
      expect(chosenLevel(p)).toBe(t(name));
    }
    expect(p.text()).not.toContain(t("confirm_continue"));
    await p.close();
  });

  it("reads a file with both modes on as Advanced, and a pick writes one of them back", async () => {
    const p = await drawPanel({ ...BASE, lightModeEnabled: true, advancedModeEnabled: true });
    await p.openAll();
    expect(chosenLevel(p)).toBe(t("interface_level_advanced"));
    expect(p.written).toHaveLength(0);
    await pickLevel(p, "interface_level_light");
    expect([p.saved().lightModeEnabled, p.saved().advancedModeEnabled]).toEqual([true, false]);
    await p.close();
  });

  it("tags the title row with the level, and leaves it plain at Normal", async () => {
    const tagOf = (q: Awaited<ReturnType<typeof drawPanel>>) =>
      q.container.querySelector(".ds-title-row .sh-tag")?.textContent;
    const normal = await drawPanel(BASE);
    expect(tagOf(normal)).toBeUndefined();
    await normal.close();
    for (const [fields, name] of [
      [{ lightModeEnabled: true }, "interface_level_light"],
      [{ advancedModeEnabled: true }, "interface_level_advanced"],
    ] as const) {
      const p = await drawPanel({ ...BASE, ...fields });
      expect(tagOf(p)).toBe(t(name));
      await p.openAll();
      await pickLevel(p, "interface_level_normal");
      expect(tagOf(p)).toBeUndefined();
      await p.close();
    }
  });

  it("shows the level whole where it fits, its short form where not, and nothing narrower", async () => {
    // What each observer was told to follow, and what it tells.
    const laidOut = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(readonly tell: () => void) {}
        observe(el: Element) {
          laidOut.set(el, this.tell);
        }
        disconnect() {}
      },
    );
    const p = await drawPanel({ ...BASE, advancedModeEnabled: true });
    const room = p.container.querySelector(".ds-title-row .ds-level-tag") as HTMLElement;
    const [whole, short] = Array.from(room.children) as HTMLElement[];
    expect([whole?.textContent, short?.textContent]).toEqual(["Advanced", "ADV"]);
    Object.defineProperty(whole, "offsetWidth", { value: 83 });
    Object.defineProperty(short, "offsetWidth", { value: 40 });
    const formAt = async (width: number) => {
      Object.defineProperty(room, "clientWidth", { value: width, configurable: true });
      await act(async () => laidOut.get(room)?.());
      return room.getAttribute("data-ds-form");
    };
    expect([await formAt(90), await formAt(60), await formAt(30)]).toEqual([
      "full",
      "short",
      "none",
    ]);
    await p.close();
    vi.unstubAllGlobals();
  });

  it("has a short form of each level in every language, of four characters at most", () => {
    for (const language of LANGUAGES) {
      const texts = catalogOf(language);
      const forms = ["light", "advanced"].map((level) => texts[`interface_level_${level}_short`]);
      expect([language, forms.every((form) => form && Array.from(form).length <= 4)]).toEqual([
        language,
        true,
      ]);
    }
    expect(catalogOf("pt-BR").interface_level_advanced_short).toBe("ADV");
  });

  it("asks for the privacy notice before the online features turn on", async () => {
    const p = await drawPanel();
    await p.openAll();
    await p.click(p.row(t("online_features")));
    expect(p.written).toHaveLength(0);
    for (const key of ["body", "item_wishlist", "item_price", "item_store", "item_languages"])
      expect(p.dialog().textContent).toContain(t(`online_privacy_${key}`));
    await p.click(p.button(t("close"), p.dialog()));
    expect(p.written).toHaveLength(0);
    await p.click(p.row(t("online_features")));
    await p.click(p.button(t("online_privacy_accept"), p.dialog()));
    expect([p.saved().onlinePrivacyAccepted, p.saved().onlineFeaturesEnabled]).toEqual([
      true,
      true,
    ]);
    await p.close();
  });

  it("couples the game info above the shelf with the hidden titles", async () => {
    const p = await drawPanel({ ...BASE, advancedModeEnabled: true });
    await p.openAll();
    await p.click(p.row(t("global_game_info_above")));
    expect(p.written).toHaveLength(0);
    await p.click(p.button(t("confirm_continue"), p.dialog()));
    expect([p.saved().globalGameInfoAbove, p.saved().globalHideShelfTitle]).toEqual([true, true]);
    await p.close();
  });

  it("silences the notification areas and lists all seven when they go off with none", async () => {
    const p = await drawPanel();
    await p.openAll();
    await p.click(p.row(t("notifications_disabled_label")));
    expect(p.saved().notificationsDisabledAreas).toHaveLength(7);
    await p.close();
  });

  it("hides a row by its key with the rows under it, and a section by its id", async () => {
    const p = await drawPanel({
      ...EVERYTHING,
      qamHiddenToggles: ["onlineFeaturesEnabled", "hideHomeTabs"],
      qamHiddenSections: ["navigation"],
    });
    const labels = p.rows().map(p.labelOf);
    for (const key of [
      "online_features",
      "online_wishlist",
      "hide_owned_non_steam",
      "hide_home_tabs",
    ])
      expect(labels).not.toContain(t(key));
    expect(p.text()).not.toContain(t("section_navigation"));
    expect(labels).toContain(t("hide_recents"));
    await p.close();
  });

  it("hides a row under the showcase or the search by its own eye", async () => {
    const p = await drawPanel({
      ...EVERYTHING,
      qamHiddenToggles: ["showcaseRandomize", "contextSearchOnEnter"],
    });
    await p.openAll();
    const labels = p.rows().map(p.labelOf);
    for (const key of ["showcase_randomize_label", "context_search_on_enter"])
      expect(labels).not.toContain(t(key));
    for (const key of ["showcase_stop_on_interaction_label", "context_search_keyboard"])
      expect(labels).toContain(t(key));
    await p.close();
  });

  it("opens a section with options on, counts them only while closed, and keeps it closed", async () => {
    const p = await drawPanel({ ...BASE, hideHomeTabs: true, gameContextMenuEnabled: false });
    const header = () =>
      Array.from(p.container.querySelectorAll<HTMLElement>(".sh-collapsible__header")).find((h) =>
        h.textContent?.startsWith(t("section_behavior")),
      ) as HTMLElement;
    expect(header().getAttribute("aria-expanded")).toBe("true");
    expect(header().textContent).not.toContain("2");
    await p.click(header());
    expect(header().getAttribute("aria-expanded")).toBe("false");
    expect(header().textContent).toContain("2");
    expect((await p.start.features?.store) && p).toBeTruthy();
    await p.close();
  });
});

const UPDATE = {
  hasUpdate: true,
  currentVersion: "3.5.0",
  latestVersion: "3.5.1",
  releaseUrl: null,
  checkedAt: 0,
};

describe("the panel's notices", () => {
  it("offers the update the last check found until that version is dismissed", async () => {
    const p = await drawPanel(BASE, { ports: { hostPage: { open: () => {} } } });
    p.start.features?.updates.remember({
      hasUpdate: true,
      currentVersion: "3.5.0",
      latestVersion: "3.5.1",
      releaseUrl: null,
      checkedAt: 0,
    });
    await p.flush();
    expect(p.text()).toContain("Update available — v3.5.1");
    p.button(t("download_update_short"));
    await p.click(p.button(t("dismiss")));
    expect(p.saved().updateNotifyDismissedVersion).toBe("3.5.1");
    expect(p.text()).not.toContain("Update available");
    await p.close();
  });

  it("hides the download where the place does not open its updates page", async () => {
    const pages = ["plugin", "logs"] as const;
    for (const hostPage of [{ open: () => {} }, { open: () => {}, pages }]) {
      const p = await drawPanel(BASE, { ports: { hostPage } });
      p.start.features?.updates.remember({
        hasUpdate: true,
        currentVersion: "3.5.0",
        latestVersion: "3.5.1",
        releaseUrl: null,
        checkedAt: 0,
      });
      await p.flush();
      expect(p.text()).toContain("Update available — v3.5.1");
      expect(p.text().includes(t("download_update_short"))).toBe(!("pages" in hostPage));
      await p.close();
    }
  });

  it("draws the icon with the plugin's rules in a document of its own", async () => {
    const p = await drawPanel(BASE);
    p.start.features?.mounts.report("home", true);
    await p.flush();
    const elsewhere = document.implementation.createHTMLDocument("list");
    const root = createRoot(elsewhere.body.appendChild(elsewhere.createElement("div")));
    await act(async () => root.render(<>{p.panels[0]?.icon()}</>));
    const held = () => elsewhere.head.querySelectorAll("style").length;
    expect(held()).toBe(1);
    expect(elsewhere.head.querySelector("style")?.textContent).toBe(SCREEN_CSS);
    expect(elsewhere.body.querySelector(".sh-marked-icon__mark")).not.toBeNull();
    await act(async () => root.unmount());
    expect(held()).toBe(0);
    await p.close();
  });

  it("greets a first run without shelves", async () => {
    const p = await drawPanel({ enabled: false, shelves: [] });
    expect(p.text()).toContain(t("first_run_title"));
    expect(p.text()).toContain(t("first_run_desc"));
    await p.close();
  });

  it("turns the recents replacement off from its failure", async () => {
    const p = await drawPanel({
      ...BASE,
      advancedModeEnabled: true,
      hideRecents: true,
      recentsReplaceSource: true,
    });
    await p.openAll();
    p.start.features?.mounts.report("recents", true, "bust");
    await p.flush();
    expect(p.row(t("recents_replace_source")).getAttribute("aria-checked")).toBe("false");
    await p.click(p.button(t("recents_replace_error_disable")));
    expect(p.saved().recentsReplaceSource).toBe(false);
    expect(p.start.features?.mounts.failure("recents")).toBeUndefined();
    await p.close();
  });

  it("shows a copy standing by its line in place of the notices, until it saves", async () => {
    const registry = {};
    const acting = { edition: "other", version: "3.5.0", acts: true, state: "active" } as const;
    const leave = sharedCoexistence(registry).publish({ ...acting, since: 0 });
    const coexistence = sharedCoexistence(registry);
    const p = await drawPanel(BASE, { markMember: true, ports: { coexistence } });
    p.start.features?.updates.remember(UPDATE);
    p.start.features?.mounts.report("home", true);
    await p.flush();
    expect(p.text()).toContain(t("copy_standing_by"));
    expect(p.text()).not.toContain("Update available");
    expect(p.text()).not.toContain(t("mount_crash_title"));
    expect(p.marks.at(-1)).toBeUndefined();
    leave();
    sharedCoexistence(registry).publish({
      edition: "",
      version: "3.4.2",
      acts: true,
      line: "earlier",
    });
    await p.flush();
    expect(p.text()).not.toContain(t("copy_standing_by"));
    expect(p.text()).toContain("Update available — v3.5.1");
    expect(p.marks.at(-1)).toEqual({ state: "danger", label: t("mount_crash_title") });
    await p.close();
  });

  it("marks the icon through the port, in the notice's state, and takes the mark off", async () => {
    const p = await drawPanel(BASE, { markMember: true });
    p.start.features?.mounts.report("home", true);
    await p.flush();
    expect(p.marks.at(-1)).toEqual({ state: "danger", label: t("mount_crash_title") });
    p.start.features?.mounts.report("home", false);
    await p.flush();
    expect(p.marks.at(-1)).toBeUndefined();
    await p.close();
  });
});

describe("the panel's lists and dialogs", () => {
  it("deletes a shelf after asking, with the toast", async () => {
    const p = await drawPanel({ ...BASE, shelves: [shelf("a"), shelf("b")] });
    await p.click(p.button(t("actions")));
    await p.click(p.button(t("delete_shelf")));
    expect(p.written).toHaveLength(0);
    expect(p.text()).toContain("A");
    await p.click(p.button(t("delete_shelf"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["b"]);
    expect(p.toasts.at(-1)).toMatchObject({
      title: "Deck Shelves",
      body: t("toast_shelf_deleted"),
      kind: "delete",
    });
    await p.close();
  });

  it("resets every category from the bottom toolbar and clears the Home's failure", async () => {
    const p = await drawPanel({ ...BASE, hideHomeTabs: true });
    p.start.features?.mounts.report("home", true);
    await p.flush();
    await p.click(p.button(t("reset_all_button")));
    await p.click(p.button(t("reset_all_confirm_ok"), p.dialog()));
    expect(p.saved().shelves).toEqual([]);
    expect(p.saved().hideHomeTabs).toBe(false);
    expect(p.start.features?.mounts.failed()).toBe(false);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_settings_reset"));
    await p.close();
  });

  it("resets only the shelves, or only the smart shelves, from each list's toolbar", async () => {
    const p = await drawPanel({
      ...BASE,
      shelves: [shelf("a")],
      smartShelvesEnabled: true,
      smartShelves: [{ id: "m", title: "M", mode: "quick_play" }],
    });
    await p.click(p.button(t("reset_shelves")));
    await p.click(p.button(t("reset_shelves_confirm_ok"), p.dialog()));
    expect(p.saved().shelves).toEqual([]);
    expect((p.saved().smartShelves as Doc[]).map((s: Doc) => s.id)).toEqual(["m"]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_shelves_reset"));
    await p.click(p.button(t("reset_smart_shelves")));
    await p.click(p.button(t("reset_smart_shelves_confirm_ok"), p.dialog()));
    expect(p.saved().smartShelves).toEqual([]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_smart_shelves_reset"));
    await p.close();
  });

  it("does not toast a silenced area", async () => {
    const p = await drawPanel({
      ...BASE,
      shelves: [shelf("a")],
      notificationsDisabled: true,
      notificationsDisabledAreas: ["shelves"],
    });
    await p.click(p.button(t("actions")));
    await p.click(p.button(t("duplicate_shelf")));
    expect(p.saved().shelves).toHaveLength(2);
    expect(p.toasts).toEqual([]);
    await p.close();
  });

  it("offers the search's look under the search, the client's own first", async () => {
    const p = await drawPanel({ ...BASE, contextSearchEnabled: true });
    await p.openAll();
    const choice = Array.from(
      p.container.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]'),
    ).find((row) => row.textContent?.startsWith(t("context_search_look"))) as HTMLElement;
    expect(choice.textContent).toContain(t("context_search_look_native"));
    await p.click(choice);
    await p.click(p.button(t("context_search_look_clean")));
    expect(p.saved().contextSearchLook).toBe("clean");
    await p.close();
  });

  it("renames a saved filter only to a new name", async () => {
    const p = await drawPanel({ ...BASE, savedFilters: [{ id: "f", name: "Kept", group: {} }] });
    await p.openAll();
    const menus = Array.from(
      p.container.querySelectorAll<HTMLElement>(`[aria-label="${t("actions")}"]`),
    );
    await p.click(menus.at(-1) as HTMLElement);
    await p.click(p.button(t("saved_filter_rename")));
    const input = p.container.querySelector(".ds-dialog-layer input") as HTMLInputElement;
    expect(input.value).toBe("Kept");
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("refuses a profile name that is empty or already taken, and saves a new one", async () => {
    const p = await drawPanel({
      ...BASE,
      profiles: [{ id: "p1", name: "Travel", createdAt: "2026-01-01T00:00:00.000Z", snapshot: {} }],
    });
    await p.openAll();
    const choice = Array.from(
      p.container.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]'),
    ).find((row) => row.textContent?.startsWith(t("profile_active_label"))) as HTMLElement;
    await p.click(choice);
    await p.click(p.button(`+ ${t("profile_add_action")}`));
    const type = async (text: string) => {
      const input = p.dialog().querySelector("input") as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await p.click(p.button(t("profile_save_action"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("profile_save_name_required"));
    await type(" travel ");
    await p.click(p.button(t("profile_save_action"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("profile_save_name_taken"));
    await type("Home");
    await p.click(p.button(t("profile_save_action"), p.dialog()));
    expect(p.text()).not.toContain(t("profile_save_description"));
    expect((p.saved().profiles as Doc[]).map((x: Doc) => x.name)).toEqual(["Travel", "Home"]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_profile_created"));
    await p.close();
  });
});

describe("the detailed log", () => {
  const debugOf = async (verbose: boolean) => {
    const p = await drawPanel({ ...BASE, verboseLoggingEnabled: verbose });
    await p.env.advance(30_000);
    const lines = p.log.entries.filter((e) => e.level === "debug").map((e) => e.message);
    const book = p
      .screen()
      .facade.log.current()
      .filter((e) => e.level === "debug");
    await p.close();
    return { lines, book: book.length };
  };

  it("writes the flow's lines only while it is on, in the book and on to the edition", async () => {
    const on = await debugOf(true);
    expect(on.lines).toEqual(
      expect.arrayContaining(["settings: read", "history: records written"]),
    );
    expect(on.book).toBe(on.lines.length);
    expect(await debugOf(false)).toEqual({ lines: [], book: 0 });
  });
});
