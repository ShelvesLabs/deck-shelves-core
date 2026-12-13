// @vitest-environment jsdom
// The developer's preview of the alerts: every state over sample alerts, the bell, the dialog and
// the sample toasts, with nothing saved; and the places a development build draws to fail.
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import type { Doc } from "../../src/settings/values";
import { BASE, drawPanel } from "../support/screens";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const SETTINGS = "/deck-shelves/settings";
const DEVELOPER: Doc = {
  ...BASE,
  advancedModeEnabled: true,
  devModeEnabled: true,
  showcaseSeen: true,
  setupWizardSeen: true,
};

async function openPreview() {
  const p = await drawPanel(DEVELOPER, { pages: true });
  await p.drawPage(SETTINGS);
  const tab = Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]')).find(
    (x) => x.textContent === t("settings_card_developer_title"),
  );
  await p.click(tab as HTMLElement);
  const row = Array.from(p.page.querySelectorAll<HTMLElement>(".sh-row")).find((r) =>
    r.textContent?.includes(t("dev_alerts_preview_title")),
  ) as HTMLElement;
  await p.click(p.button(t("dev_alerts_preview_open"), row));
  // Other dialogs of the start may be open beside it.
  const shown = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".ds-dialog-layer")).find((d) =>
      d.textContent?.includes(t("dev_alerts_preview_heading")),
    ) as HTMLElement;
  const part = async (label: string) => {
    const tab = Array.from(shown().querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (x) => x.textContent === label,
    );
    await p.click(tab as HTMLElement);
  };
  return { ...p, dialog: shown, part };
}

describe("the alerts' preview", () => {
  it("shows a sample alert in every state, the bell and the recent alerts", async () => {
    const p = await openPreview();
    const text = p.dialog().textContent ?? "";
    for (const key of [
      "alert_state_waiting",
      "alert_state_behind",
      "alert_state_needs_online",
      "alert_state_too_many",
      "alert_state_target_missing",
      "alert_state_off",
    ])
      expect(text).toContain(t(key));
    expect(text).toContain(
      t("alert_state_unavailable", { reason: t("alert_unavailable_offline") }),
    );
    expect(text).toContain("Hollow Lantern");
    await p.part(t("dev_alerts_preview_panel"));
    const bells = p.dialog().querySelectorAll(`[aria-label="${t("alert_bell")}"]`);
    expect(bells).toHaveLength(4);
    await p.close();
  });

  it("keeps what it changes in the preview", async () => {
    const p = await openPreview();
    const toggle = p.dialog().querySelector<HTMLElement>('[role="switch"]');
    await p.click(toggle as HTMLElement);
    expect(p.dialog().textContent).toContain(
      t("alert_state_stopped", { reason: t("alert_stop_switch") }),
    );
    await p.click(p.button(t("alerts_clear_history"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("alerts_recent_none"));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("shows the sample toasts as a check shows them", async () => {
    const p = await openPreview();
    await p.part(t("dev_alerts_preview_toasts"));
    await p.click(p.button(t("dev_alerts_toast_both"), p.dialog()));
    await p.click(p.button(t("dev_alerts_toast_grouped"), p.dialog()));
    expect(p.toasts.map((toast) => toast.body)).toEqual([
      "Ready to play: Moss Valley, Night Courier, Starfall Tactics +2 more · left: Sunpatch Farm",
      "Quick play picks: Night Courier, Pixel Garden · 3 more in Alerts",
    ]);
    expect(p.toasts[0]?.kind).toBe("info");
    await p.close();
  });
});

describe("a place drawn to fail", () => {
  it("shows the panel's guard", async () => {
    const p = await drawPanel(BASE, { screens: { failing: ["panel"] } });
    expect(p.text()).toContain("The settings UI failed to render.");
    await p.close();
  });
});
