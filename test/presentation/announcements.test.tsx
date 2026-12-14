// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { AccountEvent } from "../../src/accounts/accounts";
import type { UpdateCheck } from "../../src/panel/notice";
import type { Toast } from "../../src/ports";
import { announce, RECOVERED_CHECK_MS } from "../../src/presentation/announcements";
import type { Presentation } from "../../src/presentation/facade";
import { screenOf, Surface } from "../../src/presentation/screen";
import { liveTexts } from "../../src/presentation/texts";
import { FACTORY_PROFILE_NAME } from "../../src/profiles/profiles";
import type { CoreNotice } from "../../src/start";
import english from "../../i18n/en-US.json";
import { manualEnvironment, recordingLog } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

function listeners<T>() {
  const set = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void) {
      set.add(listener);
      return () => set.delete(listener);
    },
    tell: (value: T) => {
      for (const listener of [...set]) listener(value);
    },
  };
}

async function announced(
  options: { question?: "ask-legacy" | "ask-new"; recovered?: boolean; held?: boolean } = {},
) {
  const env = manualEnvironment();
  const toasts: Toast[] = [];
  const accounts = listeners<AccountEvent>();
  const notices = listeners<CoreNotice>();
  const updates = listeners<void>();
  const documents = listeners<void>();
  let last: UpdateCheck | undefined;
  const doc: Doc = { updateNotifyEnabled: true };
  const answer = vi.fn(async () => true);
  const opened: string[] = [];
  const facade = {
    document: { current: () => doc, subscribe: (l: () => void) => documents.add(l) },
    settingsRecovered: async () => options.recovered === true,
    accounts: {
      question: () => options.question,
      answer,
      syncHeld: () => options.held === true,
      subscribe: accounts.add,
    },
    updates: {
      last: () => last,
      subscribe: (l: () => void) => updates.add(l),
    },
    subscribeNotices: notices.add,
    backups: { list: async () => [] },
    ports: {
      environment: env,
      hostPage: { open: (page: string) => opened.push(page) },
      notifications: { toast: (toast: Toast) => toasts.push(toast) },
    },
    logger: recordingLog(),
  } as unknown as Presentation;
  const screen = screenOf(facade, liveTexts(undefined), {});
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <Surface screen={screen} surface="page" dialogs>
        <span />
      </Surface>,
    ),
  );
  let stop = () => {};
  await act(async () => {
    stop = announce(screen);
  });
  const flush = () => act(async () => env.advance(0));
  return {
    env,
    toasts,
    answer,
    opened,
    container,
    flush,
    tell: (event: AccountEvent) => act(async () => accounts.tell(event)),
    notice: (notice: CoreNotice) => act(async () => notices.tell(notice)),
    update(found: Partial<UpdateCheck>) {
      last = {
        hasUpdate: true,
        currentVersion: "3.5.0",
        latestVersion: "3.5.1",
        releaseUrl: null,
        checkedAt: 0,
        ...found,
      };
      return act(async () => updates.tell());
    },
    dismiss: (version: string) => {
      doc.updateNotifyDismissedVersion = version;
    },
    notices: (on: boolean) => {
      doc.updateNotifyEnabled = on;
      return act(async () => documents.tell());
    },
    press: (text: string) =>
      act(async () => {
        const button = Array.from(
          container.querySelectorAll<HTMLElement>("button, [role='button']"),
        ).find((b) => b.textContent?.trim() === text);
        if (!button) throw new Error(`no button "${text}"`);
        button.click();
      }),
    async close() {
      await act(async () => {
        stop();
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("the account's question", () => {
  it("asks at once when pending, one dialog at a time, and answers", async () => {
    const a = await announced({ question: "ask-legacy" });
    expect(a.container.textContent).toContain(t("account_choice_legacy_title"));
    await a.tell({ kind: "question", question: "ask-new" });
    expect(a.container.textContent).not.toContain(t("account_choice_legacy_title"));
    expect(a.container.textContent).toContain(t("account_choice_new_body"));
    await a.press(t("account_choice_fresh"));
    expect(a.answer).toHaveBeenCalledWith("fresh");
    expect(a.container.querySelector(".ds-dialog-layer")).toBeNull();
    await a.close();
  });

  it("closes the question at the teardown", async () => {
    const a = await announced({ question: "ask-new" });
    expect(a.container.querySelector(".ds-dialog-layer")).not.toBeNull();
    await a.close();
    expect(a.container.querySelector(".ds-dialog-layer")).toBeNull();
  });
});

describe("the account's toasts", () => {
  it("warns of a switch, whose press asks with the sync's line, and tells a restore", async () => {
    const a = await announced({ held: true });
    await a.tell({ kind: "switched" });
    const warned = a.toasts.at(-1);
    expect([warned?.kind, warned?.body]).toEqual(["warning", t("account_switch_toast")]);
    await act(async () => warned?.onActivate?.());
    expect(a.container.textContent).toContain(
      `${t("account_switch_body")} ${t("account_switch_sync_paused")}`,
    );
    await a.tell({ kind: "restored" });
    expect([a.toasts.at(-1)?.kind, a.toasts.at(-1)?.body]).toEqual([
      "info",
      t("account_restored_toast"),
    ]);
    await a.close();
  });
});

describe("the toasts the features ask for", () => {
  it("tells a recovered file five seconds after the start", async () => {
    const a = await announced({ recovered: true });
    await act(async () => a.env.advance(RECOVERED_CHECK_MS - 1));
    expect(a.toasts).toHaveLength(0);
    await act(async () => a.env.advance(1));
    expect([a.toasts[0]?.kind, a.toasts[0]?.body]).toEqual([
      "warning",
      t("settings_recovered_toast_body"),
    ]);
    await a.close();
  });

  it("tells an update the notice would offer, whose press opens the updates page", async () => {
    const a = await announced();
    await a.update({});
    expect(a.toasts.at(-1)?.body).toBe(t("update_available", { version: "3.5.1" }));
    await act(async () => a.toasts.at(-1)?.onActivate?.());
    expect(a.opened).toEqual(["updates"]);
    a.dismiss("3.5.1");
    await a.update({});
    await a.update({ hasUpdate: false });
    expect(a.toasts).toHaveLength(1);
    await a.close();
  });

  it("tells each version once, and again after the notices were turned off and on", async () => {
    const a = await announced();
    await a.update({ latestVersion: "1.1.0" });
    await a.update({ latestVersion: "1.1.0" });
    await a.update({ latestVersion: "1.1.0" });
    await a.update({ latestVersion: "1.2.0" });
    await a.update({ latestVersion: "1.2.0" });
    await a.notices(false);
    await a.update({ latestVersion: "1.2.0" });
    await a.notices(true);
    await a.update({ latestVersion: "1.2.0" });
    expect(a.toasts.map((x) => x.body)).toEqual([
      t("update_available", { version: "1.1.0" }),
      t("update_available", { version: "1.2.0" }),
      t("update_available", { version: "1.2.0" }),
    ]);
    await a.close();
  });

  it("tells the triggers, the sync and the earlier line's import in their areas", async () => {
    const a = await announced();
    await a.notice({ area: "triggers", notice: { kind: "switched", name: FACTORY_PROFILE_NAME } });
    await a.notice({ area: "triggers", notice: { kind: "deactivated", name: "Travel" } });
    await a.notice({ area: "sync", notice: "applied" });
    await a.notice({ area: "sync", notice: "tooLarge" });
    await a.notice({ area: "earlier", notice: { rev: 3, updatedAt: 1_791_600_000_000 } });
    expect(a.toasts.map((x) => [x.kind, x.body])).toEqual([
      ["profile", t("profile_trigger_toast", { name: t("profile_factory_name") })],
      ["profile", t("profile_trigger_deactivated", { name: "Travel" })],
      ["import", t("cloud_sync_applied")],
      ["info", t("earlier_import_toast")],
    ]);
    await a.close();
  });
});
