// @vitest-environment jsdom
// The alerts on screen: the panel's bell and "Add alert", the alert dialog, the Alerts tab, the
// delete questions and the toast's wording, over the kit's fakes.
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { historyLine, stateText, toastBody } from "../../src/presentation/alerts/words";
import { alertTargets } from "../../src/presentation/pages/targets";
import type { Doc } from "../../src/settings/values";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const SETTINGS = "/deck-shelves/settings";
const installed = { match: "all", conditions: [{ filter: "installed" }] };
const alert = (id: string, kind: string, target: string, more: Doc = {}): Doc => ({
  id,
  name: id.toUpperCase(),
  target: { kind, id: target },
  ...more,
});

const DOC: Doc = {
  ...BASE,
  schemaVersion: 3,
  shelves: [
    { id: "s1", title: "Followed", enabled: true, source: { type: "tab", tab: "all" } },
    { id: "s2", title: "Quiet", enabled: true, source: { type: "tab", tab: "all" } },
    { id: "s3", title: "Plain", enabled: true, source: { type: "tab", tab: "all" } },
  ],
  savedFilters: [
    { id: "f1", name: "Deals", condition: installed },
    { id: "f2", name: "Loose" },
  ],
  alerts: [
    alert("a1", "shelf", "s1"),
    alert("a2", "shelf", "s2", { enabled: false }),
    alert("a3", "savedFilter", "f1"),
    alert("a4", "savedFilter", "f1"),
  ],
};

const byText = (selector: string, text: string, root: ParentNode = document.body) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent?.trim()) === text,
  );

async function withAlerts(fields: Doc = DOC) {
  const p = await drawPanel(fields, {
    pages: true,
    ports: { library: fakeLibrary(games(8, (i) => ({ installed: i < 3 }))) },
  });
  await p.openAll();
  const section = (title: string) =>
    Array.from(p.container.querySelectorAll<HTMLElement>(".sh-collapsible")).find((s) =>
      s.querySelector(".sh-collapsible__header")?.textContent?.includes(title),
    ) as HTMLElement;
  const row = (title: string) =>
    Array.from(p.container.querySelectorAll<HTMLElement>(".ds-nameplate")).find((r) =>
      r.textContent?.includes(title),
    ) as HTMLElement;
  const menu = async (title: string) => {
    const rowOf = row(title);
    const button =
      rowOf.querySelector<HTMLElement>(`[aria-label="${t("actions")}"]`) ??
      rowOf
        .closest("li, .sh-reorder__item, .sh-row")
        ?.querySelector<HTMLElement>(`[aria-label="${t("actions")}"]`);
    await p.click(button as HTMLElement);
  };
  const pick = async (label: string) => {
    const item = byText("[role='menuitem']", label);
    if (!item) throw new Error(`no entry ${label}`);
    await p.click(item);
  };
  const entries = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']")).map((e) =>
      e.textContent?.trim(),
    );
  const wait = async (ms: number) => {
    await act(async () => {
      await p.env.advance(ms);
    });
    await p.flush();
  };
  const alertsOf = () => (p.saved().alerts ?? []) as Doc[];
  return { ...p, section, row, menu, pick, entries, wait, alertsOf };
}

