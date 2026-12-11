// The recovery the Diagnostics section and the Safe Mode notice offer: export everything, leave
// Safe Mode, clear the run state and clear every cache. None of it needs the Home, and each
// clearing action says what it touches before it runs and what it did after.
import { ShButton, ShButtonSet } from "@shelveslabs/ui";
import { CACHE_GROUPS, type CacheGroup, sizeText } from "../diagnostics/caches";
import type { RunStateCleared } from "../start";
import { confirmAction } from "./dialogs";
import { openExport } from "./files";
import { RefreshIcon, TrashIcon, UploadIcon } from "./icons";
import { type Screen, useReading, useScreen, useTexts } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

/** Each group with the owner that gives it, the core's before the edition's. The edition's
 *  earlier records come last, and only when it gives them. */
export function cacheGroups(screen: Screen): readonly [string, CacheGroup | undefined][] {
  const { facade, edition } = screen;
  const listed = CACHE_GROUPS.map((id): [string, CacheGroup | undefined] => [
    id,
    facade.caches[id] ?? edition.caches?.[id],
  ]);
  const earlier = edition.caches?.earlier;
  return earlier ? [...listed, ["earlier", earlier]] : listed;
}

const sizeOf = (group: CacheGroup | undefined) =>
  Promise.resolve(group?.size() ?? 0).catch(() => 0);

/** The size of every group, in the order of `cacheGroups`. */
export const cacheSizes = (screen: Screen) =>
  Promise.all(cacheGroups(screen).map(([, group]) => sizeOf(group)));

const total = (sizes: readonly number[]) => sizes.reduce((sum, n) => sum + n, 0);

/** Clears every group and reads the sizes back: what was there and what stayed. */
export async function clearEveryCache(screen: Screen): Promise<{ before: number; left: number }> {
  const before = total(await cacheSizes(screen));
  const groups = cacheGroups(screen);
  await Promise.all(groups.map(([, g]) => Promise.resolve(g?.clear()).catch(() => {})));
  return { before, left: total(await cacheSizes(screen)) };
}

function cachesToast(screen: Screen, t: Translate, r: { before: number; left: number }) {
  if (r.before === 0) toast(screen, "info", t("recovery_nothing"));
  else if (r.left > 0)
    toast(screen, "warning", t("recovery_caches_left", { size: sizeText(r.left) }));
  else toast(screen, "success", t("recovery_caches_cleared", { size: sizeText(r.before) }));
}

/** The parts of the run state that held something and were cleared. */
function clearedParts(t: Translate, r: RunStateCleared): string[] {
  const parts: [boolean, string][] = [
    [r.boots && r.written, "recovery_part_boots"],
    [r.home, "recovery_part_home"],
    [r.recents, "recovery_part_recents"],
  ];
  return parts.filter(([held]) => held).map(([, key]) => t(key));
}

function runStateToast(screen: Screen, t: Translate, r: RunStateCleared) {
  const parts = clearedParts(t, r);
  const cleared = parts.length > 0 ? t("recovery_cleared", { parts: parts.join(", ") }) : "";
  if (r.boots && !r.written)
    toast(screen, "error", [cleared, t("recovery_refused")].filter(Boolean).join(" "));
  else if (cleared) toast(screen, "success", cleared);
  else toast(screen, "info", t("recovery_nothing"));
}

/** Leaves Safe Mode once the boots' record is written; a refused write keeps it and says so. */
export function leaveSafeMode(screen: Screen): void {
  const t = screen.texts.current();
  void screen.facade.safeMode.leave().then((written) => {
    if (written) toast(screen, "success", t("safe_mode_left"));
    else toast(screen, "error", t("recovery_refused"));
  });
}

function askClearRunState(screen: Screen): void {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("recovery_clear_run_state"),
    body: t("recovery_clear_run_state_scope"),
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    onConfirm: () =>
      void screen.facade.safeMode.clearRunState().then((r) => runStateToast(screen, t, r)),
  });
}

function askClearCaches(screen: Screen): void {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("recovery_clear_caches"),
    body: t("recovery_clear_caches_scope"),
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    onConfirm: () => void clearEveryCache(screen).then((r) => cachesToast(screen, t, r)),
  });
}

/** The recovery the Safe Mode notice adds to its button, in the section's order. */
export function recoveryEntries(screen: Screen) {
  const t = screen.texts.current();
  return [
    { label: t("recovery_export"), onActivate: () => openExport(screen, "all") },
    { label: t("recovery_clear_run_state"), onActivate: () => askClearRunState(screen) },
    { label: t("recovery_clear_caches"), onActivate: () => askClearCaches(screen) },
  ];
}

/** The end of the Diagnostics section; the leave shows only while the boots hold Safe Mode. */
export function Recovery() {
  const screen = useScreen();
  const t = useTexts();
  const { safeMode } = screen.facade;
  const leavable = useReading({ current: safeMode.fromBoots, subscribe: safeMode.subscribe });
  return (
    <div className="ds-diag-card">
      <div className="ds-diag-card__title">
        <RefreshIcon size={13} />
        {t("recovery_title")}
      </div>
      <div className="ds-page-hint">{t("recovery_desc")}</div>
      <ShButtonSet fill>
        <ShButton icon={<UploadIcon size={12} />} onActivate={() => openExport(screen, "all")}>
          {t("recovery_export")}
        </ShButton>
        {leavable ? (
          <ShButton onActivate={() => leaveSafeMode(screen)}>{t("safe_mode_leave")}</ShButton>
        ) : null}
        <ShButton icon={<TrashIcon size={12} />} onActivate={() => askClearRunState(screen)}>
          {t("recovery_clear_run_state")}
        </ShButton>
        <ShButton icon={<TrashIcon size={12} />} onActivate={() => askClearCaches(screen)}>
          {t("recovery_clear_caches")}
        </ShButton>
      </ShButtonSet>
    </div>
  );
}
