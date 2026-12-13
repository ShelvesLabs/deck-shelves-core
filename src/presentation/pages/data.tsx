// The Data & Backup tab's sections before the backup groups: what the data takes, the full
// backup's export and import, what the last start recovered, the history's privacy, and erase all.
import { ShButton, ShButtonSet, ShSection, ShValueRow } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { DataSizes, DataState, Recovered } from "../../backups/full-backup";
import { sizeText } from "../../diagnostics/caches";
import { recoveryWarnBytes } from "../../settings/data";
import { onDataChanged, openEraseAll, openExportAll, openImportBackup } from "../full-backup";
import { useCanPick } from "../file-picker";
import { DownloadIcon, RestoreIcon, TrashIcon, UploadIcon } from "../icons";
import { cacheSizes } from "../recovery";
import { type Screen, useScreen, useTexts } from "../screen";
import { openSnapshotPicker } from "../snapshots";
import { HistorySection } from "./history";
import { useDoc } from "./page";

export interface SizeParts {
  readonly settings: number;
  readonly history: number;
  readonly archive: number;
  readonly snapshots: number;
  readonly caches: number;
}

const PARTS = ["settings", "history", "archive", "snapshots", "caches"] as const;

const ARCHIVE = "ds.rewind";

/** The library's measure by category: the archived recaps apart from the rest of the history. */
export function sizeParts(measured: DataSizes, caches: number): SizeParts {
  const datasets = Object.entries(measured.datasets);
  const sum = (archived: boolean) =>
    datasets
      .filter(([id]) => id.startsWith(ARCHIVE) === archived)
      .reduce((total, [, n]) => total + n, 0);
  return {
    settings: measured.settings,
    history: sum(false),
    archive: sum(true),
    snapshots: measured.snapshots,
    caches,
  };
}

async function measure(screen: Screen): Promise<SizeParts> {
  const [measured, caches, listed] = await Promise.all([
    screen.facade.backups.full.sizes(),
    cacheSizes(screen),
    screen.facade.backups.listed(),
  ]);
  const cached = caches.reduce((total, n) => total + n, 0);
  const fallback = { settings: 0, snapshots: listed.size, datasets: {} };
  return sizeParts(measured ?? fallback, cached);
}

/** What `load` answers, read again whenever `key` changes. */
export function useLoaded<T>(load: () => Promise<T>, key?: unknown): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let alive = true;
    void load().then((next) => alive && setValue(next));
    return () => {
      alive = false;
    };
  }, [key]);
  return value;
}

// Counts the changes to what the data takes: an import, an erase, a change of the history.
function useDataRevision(screen: Screen): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const next = () => setRevision((n) => n + 1);
    const stops = [onDataChanged(next), screen.facade.history.subscribe(next)];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
  return revision;
}

function Sizes() {
  const screen = useScreen();
  const t = useTexts();
  const doc = useDoc() ?? {};
  const parts = useLoaded(() => measure(screen), useDataRevision(screen));
  if (!parts) return null;
  const total = PARTS.reduce((sum, part) => sum + parts[part], 0);
  const over = parts.snapshots > recoveryWarnBytes(doc);
  return (
    <ShSection variant="page" title={t("data_size_title")}>
      {PARTS.map((part) => (
        <ShValueRow key={part} label={t(`data_size_${part}`)} value={sizeText(parts[part])} />
      ))}
      <ShValueRow label={t("data_size_total")} value={sizeText(total)} />
      {over ? (
        <div className="ds-page-hint">
          {t("snapshot_size_warning", { size: sizeText(parts.snapshots) })}
        </div>
      ) : null}
    </ShSection>
  );
}

function FullBackup() {
  const screen = useScreen();
  const t = useTexts();
  const canPick = useCanPick();
  return (
    <ShSection
      variant="page"
      title={t("backup_export_all")}
      note={t("backup_export_all_desc")}
      headerControl={
        <ShButtonSet>
          <ShButton icon={<UploadIcon size={12} />} onActivate={() => openExportAll(screen)}>
            {t("settings_backup_export")}
          </ShButton>
          {canPick ? (
            <ShButton icon={<DownloadIcon size={12} />} onActivate={() => openImportBackup(screen)}>
              {t("backup_import_all")}
            </ShButton>
          ) : null}
        </ShButtonSet>
      }
    />
  );
}

function Recovery({ on }: { on: boolean }) {
  const screen = useScreen();
  const t = useTexts();
  const found = useLoaded<Recovered | undefined>(() =>
    on ? screen.facade.backups.full.recovery() : Promise.resolve(undefined),
  );
  return (
    <ShSection
      variant="page"
      title={t("recovery_title")}
      note={t(found?.settings ? "recovery_settings" : "recovery_none")}
      headerControl={
        <ShButton icon={<RestoreIcon size={12} />} onActivate={() => openSnapshotPicker(screen)}>
          {t("snapshot_recovery_button")}
        </ShButton>
      }
    />
  );
}

function EraseAll() {
  const screen = useScreen();
  const t = useTexts();
  return (
    <ShSection
      variant="page"
      title={t("data_erase_all")}
      note={t("data_erase_all_desc")}
      headerControl={
        <ShButton icon={<TrashIcon size={12} />} onActivate={() => openEraseAll(screen)}>
          {t("data_erase_all")}
        </ShButton>
      }
    />
  );
}

/** Drawn once the data library's state is read; the full backup and erase all only while it
 *  keeps the data. */
export function DataSections() {
  const screen = useScreen();
  const state = useLoaded<DataState>(() => screen.facade.backups.full.state());
  if (!state) return null;
  return (
    <>
      <Sizes />
      {state.on ? <FullBackup /> : null}
      <Recovery on={state.on} />
      <HistorySection />
      {state.on ? <EraseAll /> : null}
    </>
  );
}
