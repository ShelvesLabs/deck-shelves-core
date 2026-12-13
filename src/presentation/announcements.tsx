// What the features tell the user while the plugin runs: the toasts at the start and those of the
// profiles, their triggers, the sync, the alerts and the account, and the account's question as a
// dialog.
import { ShButton, ShButtonSet, ShModal } from "@shelveslabs/ui";
import type { AccountChoice, AccountQuestion } from "../accounts/buckets";
import type { AlertToast } from "../alerts/telling";
import { isUpdatePending } from "../panel/notice";
import { FACTORY_PROFILE_NAME } from "../profiles/profiles";
import type { CoreNotice } from "../start";
import { toastBody } from "./alerts/words";
import { confirmAction } from "./dialogs";
import { hostPageOpener } from "./host-page";
import { openSettings } from "./pages/page";
import { type Screen, useScreen, useTexts } from "./screen";
import { openSnapshotPicker } from "./snapshots";
import { toast } from "./toast";

/** When the start asks the backend whether it read the settings back from a copy. */
export const RECOVERED_CHECK_MS = 5_000;

const PROFILE_TOASTS = {
  created: ["success", "toast_profile_created"],
  deleted: ["delete", "toast_profile_deleted"],
  duplicated: ["success", "toast_profile_duplicated"],
  renamed: ["success", "toast_profile_renamed"],
  saved: ["success", "toast_profile_saved"],
} as const;

function profileName(screen: Screen, name: string): string {
  if (name !== FACTORY_PROFILE_NAME) return name;
  return screen.texts.current()("profile_factory_name") || "Default";
}

type Telling = {
  readonly [A in CoreNotice["area"]]: (
    screen: Screen,
    notice: Extract<CoreNotice, { area: A }>["notice"],
  ) => void;
};

const text = (screen: Screen) => screen.texts.current();

const TELLING: Telling = {
  profiles(screen, notice) {
    const [kind, key] = PROFILE_TOASTS[notice];
    toast(screen, kind, text(screen)(key), "profiles");
  },
  triggers(screen, notice) {
    const key =
      notice.kind === "switched" ? "profile_trigger_toast" : "profile_trigger_deactivated";
    const body = text(screen)(key, { name: profileName(screen, notice.name) });
    toast(screen, "profile", body, "triggers");
  },
  sync(screen, notice) {
    if (notice === "applied")
      toast(screen, "import", text(screen)("cloud_sync_applied"), "cloudSync");
  },
  alerts(screen, notice) {
    toast(screen, "info", toastBody(text(screen), notice), "alerts", {
      onActivate: () => openSettings(screen, "alerts"),
    });
  },
  earlier(screen) {
    toast(screen, "info", text(screen)("earlier_import_toast"), undefined, {
      onActivate: () => openSettings(screen, "backup"),
    });
  },
};

/** Shows an alert's toast as a check shows it. */
export const tellAlert = (screen: Screen, notice: AlertToast) => TELLING.alerts(screen, notice);

function told(screen: Screen, { area, notice }: CoreNotice): void {
  (TELLING[area] as (screen: Screen, notice: unknown) => void)(screen, notice);
}

function AccountChoiceDialog(p: { question: AccountQuestion; close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const earlier = p.question === "ask-legacy";
  const choose = (choice: AccountChoice) => {
    p.close();
    void facade.accounts.answer(choice);
  };
  return (
    <ShModal
      title={t(earlier ? "account_choice_legacy_title" : "account_choice_new_title")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("account_choice_later")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={() => choose("keep")}>
            {t(earlier ? "account_choice_keep_legacy" : "account_choice_keep_new")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="sh-text-body">
        {t(earlier ? "account_choice_legacy_body" : "account_choice_new_body")}
      </div>
      <ShButtonSet fill>
        <ShButton onActivate={() => choose("fresh")}>{t("account_choice_fresh")}</ShButton>
      </ShButtonSet>
    </ShModal>
  );
}

/** Asks the account question now, as the start asks a pending one. */
export function openAccountChoice(screen: Screen, question: AccountQuestion): () => void {
  return screen.open((close) => <AccountChoiceDialog question={question} close={close} />);
}

function openAccountSwitch(screen: Screen): void {
  const t = screen.texts.current();
  const body = t("account_switch_body");
  confirmAction(screen, {
    title: t("account_switch_title"),
    body: screen.facade.accounts.syncHeld() ? `${body} ${t("account_switch_sync_paused")}` : body,
    okText: t("account_switch_view_snapshots"),
    cancelText: t("close"),
    onConfirm: () => openSnapshotPicker(screen),
  });
}

// The version the last recorded check found, while the notice would offer it.
function pendingVersion(facade: Screen["facade"]): string | undefined {
  const last = facade.updates.last();
  if (!isUpdatePending(last, facade.document.current())) return undefined;
  return last?.latestVersion ?? undefined;
}

/** Starts telling the user; the answer stops it and closes the account's question. */
export function announce(screen: Screen): () => void {
  const { facade } = screen;
  const t = () => screen.texts.current();
  let closeQuestion: (() => void) | undefined;
  const ask = (question: AccountQuestion) => {
    closeQuestion?.();
    const close = screen.open((done) => (
      <AccountChoiceDialog
        question={question}
        close={() => {
          closeQuestion = undefined;
          done();
        }}
      />
    ));
    closeQuestion = close;
  };
  const pending = facade.accounts.question();
  if (pending) ask(pending);

  const download = hostPageOpener(facade.ports.hostPage, "updates");
  // Each check the edition records is heard; a version toasts once.
  let toasted: string | undefined;
  const stopRecovered = facade.ports.environment?.timers.set(RECOVERED_CHECK_MS, () => {
    void facade.settingsRecovered().then((recovered) => {
      if (recovered)
        toast(screen, "warning", t()("settings_recovered_toast_body"), undefined, {
          onActivate: () => openSettings(screen, "backup"),
        });
    });
  });
  const stops = [
    facade.subscribeNotices((notice) => told(screen, notice)),
    facade.accounts.subscribe((event) => {
      if (event.kind === "question") ask(event.question);
      else if (event.kind === "restored") toast(screen, "info", t()("account_restored_toast"));
      else
        toast(screen, "warning", t()("account_switch_toast"), undefined, {
          onActivate: () => openAccountSwitch(screen),
        });
    }),
    facade.updates.subscribe(() => {
      const version = pendingVersion(facade);
      if (version === undefined || version === toasted) return;
      toasted = version;
      toast(screen, "update", t()("update_available", { version }), undefined, {
        onActivate: download,
      });
    }),
    // The notices turned off forget the version, so the check that turns them on toasts again.
    facade.document.subscribe(() => {
      if (facade.document.current()?.updateNotifyEnabled === false) toasted = undefined;
    }),
    () => stopRecovered?.(),
    () => closeQuestion?.(),
  ];
  return () => {
    for (const stop of stops.reverse()) stop();
  };
}
