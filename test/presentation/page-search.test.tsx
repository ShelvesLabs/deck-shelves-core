// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { settingsTargets } from "../../src/presentation/pages/targets";
import { themeCss } from "../../src/presentation/theme";
import { focusProps } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

async function settings(fields: Doc, path = "/deck-shelves/settings") {
  const p = await drawPanel(fields, { pages: true, hostPage: true });
  await p.drawPage(path);
  return p;
}

const docs = () => settings(BASE, "/deck-shelves/about");

type Page = Awaited<ReturnType<typeof settings>>;

async function search(p: Page, query: string) {
  const input = p.page.querySelector<HTMLInputElement>('input[type="search"]');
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
}

async function openAll(p: Page) {
  for (const header of Array.from(p.page.querySelectorAll<HTMLElement>('[aria-expanded="false"]')))
    await p.click(header);
}

// Each mark on every tab, with every group open, and the marks it sits in.
async function everyMark(p: Page) {
  const drawn = new Map<string, string[]>();
  for (const tab of Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]'))) {
    await p.click(tab);
    await openAll(p);
    for (const mark of Array.from(p.page.querySelectorAll("[data-ds-target]")))
      drawn.set(mark.getAttribute("data-ds-target") ?? "", marksAbove(mark));
  }
  return drawn;
}

const results = (p: Page) =>
  Array.from(p.page.querySelectorAll<HTMLElement>(".ds-search-results .sh-row"));
const selectedTab = (p: Page) =>
  p.page.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
// The marks a mark sits in, the tab's included.
const marksAbove = (mark: Element) => {
  const above: string[] = [];
  for (let at = mark.parentElement?.closest("[data-ds-target]"); at; ) {
    above.push(at.getAttribute("data-ds-target") ?? "");
    at = at.parentElement?.closest("[data-ds-target]");
  }
  return above;
};

// A heading's mark holds its stop; a list item's stop holds its mark.
const focusedIn = (id: string) => {
  const mark = `[data-ds-target="${id}"]`;
  const focused = document.activeElement;
  return !!(focused?.closest(mark) ?? focused?.querySelector(mark));
};

