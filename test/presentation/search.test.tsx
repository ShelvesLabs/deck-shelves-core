// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { panelTargets } from "../../src/presentation/panel/targets";
import { themeCss } from "../../src/presentation/theme";
import { BASE as FIRST_RUN, drawPanel as drawFirst } from "../support/screens";
import { levelFields } from "../../src/settings/level";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;
const portuguese = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "i18n", "pt-BR.json"), "utf8"),
) as Record<string, string>;

// The first-run tour is done and the account question answered later, so no dialog over the
// panel holds the focus.
const BASE: Doc = { ...FIRST_RUN, showcaseSeen: true };

async function drawPanel(...args: Parameters<typeof drawFirst>) {
  const p = await drawFirst(...args);
  const later = Array.from(
    p.container.querySelectorAll<HTMLElement>(".ds-dialog-layer button"),
  ).find((button) => button.textContent === t("account_choice_later"));
  if (later) await p.click(later);
  return p;
}

type Panel = Awaited<ReturnType<typeof drawPanel>>;

async function search(p: Panel, query: string) {
  const input = p.container.querySelector<HTMLInputElement>('input[type="search"]');
  if (!input) throw new Error("no search field");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    await p.env.advance(150);
  });
  await p.flush();
  return input;
}

const results = (p: Panel) =>
  Array.from(p.container.querySelectorAll<HTMLElement>(".ds-search-results .sh-row"));
const textOf = (row: Element, part: string) => row.querySelector(part)?.textContent ?? "";
const labelsOf = (p: Panel) => results(p).map((r) => textOf(r, ".sh-row__label"));
// The target the focus is on: a row's mark holds its stop, a list entry's stop holds its mark.
const focusedTarget = () => {
  const focused = document.activeElement;
  const mark = focused?.querySelector("[data-ds-target]") ?? focused?.closest("[data-ds-target]");
  return mark?.getAttribute("data-ds-target");
};

