// The boxes on top of the panel: another copy sending the saves, an update waiting, the first run,
// the Home's failure, Safe Mode, the recents replacement's failure, the first smart shelf, the
// sync waiting for the account and, once, what the play history keeps.
import { ShBanner, ShButton, ShButtonSet } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import { sizeText } from "../../diagnostics/caches";
import { isUpdatePending } from "../../panel/notice";
import type { Cleaned, CopiesFound } from "../../sync/copies";
import { confirmAction } from "../dialogs";
import { openExportAndReset } from "../files";
import { hostPageOpener } from "../host-page";
import { askReport, canReport, reportSafeModeLine } from "../pages/diagnostics";
import { openSettings } from "../pages/page";
import { leaveSafeMode, recoveryEntries } from "../recovery";
import { type Screen, useReading, useScreen } from "../screen";
import { openRestore, openSnapshotPicker, useSnapshots } from "../snapshots";
import type { Translate } from "../texts";
import { Note, Toggle, usePanelView } from "./rows";

const ERROR_LENGTH = 140;

/** Whether this copy sends its saves; one that stands by shows them without writing them. */
function useSaving(): boolean {
  const { copies } = usePanelView().facade;
  return useReading({ current: () => copies.holds("settings"), subscribe: copies.subscribe });
}

/** In place of the notices while another copy sends the saves. */
export function StandingByNotice() {
  const { t } = usePanelView();
  return useSaving() ? null : <ShBanner state="info" title={t("copy_standing_by")} />;
}

export function UpdateNotice() {
  const { facade, t, doc } = usePanelView();
  const last = useReading({ current: facade.updates.last, subscribe: facade.updates.subscribe });
  const saving = useSaving();
  if (!saving || !last?.latestVersion || !isUpdatePending(last, doc)) return null;
  const version = last.latestVersion;
  const download = hostPageOpener(facade.ports.hostPage, "updates");
  return (
    <ShBanner
      state="update"
      title={t("update_available", { version })}
      action={
        download
          ? { label: t("download_update_short"), onActivate: download }
          : {
              label: t("dismiss"),
              onActivate: () => void facade.preferences.dismissUpdate(version),
            }
      }
      more={
        download
          ? [
              {
                label: t("dismiss"),
                onActivate: () => void facade.preferences.dismissUpdate(version),
              },
            ]
          : undefined
      }
    />
  );
}

/** Shown in one opening of the panel only: the history keeps play on this device, and where to
 *  pause or remove it. */
export function HistoryNotice() {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  const { notice } = facade.history;
  const pending = useReading({ current: notice.pending, subscribe: notice.subscribe });
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) return;
    setShown(true);
    notice.seen();
  }, [pending]);
  if (!shown) return null;
  return (
    <div className="ds-wide-actions">
      <ShBanner
        state="info"
        title={t("history_notice_title")}
        action={{
          label: t("history_notice_open"),
          onActivate: () => {
            setShown(false);
            openSettings(screen, "backup");
          },
        }}
        more={[{ label: t("dismiss"), onActivate: () => setShown(false) }]}
      >
        {t("history_notice")}
      </ShBanner>
    </div>
  );
}

export function FirstRunNotice() {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  // No shelves while snapshots exist means something cleared them.
  const snapshots = useSnapshots(facade) ?? [];
  return (
    <ShBanner
      state="info"
      title={t("first_run_title")}
      action={
        snapshots.length > 0
          ? {
              label: `${t("snapshot_recovery_button")} (${snapshots.length})`,
              onActivate: () => openRestore(screen, snapshots),
            }
          : undefined
      }
    >
      {snapshots.length > 0 ? t("first_run_desc_maybe_wiped") : t("first_run_desc")}
    </ShBanner>
  );
}

export function MountFailureNotice({ error }: { error: string }) {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  if (!useSaving()) return null;
  return (
    <ShBanner
      state="danger"
      title={t("mount_crash_title")}
      action={{
        label: t("mount_crash_reset"),
        onActivate: () => facade.mounts.report("home", false),
      }}
      more={[
        { label: t("snapshot_recovery_button"), onActivate: () => openSnapshotPicker(screen) },
        { label: t("mount_crash_export_and_reset"), onActivate: () => openExportAndReset(screen) },
        ...(canReport(screen)
          ? [{ label: t("mount_crash_report"), onActivate: () => askReport(screen, error) }]
          : []),
      ]}
    >
      <div>{t("mount_crash_banner_desc")}</div>
      {error ? <div className="ds-error-text">{error.substring(0, ERROR_LENGTH)}</div> : null}
    </ShBanner>
  );
}

// The banner takes three more actions, and only beside a button: the recovery goes there when the
// leave is the button, and in the text with the report otherwise.
function SafeModeActions({ screen, leavable }: { screen: Screen; leavable: boolean }) {
  const t = screen.texts.current();
  const report = {
    label: t("mount_crash_report"),
    onActivate: () => askReport(screen, reportSafeModeLine(screen.facade)),
  };
  const actions = [
    ...(leavable ? [] : recoveryEntries(screen)),
    ...(canReport(screen) ? [report] : []),
  ];
  if (actions.length === 0) return null;
  return (
    <ShButtonSet align="start">
      {actions.map((a) => (
        <ShButton key={a.label} onActivate={a.onActivate}>
          {a.label}
        </ShButton>
      ))}
    </ShButtonSet>
  );
}

