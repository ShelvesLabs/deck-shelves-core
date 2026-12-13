// Restoring a snapshot: the list with each one's time, origin and counts, and the way to it from a
// screen that failed to draw.
import { ShButton, ShButtonSet, ShModal, ShRow, ShToggleRow } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import { type BackupEntry, snapshotKind } from "../backups/backups";
import { dateTimeOf } from "./dates";
import type { Presentation } from "./facade";
import type { Screen } from "./screen";
import { useScreen, useTexts } from "./screen-context";
import type { Translate } from "./texts";
import { toast } from "./toast";

/** Where a snapshot came from, in words: the kind its name carries, or a daily one. */
export function snapshotOrigin(t: Translate, name: string): string {
  const kind = snapshotKind(name) ?? "auto";
  return t(`snapshot_origin_${kind.replace("-", "_")}`);
}

function RestoreDialog(p: { snapshots: readonly BackupEntry[]; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const dateTime = dateTimeOf(screen.facade);
  const [history, setHistory] = useState(false);
  const restore = (s: BackupEntry) => {
    p.close();
    void screen.facade.backups.restore(s.name, history && s.history === true).then((restored) => {
      if (restored) toast(screen, "success", t("snapshot_recovery_restored"));
    });
  };
  return (
    <ShModal
      title={t("snapshot_recovery_modal_title")}
      description={t("snapshot_recovery_modal_desc")}
      size="wide"
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("close")}
          </ShButton>
        </ShButtonSet>
      }
    >
      {p.snapshots.some((s) => s.history) ? (
        <ShToggleRow
          label={t("snapshot_restore_history")}
          description={t("snapshot_restore_history_desc")}
          checked={history}
          onChange={setHistory}
        />
      ) : null}
      {p.snapshots.map((s) => {
        const { shelves, smartShelves, profiles, filters } = s.summary;
        return (
          <ShRow
            key={s.name}
            label={dateTime(s.mtime * 1000)}
            description={
              <>
                <span>{snapshotOrigin(t, s.name)}</span>
                <br />
                <span>{[shelves, smartShelves, profiles, filters].join(" · ")}</span>
              </>
            }
            action={{ label: t("snapshot_recovery_restore"), onActivate: () => restore(s) }}
          />
        );
      })}
    </ShModal>
  );
}

/** The snapshots listed already, to restore one. */
export function openRestore(screen: Screen, snapshots: readonly BackupEntry[]): void {
  screen.open((close) => <RestoreDialog snapshots={snapshots} close={close} />);
}

/** Lists the snapshots first; with none, says so. */
export function openSnapshotPicker(screen: Screen): void {
  void screen.facade.backups.list().then((snapshots) => {
    if (snapshots.length === 0)
      return toast(screen, "info", screen.texts.current()("snapshot_none_yet"));
    openRestore(screen, snapshots);
  });
}

/** The snapshots there are, listed once for the screen that shows them. */
export function useSnapshots(facade: Presentation): readonly BackupEntry[] | undefined {
  const [snapshots, setSnapshots] = useState<readonly BackupEntry[]>();
  useEffect(() => {
    let alive = true;
    void facade.backups.list().then((list) => {
      if (alive) setSnapshots(list);
    });
    return () => {
      alive = false;
    };
  }, [facade]);
  return snapshots;
}

/** Under a screen that failed: a way back to a snapshot, while there is one. */
export function SnapshotRecovery() {
  const screen = useScreen();
  const t = useTexts();
  const snapshots = useSnapshots(screen.facade);
  if (!snapshots?.length) return null;
  return (
    <div className="ds-recovery">
      <div className="ds-note">{t("snapshot_recovery_hint")}</div>
      <ShButtonSet align="start">
        <ShButton onActivate={() => openRestore(screen, snapshots)}>
          {t("snapshot_recovery_button")} ({snapshots.length})
        </ShButton>
      </ShButtonSet>
    </div>
  );
}