// The selectors of the theme's rule that gives a child of the page row its half.
const halfSelectors = () => {
  const rule = /([^{}]*\.ds-page-row[^{}]*)\{\s*flex: 1 1 0;/.exec(themeCss)?.[1] ?? "";
  return rule.replaceAll(/:where\(\[data-sh-plugin="[^"]+"\]\) /g, "").trim();
};

describe("the settings page's search", () => {
  it("shows the tab a pick names and puts the focus inside it", async () => {
    const p = await settings(BASE);
    await search(p, "backup");
    const [first] = results(p);
    expect(first?.querySelector(".sh-row__label")?.textContent).toBe(
      t("settings_card_backup_title"),
    );
    await p.click(first as HTMLElement);
    expect(selectedTab(p)).toBe(t("settings_card_backup_title"));
    expect(focusedIn("tab:backup")).toBe(true);
    await p.close();
  });

  it("takes a group on another tab to its header", async () => {
    const p = await settings({ ...BASE, advancedModeEnabled: true });
    await search(p, "cache management");
    await p.click(results(p)[0] as HTMLElement);
    expect(selectedTab(p)).toBe(t("settings_card_advanced_title"));
    const header = p.page.querySelector('[data-ds-target="group:adv-cache"] [aria-expanded]');
    expect(header?.contains(document.activeElement)).toBe(true);
    await p.close();
  });

  it("opens the closed group a switch sits in, or ends on the switch it waits for", async () => {
    // Developer mode is on, so the field's own name finds its switch.
    const p = await settings({ ...BASE, advancedModeEnabled: true, devModeEnabled: true });
    await search(p, "verboseLoggingEnabled");
    await p.click(results(p)[0] as HTMLElement);
    expect(selectedTab(p)).toBe(t("settings_card_developer_title"));
    expect(focusedIn("pref:verboseLoggingEnabled")).toBe(true);
    await search(p, t("dev_overlay_show_fps"));
    await p.click(results(p)[0] as HTMLElement);
    expect(focusedIn("pref:debugOverlayEnabled")).toBe(true);
    await p.close();
  });

  it("marks a tab the level hides with the level that shows it, and a pick switches to it", async () => {
    const p = await settings({ ...BASE, lightModeEnabled: true });
    await search(p, "shortcuts");
    const [first] = results(p);
    expect(first?.textContent).toContain("Available in Normal");
    expect(first?.getAttribute("aria-disabled")).not.toBe("true");
    await p.click(first as HTMLElement);
    expect([p.saved().lightModeEnabled, p.saved().advancedModeEnabled]).toEqual([false, false]);
    expect(selectedTab(p)).toBe(t("settings_card_bindings_title"));
    await p.close();
  });

  it("reaches the recap at Light with the level kept, and the rest of its tab at Normal", async () => {
    const p = await settings({ ...BASE, lightModeEnabled: true });
    await search(p, t("rewind_reduced_motion"));
    expect(results(p)[0]?.textContent).not.toContain("Available in");
    await p.click(results(p)[0] as HTMLElement);
    expect(selectedTab(p)).toBe(t("settings_card_statistics_title"));
    expect(focusedIn("pref:rewindReducedMotion")).toBe(true);
    expect(p.written).toHaveLength(0);
    await search(p, t("settings_statistics_trends"));
    expect(results(p)[0]?.textContent).toContain("Available in Normal");
    await p.click(results(p)[0] as HTMLElement);
    expect(p.saved().lightModeEnabled).toBe(false);
    expect(focusedIn("group:stat-trends")).toBe(true);
    await p.close();
  });

  it("names the mode a tab also waits for, and leaves it alone", async () => {
    const p = await settings(BASE);
    await search(p, t("settings_advanced_verbose_title"));
    const [first] = results(p);
    expect(first?.textContent).toContain("Needs Developer mode on");
    expect(first?.getAttribute("aria-disabled")).toBe("true");
    await p.click(first as HTMLElement);
    expect(p.written).toHaveLength(0);
    expect(selectedTab(p)).toBe(t("settings_card_shelves_title"));
    await p.close();
  });

  it("clears the field on B while it has text, and leaves the page on B once it is empty", async () => {
    const p = await drawPanel(BASE, { pages: true, hostPage: true, focus: true });
    await p.drawPage("/deck-shelves/settings");
    await search(p, "quick");
    const field = p.page.querySelector(".ds-search") as Element;
    await act(async () => focusProps(field).onCancelButton?.());
    expect(p.page.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("");
    expect(p.opened).not.toContain("back");
    expect(focusProps(field).onCancelButton).toBeUndefined();
    await p.close();
  });

  it("keeps the field in the header beside the title, over a body that scrolls by itself", async () => {
    const p = await settings(BASE);
    const field = p.page.querySelector(".sh-page__header > .sh-page__extra > .ds-search");
    expect(field).not.toBeNull();
    expect(p.page.querySelector(".sh-page__strip .ds-search")).toBeNull();
    expect(p.page.querySelector(".sh-page__tabs .ds-search")).toBeNull();
    const rule = (selector: string) => {
      const at = themeCss.indexOf(`${selector} {`);
      return themeCss.slice(at, themeCss.indexOf("}", at));
    };
    expect(rule('[data-sh-surface="page"])')).toContain("height: 100%");
    expect(rule(".ds-page")).toContain("overflow: hidden");
    expect(rule(".ds-page .sh-page__body")).toContain("overflow-y: auto");
    expect(getComputedStyle(field as HTMLElement).position).not.toBe("fixed");
    await p.close();
  });

  it("opens with the focus on the tab it shows", async () => {
    const p = await settings(BASE);
    const focused = document.activeElement;
    expect(focused?.getAttribute("aria-selected")).toBe("true");
    expect(focused?.textContent?.trim()).toBe(selectedTab(p));
    await p.close();
  });

  // The mark around a switch draws no box, so the half it takes is its row's.
  it("splits the add button's line in halves through the unified list switch's mark", async () => {
    const p = await settings(BASE);
    const line = p.page.querySelector(".ds-page-row");
    const halves = [
      ...(line?.querySelectorAll(":scope > .sh-btn-set, :scope > .ds-target > .sh-row") ?? []),
    ];
    expect(halves).toHaveLength(2);
    for (const half of halves) expect(half.matches(halfSelectors())).toBe(true);
    await p.close();
  });

  it("finds every tab, group and switch the page draws, each where its path says", async () => {
    const p = await settings({
      ...BASE,
      advancedModeEnabled: true,
      devModeEnabled: true,
      debugOverlayEnabled: true,
    });
    const drawn = await everyMark(p);
    const targets = settingsTargets();
    // The library's trends draw only once the library has games to count.
    expect(targets.filter((target) => !drawn.has(target.id)).map((target) => target.id)).toEqual([
      "group:stat-library",
    ]);
    // A switch under another sits beside it; a tab or a group holds what is in it.
    const misplaced = targets.filter((target) => {
      const above = drawn.get(target.id) ?? target.path;
      return target.path.some((id) => !id.startsWith("pref:") && !above.includes(id));
    });
    expect(misplaced.map((target) => target.id)).toEqual([]);
    await p.close();
  });
});

describe("the documentation's search", () => {
  it("shows a heading's tab and focuses the heading", async () => {
    const p = await docs();
    await search(p, "sources");
    const [first] = results(p);
    expect(first?.textContent).toContain(t("docs_shelves_title"));
    await p.click(first as HTMLElement);
    expect(selectedTab(p)).toBe(t("docs_shelves_title"));
    expect(document.activeElement?.textContent).toBe(t("docs_shelves_sources_title"));
    await p.close();
  });

  it("opens the closed group a recipe sits in and focuses the recipe", async () => {
    const p = await docs();
    const tabs = Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]'));
    await p.click(
      tabs.find((tab) => tab.textContent?.trim() === t("docs_smart_shelves_title")) as HTMLElement,
    );
    const header = () =>
      p.page.querySelector<HTMLElement>('[data-ds-target="doc:smart/5"] [aria-expanded]');
    await p.click(header() as HTMLElement);
    expect(header()?.getAttribute("aria-expanded")).toBe("false");
    await search(p, "quick play");
    await p.click(results(p)[0] as HTMLElement);
    expect(header()?.getAttribute("aria-expanded")).toBe("true");
    expect(focusedIn("doc:smart/5/2")).toBe(true);
    await p.close();
  });

  it("finds the About tab's titles", async () => {
    const p = await docs();
    await search(p, "learn more");
    await p.click(results(p)[0] as HTMLElement);
    expect(selectedTab(p)).toBe(t("about"));
    expect(document.activeElement?.textContent).toBe(t("about_learn_more_title"));
    await p.close();
  });
});