/** Goes only once the boots' record is written, so a refused write leaves it up. */
export function SafeModeNotice() {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  const { safeMode } = facade;
  const on = useReading({ current: safeMode.current, subscribe: safeMode.subscribe });
  const saving = useSaving();
  if (!on || !saving) return null;
  const leavable = safeMode.fromBoots();
  return (
    <ShBanner
      state="warning"
      title={t("safe_mode_title")}
      action={
        leavable
          ? { label: t("safe_mode_leave"), onActivate: () => leaveSafeMode(screen) }
          : undefined
      }
      more={leavable ? recoveryEntries(screen) : undefined}
    >
      <div>{t("safe_mode_desc")}</div>
      <SafeModeActions screen={screen} leavable={leavable} />
    </ShBanner>
  );
}

export function RecentsFailureNotice({ error }: { error: string }) {
  const { facade, t } = usePanelView();
  const saving = useSaving();
  if (!saving) return null;
  const clear = () => facade.mounts.report("recents", false);
  return (
    <ShBanner
      state="danger"
      title={t("recents_replace_error_title")}
      action={{
        label: t("recents_replace_error_disable"),
        onActivate: () => void facade.preferences.set("recentsReplaceSource", false).finally(clear),
      }}
      more={[{ label: t("recents_replace_error_retry"), onActivate: clear }]}
    >
      <div>{t("recents_replace_error_desc")}</div>
      {error ? <div className="ds-error-text">{error.substring(0, ERROR_LENGTH)}</div> : null}
    </ShBanner>
  );
}

export function SmartFirstRunNotice({ onAdd }: { onAdd?: () => void }) {
  const { t } = usePanelView();
  return (
    <ShBanner
      state="info"
      title={t("smart_first_run_title")}
      action={onAdd ? { label: t("smart_add_shelf"), onActivate: onAdd } : undefined}
    >
      {t("smart_first_run_desc")}
    </ShBanner>
  );
}

function useSyncHeld(): boolean {
  const { facade } = usePanelView();
  return useReading({
    current: facade.accounts.syncHeld,
    subscribe: facade.accounts.onSyncResumed,
  });
}

/** Under the sync's row, where the place can remove a copy and the sync runs: the switch that
 *  keeps only the latest copy in the account, and the cleaning at once. */
export function SyncCopies() {
  const { facade, t, doc, draws, lets } = usePanelView();
  const held = useSyncHeld();
  const syncs = doc.cloudSyncEnabled === true && !held;
  if (!syncs || !facade.syncCopies.available || !lets("cloudSyncEnabled")) return null;
  return (
    <>
      <Toggle
        field="cloudSyncKeepLatestOnly"
        label={t("cloud_sync_keep_latest")}
        checked={doc.cloudSyncKeepLatestOnly === true}
        indent={1}
      />
      {draws("cloudSyncKeepLatestOnly") ? <CleanCopies /> : null}
    </>
  );
}

const QUESTIONS = { recent: "cloud_sync_clean_in_use", unsure: "cloud_sync_clean_unsure" } as const;

// The cleaning, with what the account held before and holds after. A copy that may be in use, or
// hold what this device does not, is asked about first; nothing goes when one cannot be read.
function CleanCopies() {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  const [cleaned, setCleaned] = useState<Cleaned | "unread">();
  const clean = (found: CopiesFound) =>
    void found.clean().then((sizes) => setCleaned(sizes ?? "unread"));
  const ask = (found: CopiesFound, question: string) =>
    confirmAction(screen, {
      title: t("cloud_sync_clean_title"),
      body: t(question),
      okText: t("cloud_sync_clean_now"),
      cancelText: t("cancel"),
      onConfirm: () => clean(found),
    });
  const answer = (found: CopiesFound | undefined) => {
    if (!found) return setCleaned("unread");
    return found.question ? ask(found, QUESTIONS[found.question]) : clean(found);
  };
  const press = () => void facade.syncCopies.find().then(answer);
  // The words and the button stand under the switch they belong to, one above the other.
  return (
    <>
      <Note indent={1}>{cleanedText(t, cleaned)}</Note>
      <div className="ds-note" data-sh-indent={1}>
        <ShButtonSet align="start">
          <ShButton onActivate={press}>{t("cloud_sync_clean_now")}</ShButton>
        </ShButtonSet>
      </div>
    </>
  );
}

function cleanedText(t: Translate, cleaned: Cleaned | "unread" | undefined): string {
  if (!cleaned) return t("cloud_sync_keep_latest_desc");
  if (cleaned === "unread") return t("cloud_sync_clean_unread");
  const sizes = { before: sizeText(cleaned.before), after: sizeText(cleaned.after) };
  return t("cloud_sync_clean_result", sizes);
}

/** The sync held back for a new account, with the way to let it run. */
export function SyncHold() {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  const held = useSyncHeld();
  if (!held) return null;
  const ask = () =>
    confirmAction(screen, {
      title: t("cloud_sync_account_title"),
      body: t("cloud_sync_account_question"),
      okText: t("cloud_sync_account_resume"),
      cancelText: t("cancel"),
      onConfirm: () => facade.accounts.resumeSync(),
    });
  return (
    <div className="ds-note">
      <span>{t("cloud_sync_account_paused")}</span>
      <ShButtonSet align="start">
        <ShButton onActivate={ask}>{t("cloud_sync_account_resume")}</ShButton>
      </ShButtonSet>
    </div>
  );
}