describe("the panel's search", () => {
  it("finds the profile switch by its words in Portuguese and in English", async () => {
    const p = await drawPanel(BASE, {
      locale: "pt-BR",
      screens: { catalogs: async () => portuguese },
    });
    for (const query of ["troca automática", "automatic profile", "auto switch"]) {
      await search(p, query);
      expect(labelsOf(p)[0]).toBe(portuguese.settings_profile_triggers_label);
    }
    await p.close();
  });

  it("finds no row the place leaves out for lack of what it acts through", async () => {
    const p = await drawPanel(BASE, { ports: { home: undefined, appMenu: undefined } });
    await search(p, "recent");
    expect(labelsOf(p)).not.toContain(t("hide_recents"));
    await search(p, "game menu");
    expect(labelsOf(p)).not.toContain(t("game_context_menu_enabled"));
    await p.close();
    const whole = await drawPanel(BASE);
    await search(whole, "recent");
    expect(labelsOf(whole)).toContain(t("hide_recents"));
    await whole.close();
  });

  it("draws the field first once the document is read, Enabled off too", async () => {
    const p = await drawPanel({ ...BASE, enabled: false });
    const field = p.container.querySelector(".sh-search");
    const enabled = p.row(t("enabled"));
    expect(field?.compareDocumentPosition(enabled)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await p.close();
    const waiting = await drawPanel(BASE, { noDocument: true });
    expect(waiting.container.querySelector(".sh-search")).toBeNull();
    await waiting.close();
  });

  it("keeps the field small and inside the rows' margins", () => {
    const at = themeCss.indexOf(".ds-search > .sh-search {");
    const rule = themeCss.slice(at, themeCss.indexOf("}", at));
    expect(rule).toContain("margin-inline: var(--sh-pad-x)");
    expect(rule).toContain("--sh-btn-h: 32px");
  });

  it("keeps the field in the panel's flow, out of reach of the Home search's rules", async () => {
    const p = await drawPanel(BASE);
    const field = p.container.querySelector(".ds-search") as HTMLElement;
    expect(getComputedStyle(field).position).not.toBe("fixed");
    expect(getComputedStyle(field).transform).not.toContain("translate");
    await p.close();
  });

  it("shows each result with its path, and a line when nothing is found", async () => {
    const p = await drawPanel(BASE);
    await search(p, "beta channel");
    const [beta] = results(p);
    expect(textOf(beta as Element, ".sh-row__label")).toBe(t("beta_channel_label"));
    expect(beta?.textContent).toContain(
      `${t("section_additional_features")} › ${t("check_for_updates")}`,
    );
    await search(p, "zzzz qqqq");
    expect(p.text()).toContain(t("search_no_results"));
    await search(p, "");
    expect(p.container.querySelector(".ds-search-results")).toBeNull();
    await p.close();
  });

  it("opens the closed section on a pick, clears the field and focuses the row", async () => {
    const p = await drawPanel(BASE);
    expect(p.rows().map(p.labelOf)).not.toContain(t("side_nav_toggle"));
    const input = await search(p, t("side_nav_toggle"));
    await p.click(results(p)[0] as HTMLElement);
    expect(input.value).toBe("");
    expect(p.container.querySelector(".ds-search-results")).toBeNull();
    expect(p.rows().map(p.labelOf)).toContain(t("side_nav_toggle"));
    expect(focusedTarget()).toBe("row:sideNavEnabled");
    await p.close();
  });

  it("leads a row that is not drawn to the row that controls it, changing nothing", async () => {
    const p = await drawPanel({ ...BASE, contextSearchEnabled: false });
    await search(p, t("context_search_keyboard"));
    const [keyboard] = results(p);
    expect(keyboard?.textContent).toContain(
      t("search_needs").replace("{{row}}", t("context_search_toggle")),
    );
    await p.click(keyboard as HTMLElement);
    expect(focusedTarget()).toBe("row:contextSearchEnabled");
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("marks a row the level leaves out with the level that draws it, and a pick switches to it", async () => {
    const p = await drawPanel({ ...BASE, lightModeEnabled: true });
    await search(p, t("side_nav_toggle"));
    const [nav] = results(p);
    const normal = t("search_available_in").replace("{{level}}", t("interface_level_normal"));
    expect(nav?.textContent).toContain(normal);
    expect(nav?.getAttribute("aria-disabled")).not.toBe("true");
    await p.click(nav as HTMLElement);
    expect([p.saved().lightModeEnabled, p.saved().advancedModeEnabled]).toEqual([false, false]);
    expect(focusedTarget()).toBe("row:sideNavEnabled");
    await p.close();
  });

  it("switches to Advanced for a row only Advanced draws", async () => {
    const p = await drawPanel({
      ...BASE,
      onlineFeaturesEnabled: true,
      onlinePrivacyAccepted: true,
    });
    await search(p, t("online_metadata"));
    const [metadata] = results(p);
    expect(metadata?.textContent).toContain(
      t("search_available_in").replace("{{level}}", t("interface_level_advanced")),
    );
    await p.click(metadata as HTMLElement);
    expect(p.saved().advancedModeEnabled).toBe(true);
    expect(focusedTarget()).toBe("row:onlineMetadataEnabled");
    await p.close();
  });

  it("finds the online details at Light while they are on, with the level kept", async () => {
    const online = { onlineFeaturesEnabled: true, onlinePrivacyAccepted: true };
    const on = { ...online, lightModeEnabled: true, onlineMetadataEnabled: true };
    const p = await drawPanel({ ...BASE, schemaVersion: 3, ...on });
    await search(p, t("online_metadata"));
    const [metadata] = results(p);
    expect(metadata?.textContent).not.toContain(t("search_available_in").split("{{")[0]);
    await p.click(metadata as HTMLElement);
    expect(focusedTarget()).toBe("row:onlineMetadataEnabled");
    await p.click(p.row(t("online_metadata")));
    expect(p.saved()).toMatchObject({ lightModeEnabled: true, onlineMetadataEnabled: false });
    await search(p, t("online_metadata"));
    expect(results(p)[0]?.textContent).not.toContain(t("search_available_in").split("{{")[0]);
    await p.close();
  });

  it("names the level of each row of a section, not the section's", async () => {
    const showcase = { ...BASE, schemaVersion: 3, showcaseModeEnabled: true };
    for (const [fields, key, row, level] of [
      [{ lightModeEnabled: true }, "showcase_mode_enabled", "showcaseModeEnabled", "normal"],
      [{}, "showcase_pan_cards_label", "showcasePanCards", "advanced"],
    ] as const) {
      const p = await drawPanel({ ...showcase, ...fields });
      await search(p, t(key));
      const [found] = results(p);
      expect(found?.textContent).toContain(
        t("search_available_in").replace("{{level}}", t(`interface_level_${level}`)),
      );
      await p.click(found as HTMLElement);
      expect(p.saved()).toMatchObject(levelFields(level));
      expect(focusedTarget()).toBe(`row:${row}`);
      await p.close();
    }
  });

  it("takes a row the level and a switch both hold back to that switch once the level is on", async () => {
    const p = await drawPanel({ ...BASE, lightModeEnabled: true, contextSearchEnabled: false });
    await search(p, t("context_search_keyboard"));
    const [keyboard] = results(p);
    expect(keyboard?.textContent).toContain(
      t("search_available_in").replace("{{level}}", t("interface_level_normal")),
    );
    await p.click(keyboard as HTMLElement);
    expect(p.saved().contextSearchEnabled).not.toBe(true);
    expect(focusedTarget()).toBe("row:contextSearchEnabled");
    await p.close();
  });

  it("leads to the switch before the level for the rows that say so", async () => {
    for (const [fields, key, lands, needed] of [
      [{}, "online_metadata", "onlineFeaturesEnabled", "online_features"],
      [
        { lightModeEnabled: true },
        "smart_surprise_me",
        "smartShelvesEnabled",
        "smart_shelves_enabled",
      ],
    ] as const) {
      const off = { onlineFeaturesEnabled: false, smartShelvesEnabled: false };
      const p = await drawPanel({ ...BASE, ...off, ...fields });
      await search(p, t(key));
      const [found] = results(p);
      expect(found?.textContent).toContain(t("search_needs").replace("{{row}}", t(needed)));
      await p.click(found as HTMLElement);
      expect(p.written).toHaveLength(0);
      expect(focusedTarget()).toBe(`row:${lands}`);
      await p.close();
    }
  });

  it("finds the level's row by the old modes' names, and lands on the chosen level", async () => {
    const p = await drawPanel(BASE);
    await search(p, "light mode");
    expect(labelsOf(p)[0]).toBe(t("interface_level"));
    await p.click(results(p)[0] as HTMLElement);
    expect(focusedTarget()).toBe("row:interfaceLevel");
    expect(document.activeElement?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement?.textContent).toBe(t("interface_level_normal"));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("marks a row the panel hides and takes the focus to it in the column, the hide list unchanged", async () => {
    const doc: Doc = { ...BASE, qamHiddenToggles: ["hideHomeTabs"] };
    const p = await drawPanel(doc, { sidecar: true });
    await search(p, t("hide_home_tabs"));
    const [hidden] = results(p);
    expect(hidden?.textContent).toContain(t("search_in_column"));
    await p.click(hidden as HTMLElement);
    expect(p.columnCalls).toEqual(["open general"]);
    await p.drawColumn();
    expect(focusedTarget()).not.toBe("row:hideHomeTabs");
    // The place moves the focus to the column's first row once it opened it.
    const first = document.querySelector<HTMLElement>(".ds-column [tabindex]");
    await act(async () => first?.focus());
    expect(focusedTarget()).toBe("row:hideHomeTabs");
    expect(p.container.contains(document.activeElement)).toBe(false);
    expect(p.written).toHaveLength(0);
    await p.close();
    const fixed = await drawPanel(doc);
    await search(fixed, t("hide_home_tabs"));
    expect(results(fixed)[0]?.getAttribute("aria-disabled")).toBe("true");
    await fixed.close();
  });

  it("finds every section and row the panel draws, and the panel draws each one", async () => {
    const p = await drawPanel({
      ...BASE,
      hideRecents: true,
      advancedModeEnabled: true,
      contextSearchEnabled: true,
      onlineFeaturesEnabled: true,
      onlinePrivacyAccepted: true,
      onlineHideOwnedGames: true,
      onlineHideOwnedNonSteam: true,
      smartShelvesEnabled: true,
      showcaseModeEnabled: true,
      globalEnableLogo: true,
      globalEnableDescription: true,
      globalFriendsPlayingOverlay: true,
    });
    await p.openAll();
    const drawn = new Set(
      Array.from(p.container.querySelectorAll("[data-ds-target]")).map((e) =>
        e.getAttribute("data-ds-target"),
      ),
    );
    const declared = panelTargets().map((target) => target.id);
    expect(declared.filter((id) => !drawn.has(id))).toEqual([]);
    await p.close();
  });

  it("finds shelves and profiles by their names, two of one name apart", async () => {
    const shelf = (id: string, title: string) => ({ ...(BASE.shelves as Doc[])[0], id, title });
    const p = await drawPanel({
      ...BASE,
      shelves: [shelf("a", "Couch co-op"), shelf("b", "Couch co-op")],
      profiles: [
        { id: "p1", name: "Couch evening", createdAt: "2026-01-01T00:00:00.000Z", snapshot: {} },
      ],
    });
    await search(p, "couch");
    expect(labelsOf(p)).toEqual(["Couch co-op", "Couch co-op", "Couch evening"]);
    await p.click(results(p)[1] as HTMLElement);
    expect(focusedTarget()).toBe("shelf:b");
    await p.close();
  });

  it("finds a shelf by its new name once it is renamed", async () => {
    const p = await drawPanel(BASE);
    await search(p, "installed");
    expect(labelsOf(p)).toContain("Installed");
    await act(async () => {
      await p.start.features?.preferences.set("shelves", [
        { ...(BASE.shelves as Doc[])[0], title: "Ready to play" },
      ]);
    });
    await p.flush();
    await search(p, "ready to");
    expect(labelsOf(p)).toEqual(["Ready to play"]);
    await p.close();
  });

  it("ends on the nearest drawn section when the picked row is gone", async () => {
    const p = await drawPanel(BASE);
    await search(p, "installed");
    await act(async () => {
      await p.start.features?.preferences.set("shelves", []);
    });
    await p.flush();
    await p.click(results(p)[0] as HTMLElement);
    expect(focusedTarget()).toBe("section:shelves");
    await p.close();
  });

  it("matches a field's own name only while developer mode is on", async () => {
    const p = await drawPanel({ ...BASE, advancedModeEnabled: true });
    await search(p, "globalHideSeeMore");
    expect(labelsOf(p)).toEqual([]);
    await act(async () => {
      await p.start.features?.preferences.set("devModeEnabled", true);
    });
    await p.flush();
    await search(p, "");
    await search(p, "globalHideSeeMore");
    expect(labelsOf(p)).toEqual([t("hide_see_more_card")]);
    await p.close();
  });
});