describe("alerts in the panel", () => {
  it("mark only the rows an enabled alert follows", async () => {
    const p = await withAlerts();
    const bell = (title: string) => p.row(title).querySelector(`[aria-label="${t("alert_bell")}"]`);
    expect(bell("Followed")).not.toBeNull();
    expect(bell("Quiet")).toBeNull();
    expect(bell("Plain")).toBeNull();
    expect(bell("Deals")).not.toBeNull();
    expect(bell("Loose")).toBeNull();
    await p.close();
  });

  it("open the dialog on the filter from Add alert and save it under the filter's name", async () => {
    const p = await withAlerts();
    await p.menu("Loose");
    await p.pick(t("alert_add"));
    const dialog = p.dialog();
    expect(dialog.textContent).toContain(t("alert_new"));
    expect(document.activeElement).toBe(dialog.querySelector("input")?.closest(".sh-input"));
    const labels = Array.from(dialog.querySelectorAll(".sh-row__label")).map((l) => l.textContent);
    expect(labels.slice(0, 3)).toEqual([t("alert_target"), t("alert_leaving"), t("alert_enabled")]);
    expect(dialog.textContent).toContain("Loose");
    expect(dialog.textContent).toContain(t("alert_match_loading"));
    await p.wait(500);
    expect(p.dialog().textContent).toContain(t("alert_match_count", { count: 8 }));
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect(p.alertsOf().at(-1)).toMatchObject({
      name: "Loose",
      enabled: true,
      leaving: false,
      target: { kind: "savedFilter", id: "f2" },
    });
    await p.close();
  });

  it("save nothing when the dialog is cancelled", async () => {
    const p = await withAlerts();
    await p.menu("Plain");
    await p.pick(t("alert_add"));
    await p.type("Changed");
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("ask before deleting a filter alerts follow, and delete one none follows at once", async () => {
    const p = await withAlerts();
    await p.menu("Deals");
    await p.pick(t("saved_filter_delete"));
    expect(p.written).toHaveLength(0);
    expect(p.dialog().textContent).toContain(t("alert_delete_with", { count: 2 }));
    await p.click(p.button(t("saved_filter_delete"), p.dialog()));
    await p.flush();
    expect(p.written).toHaveLength(1);
    expect(p.alertsOf().map((a) => a.id)).toEqual(["a1", "a2"]);
    await p.menu("Loose");
    await p.pick(t("saved_filter_delete"));
    expect(p.written).toHaveLength(2);
    await p.close();
  });

  it("say how many alerts go with a shelf before deleting it", async () => {
    const p = await withAlerts();
    await p.menu("Followed");
    await p.pick(t("delete_shelf"));
    expect(p.dialog().textContent).toContain(t("alert_delete_with", { count: 1 }));
    await p.close();
  });
});

describe("the Alerts tab", () => {
  it("comes after Profiles, with each alert, its target and its state", async () => {
    const p = await withAlerts();
    await p.drawPage(SETTINGS);
    const tabs = Array.from(p.page.querySelectorAll('[role="tab"]')).map((x) => x.textContent);
    expect(tabs.indexOf(t("settings_card_alerts_title"))).toBe(
      tabs.indexOf(t("settings_card_profiles_title")) + 1,
    );
    await p.click(byText('[role="tab"]', t("settings_card_alerts_title"), p.page) as HTMLElement);
    const text = p.page.textContent ?? "";
    expect(text).toContain(t("alerts_enabled"));
    expect(text).toContain(t("alert_new"));
    expect(text).toContain("A1");
    expect(text).toContain("Followed");
    expect(text).toContain(t("alert_state_off"));
    expect(text).toContain(t("alerts_recent_none"));
    await p.close();
  });

  it("holds at Light one line that turns the alerts off and on, none without them", async () => {
    const tabIn = (p: Awaited<ReturnType<typeof withAlerts>>) =>
      byText('[role="tab"]', t("settings_card_alerts_title"), p.page);
    const p = await withAlerts({ ...DOC, lightModeEnabled: true });
    await p.drawPage(SETTINGS);
    await p.click(tabIn(p) as HTMLElement);
    expect(p.page.querySelectorAll("[data-ds-in-use]")).toHaveLength(1);
    expect(p.page.textContent).toContain("A1");
    expect(p.page.textContent).not.toContain(t("alert_new"));
    for (const [press, on] of [
      ["alert_turn_off", false],
      ["alert_turn_on", true],
    ] as const) {
      await p.click(byText(".sh-circle-btn", t(press), p.page) as HTMLElement);
      expect(p.saved().alertsEnabled).toBe(on);
      expect(p.page.querySelectorAll("[data-ds-in-use]")).toHaveLength(1);
      expect(p.page.textContent).toContain(`${t(on ? "in_use_on" : "in_use_off")} · A1`);
    }
    await p.close();
    const none = await withAlerts({ ...DOC, lightModeEnabled: true, alerts: [] });
    await none.drawPage(SETTINGS);
    expect(tabIn(none)).toBeUndefined();
    await none.close();
  });

  it("lists Edit, Turn on, Check now, Delete and Share in an alert's menu", async () => {
    const p = await withAlerts();
    await p.drawPage(SETTINGS);
    await p.click(byText('[role="tab"]', t("settings_card_alerts_title"), p.page) as HTMLElement);
    const card = Array.from(p.page.querySelectorAll<HTMLElement>(".sh-item-card")).find((c) =>
      c.textContent?.includes("A2"),
    );
    await p.click(card?.querySelector(`[aria-label="${t("actions")}"]`) as HTMLElement);
    expect(p.entries().slice(0, 5)).toEqual([
      t("alert_edit"),
      t("alert_turn_on"),
      t("alert_check_now"),
      t("alert_delete"),
      t("share_action"),
    ]);
    await p.pick(t("alert_turn_on"));
    await p.flush();
    expect(p.alertsOf().find((a) => a.id === "a2")?.enabled).toBe(true);
    await p.close();
  });
});

describe("the alerts' words", () => {
  it("name three games, then how many more, and the games that left", () => {
    const body = toastBody(t, {
      alert: "a",
      name: "Sales",
      entries: ["A", "B", "C", "D", "E"],
      exits: ["Z"],
      more: 3,
    });
    expect(body).toBe(
      `Sales: A, B, C ${t("alert_toast_more_games", { count: 2 })} · ${t("alert_toast_left", { names: "Z" })} · ${t("alert_toast_more_alerts", { count: 3 })}`,
    );
    const line = historyLine(t, {
      at: 0,
      alert: "a",
      name: "Sales",
      kind: "exit",
      count: 30,
      games: [{ appId: 1, name: "A" }],
    });
    expect(line).toBe(
      t("alert_toast_left", { names: `A ${t("alert_toast_more_games", { count: 29 })}` }),
    );
  });

  it("say what stopped them, each reason with its own words", () => {
    const words = {
      switch: "alerts are off",
      plugin: "the plugin is off",
      safe_mode: "safe mode is on",
      account: "the account is not known yet",
      copy: "another copy of the plugin runs them",
      storage: "this device cannot keep their records",
    } as const;
    for (const [reason, said] of Object.entries(words)) {
      const state = { kind: "stopped", reason: reason as keyof typeof words } as const;
      expect(stateText(t, state, () => "")).toBe(`Stopped: ${said}`);
    }
  });

  it("make each named alert a target of the settings search", () => {
    expect(alertTargets(DOC).map((x) => [x.name, x.path])).toEqual([
      ["A1", ["tab:alerts"]],
      ["A2", ["tab:alerts"]],
      ["A3", ["tab:alerts"]],
      ["A4", ["tab:alerts"]],
    ]);
  });
});
