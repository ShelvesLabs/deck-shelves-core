// @vitest-environment jsdom
// The rule lists of the editors and of a profile's trigger, and the decoration cards, drawn from
// the panel over the kit's fakes, against the 3.4.2 editors.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const installed = {
  type: "filter",
  filter: { condition: { match: "all", conditions: [{ filter: "installed" }] } },
};
const shelf = (fields: Doc = {}) => ({
  id: "a",
  title: "A",
  enabled: true,
  limit: 20,
  source: installed,
  ...fields,
});

let drawn: (() => Promise<void>) | undefined;
afterEach(async () => {
  await drawn?.();
  drawn = undefined;
});

async function draw(doc: Doc, options: PanelOptions = {}) {
  const library = fakeLibrary(
    games(6, (i) => ({ installed: i < 4 })),
    { collections: [], tabs: [] },
  );
  const p = await drawPanel(
    { ...BASE, advancedModeEnabled: true, ...doc },
    { ...options, ports: { library, ...options.ports } },
  );
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await p.close();
  };
  drawn = close;
  const resolve = async () => {
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
  };
  const tab = async (label: string) => {
    const found = Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (el) => el.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no tab ${label}`);
    await p.click(found);
  };
  const section = (title: string, within: ParentNode = p.dialog()) => {
    const found = Array.from(within.querySelectorAll<HTMLElement>(".sh-collapsible__header")).find(
      (h) => h.querySelector(".sh-collapsible__title > span")?.textContent === title,
    );
    if (!found) throw new Error(`no section ${title}`);
    return found;
  };
  const rules = (within: ParentNode = p.dialog()) =>
    Array.from(
      within.querySelectorAll<HTMLElement>(".ds-rule .sh-row__label"),
      (e) => e.textContent,
    );
  const lists = () => Array.from(p.dialog().querySelectorAll<HTMLElement>(".ds-rules"));
  const choose = async (title: string, option: string, within: ParentNode = p.dialog()) => {
    const box = within.querySelector<HTMLElement>(
      `[aria-labelledby] .sh-dropdown-box, .sh-dropdown-box`,
    );
    const target =
      Array.from(within.querySelectorAll<HTMLElement>(".sh-dropdown-box")).find((b) =>
        b.textContent?.includes(title),
      ) ?? box;
    if (!target) throw new Error(`no box ${title}`);
    await p.click(target);
    await p.click(p.button(option, p.dialog()));
  };
  return { ...p, close, resolve, tab, section, rules, lists, choose };
}

/** The menu button of the panel's list row that names `name`. */
function menuOf(p: Awaited<ReturnType<typeof draw>>, name: string): HTMLElement {
  const found = Array.from(
    p.container.querySelectorAll<HTMLElement>(`[aria-label="${t("actions")}"]`),
  ).find((b) => {
    let at: HTMLElement | null = b.parentElement;
    while (at && at !== p.container) {
      if (at.textContent?.includes(name))
        return at.querySelectorAll(`[aria-label="${t("actions")}"]`).length === 1;
      at = at.parentElement;
    }
    return false;
  });
  if (!found) throw new Error(`no menu for ${name}`);
  return found;
}

async function openEdit(p: Awaited<ReturnType<typeof draw>>, entry = t("edit_shelf")) {
  await p.click(p.button(t("actions")));
  await p.click(p.button(entry));
  await p.resolve();
}

describe("the rule lists", () => {
  it("hold the pin rules, then the collapse rules after the empty switch, on the Auto tab", async () => {
    const p = await draw({ shelves: [shelf()] });
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    const order = Array.from(
      p.dialog().querySelectorAll<HTMLElement>(".sh-row__label, .ds-rules"),
      (e) => (e.classList.contains("ds-rules") ? "rules" : e.textContent),
    ).filter(
      (x) =>
        x === "rules" ||
        x === t("visibility_autopin_label") ||
        x === t("visibility_autocollapse_label") ||
        x === t("visibility_autocollapse_empty"),
    );
    expect(order).toEqual([
      t("visibility_autopin_label"),
      "rules",
      t("visibility_autocollapse_label"),
      t("visibility_autocollapse_empty"),
      "rules",
    ]);
    await p.close();
  });

  it("adds a kind once with its defaults, flips an inverse and joins by all", async () => {
    const p = await draw({ shelves: [shelf()] });
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    const [pin] = p.lists() as [HTMLElement];
    await p.click(p.section(t("visibility_cat_power"), pin));
    await p.click(p.button(t("visibility_rule_battery"), pin));
    expect(p.rules(pin)).toEqual([t("visibility_rule_battery")]);
    expect(
      p.button(t("visibility_rule_battery"), pin).getAttribute("aria-disabled") ??
        p.button(t("visibility_rule_battery"), pin).hasAttribute("disabled"),
    ).toBeTruthy();
    await p.click(p.button(t("visibility_rule_charging_not"), pin));
    await p.click(p.button(t("visibility_rule_charging"), pin));
    expect(p.rules(pin)).toEqual([t("visibility_rule_battery"), t("visibility_rule_charging")]);
    await p.click(p.row(t("visibility_mode_all_label")));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().shelves as Doc[])[0].autoPin).toEqual({
      mode: "all",
      rules: [{ kind: "battery", below: 20 }, { kind: "charging" }],
    });
    await p.close();
  });

  it("stores no list once its last rule goes, and replaces it with a preset", async () => {
    const p = await draw({
      shelves: [shelf({ autoCollapse: { mode: "any", rules: [{ kind: "battery" }] } })],
    });
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    const collapse = p.lists()[1] as HTMLElement;
    expect(collapse.textContent).toContain("20%");
    await p.click(p.button(t("remove"), collapse));
    expect(p.rules(collapse)).toEqual([]);
    const pin = p.lists()[0] as HTMLElement;
    await p.click(p.section(t("visibility_cat_time"), pin));
    await p.click(p.button(t("visibility_preset_weekends"), pin));
    await p.click(p.button(t("save"), p.dialog()));
    const saved = (p.saved().shelves as Doc[])[0];
    expect(saved.autoCollapse).toBeUndefined();
    expect(saved.autoPin).toEqual({ mode: "any", rules: [{ kind: "dayOfWeek", days: [0, 6] }] });
    await p.close();
  });

  it("draws each kind's options with its defaults", async () => {
    const kinds = [
      { kind: "timeWindow", start: 9, end: 17 },
      { kind: "dayOfWeek", days: [1] },
      { kind: "season", season: "summer" },
      { kind: "holiday" },
      { kind: "resolution", minWidth: 1920 },
      { kind: "lowFrameBudget", belowFps: 45 },
      { kind: "device", value: "deck" },
      { kind: "bluetoothConnected" },
      { kind: "acme.dock" },
      { kind: "libraryAvailable", category: "internal" },
      { kind: "docked" },
      { kind: "lowStorage", below: 10 },
    ];
    const p = await draw(
      { shelves: [shelf({ autoPin: { mode: "any", rules: kinds } })] },
      { readings: { bluetoothPaired: [{ address: "AA", name: "Pad" }] } },
    );
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    const pin = p.lists()[0] as HTMLElement;
    const text = pin.textContent ?? "";
    for (const shown of [
      "09:00",
      "17:00",
      `✓ ${t("smart_visible_day_1")}`,
      t("visibility_season_summer"),
      t("visibility_hemisphere_north"),
      "1920 · Full HD",
      "45 fps",
      t("device_kind_deck"),
      t("visibility_bt_device"),
      "acme.dock",
      t("filter_storage_internal"),
      t("visibility_rule_docked"),
      t("visibility_storage_below"),
      "10%",
    ])
      expect(text).toContain(shown);
    expect(text).not.toContain("filter_storage_internal");
    await p.click(p.button(`+ ${t("visibility_holiday_add_range")}`, pin));
    expect(pin.querySelector(".ds-rule-ranges")?.textContent).toMatch(/12.*20.*12.*31/);
    await p.click(p.button(t("save"), p.dialog()));
    expect((((p.saved().shelves as Doc[])[0].autoPin as Doc).rules as Doc[])[3].ranges).toEqual([
      { start: "12-20", end: "12-31" },
    ]);
    await p.close();
  });

  it("says when no Bluetooth device is paired", async () => {
    const p = await draw({
      shelves: [shelf({ autoPin: { mode: "any", rules: [{ kind: "bluetoothConnected" }] } })],
    });
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    expect(p.lists()[0]?.textContent).toContain(t("visibility_bt_none"));
    await p.close();
  });

  it("remembers a category open under its list's prefix", async () => {
    const p = await draw({ shelves: [shelf()] });
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    await p.click(p.section(t("visibility_cat_power"), p.lists()[0] as HTMLElement));
    await p.click(p.button(t("cancel"), p.dialog()));
    await openEdit(p);
    await p.tab(t("edit_tab_auto"));
    const [pin, collapse] = p.lists() as [HTMLElement, HTMLElement];
    expect(p.section(t("visibility_cat_power"), pin).getAttribute("aria-expanded")).toBe("true");
    expect(p.section(t("visibility_cat_power"), collapse).getAttribute("aria-expanded")).toBe(
      "false",
    );
    await p.close();
  });

  it("ends a smart shelf's Smart tab with its visibility rules", async () => {
    const smart = { id: "sm", title: "Picks", enabled: true, mode: "quick_play" };
    const p = await draw({ shelves: [], smartShelvesEnabled: true, smartShelves: [smart] });
    await p.openAll();
    await p.click(menuOf(p, "Picks"));
    await p.click(p.button(t("edit_shelf")));
    await p.resolve();
    await p.tab(t("edit_tab_smart_short"));
    const labels = Array.from(
      p.dialog().querySelectorAll<HTMLElement>(".sh-row__label"),
      (e) => e.textContent,
    );
    expect(labels).toContain(t("visibility_rules_label"));
    expect(p.lists()).toHaveLength(1);
    const vis = p.lists()[0] as HTMLElement;
    await p.click(p.section(t("visibility_cat_display"), vis));
    await p.click(p.button(t("visibility_rule_externalDisplay"), vis));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().smartShelves as Doc[])[0].visibility).toEqual({
      mode: "any",
      rules: [{ kind: "externalDisplay" }],
    });
    await p.close();
  });
});

describe("a profile's trigger", () => {
  const profile = {
    id: "p1",
    name: "Travel",
    snapshot: {},
    trigger: { mode: "any", rules: [{ kind: "charging" }] },
  };

  it("opens from the profile's menu while triggers are on, and saves the rules", async () => {
    const p = await draw({ shelves: [shelf()], profiles: [profile], profileTriggersEnabled: true });
    await p.openAll();
    await p.click(menuOf(p, "Travel"));
    await p.click(p.button(t("settings_profiles_set_trigger")));
    expect(p.dialog().textContent).toContain(t("profile_trigger_modal_title"));
    expect(p.dialog().textContent).toContain(t("profile_trigger_modal_desc"));
    const list = p.lists()[0] as HTMLElement;
    expect(p.rules(list)).toEqual([t("visibility_rule_charging")]);
    // A category holding a rule opens at first.
    expect(p.section(t("visibility_cat_power"), list).getAttribute("aria-expanded")).toBe("true");
    await p.click(p.button(t("visibility_rule_battery"), list));
    await p.click(p.button(t("save"), p.dialog()));
    expect((p.saved().profiles as Doc[])[0].trigger).toEqual({
      mode: "any",
      rules: [{ kind: "charging" }, { kind: "battery", below: 20 }],
    });
    await p.close();
  });

  it("is not on the menu while triggers are off, and Cancel sets nothing", async () => {
    const off = await draw({ shelves: [shelf()], profiles: [profile] });
    await off.openAll();
    await off.click(menuOf(off, "Travel"));
    expect(() => off.button(t("settings_profiles_set_trigger"))).toThrow();
    await off.close();
    const on = await draw({
      shelves: [shelf()],
      profiles: [profile],
      profileTriggersEnabled: true,
    });
    await on.openAll();
    await on.click(menuOf(on, "Travel"));
    await on.click(on.button(t("settings_profiles_set_trigger")));
    await on.click(on.button(t("cancel"), on.dialog()));
    expect(on.written).toHaveLength(0);
    await on.close();
  });
});
