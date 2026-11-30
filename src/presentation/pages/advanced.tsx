// The Advanced tab: Diagnostics, the resets, the snapshots, the caches and the developer switch.
import { ShButton, ShButtonSet, ShRow, ShSection } from "@shelveshub/ui";
import { useEffect, useState } from "react";
import { CACHE_GROUPS, type CacheGroup, cacheLabel, sizeText } from "../../diagnostics/caches";
import { CATEGORIES } from "../../settings/categories";
import { confirmAction, confirmReset } from "../dialogs";
import { openResetCategories } from "../files";
import { StackIcon, TrashIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { SnapshotsSection } from "./backup";
import { DiagnosticsSection } from "./diagnostics";
import { PageSection, PrefToggle } from "./page";

/** Each group with the owner that gives it, the core's before the edition's. */
export function cacheGroups(screen: Screen): readonly [string, CacheGroup | undefined][] {
  return CACHE_GROUPS.map((id) => [id, screen.facade.caches[id] ?? screen.edition.caches?.[id]]);
}

function Caches() {
  const screen = useScreen();
  const t = useTexts();
  const groups = cacheGroups(screen);
  const [tick, setTick] = useState(0);
  const [sizes, setSizes] = useState<readonly number[]>(() => groups.map(() => 0));
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again after each clear
  useEffect(() => {
    let alive = true;
    void Promise.all(groups.map(([, g]) => Promise.resolve(g?.size() ?? 0).catch(() => 0))).then(
      (next) => alive && setSizes(next),
    );
    return () => {
      alive = false;
    };
  }, [tick]);
  const cleared = () => {
    setTick((n) => n + 1);
    toast(screen, "copy", t("cache_cleared"));
  };
  const clear = (group: CacheGroup | undefined) =>
    void Promise.resolve(group?.clear()).then(cleared, cleared);
  const clearAll = () =>
    confirmAction(screen, {
      title: t("cache_clear_all"),
      body: t("cache_clear_all_confirm"),
      okText: t("confirm_continue"),
      cancelText: t("cancel"),
      onConfirm: () =>
        void Promise.all(groups.map(([, g]) => Promise.resolve(g?.clear()).catch(() => {}))).then(
          cleared,
        ),
    });
  return (
    <PageSection
      id="adv-cache"
      title={t("cache_management_title")}
      count={sizes.filter((n) => n > 0).length}
      icon={<StackIcon size={14} />}
      after={
        <ShButton
          shape="square"
          ariaLabel={t("cache_clear_all")}
          disabled={sizes.every((n) => n === 0)}
          icon={<TrashIcon size={12} />}
          onActivate={clearAll}
        />
      }
    >
      <div className="ds-page-hint">{t("cache_management_desc")}</div>
      {groups.map(([id, group], i) => (
        <ShRow
          key={id}
          label={t(cacheLabel(id))}
          control={<span className="ds-cache-size">{sizeText(sizes[i] ?? 0)}</span>}
          after={
            <ShButton disabled={(sizes[i] ?? 0) === 0} onActivate={() => clear(group)}>
              {t("cache_clear")}
            </ShButton>
          }
        />
      ))}
    </PageSection>
  );
}

export function AdvancedTab() {
  const screen = useScreen();
  const t = useTexts();
  return (
    <>
      <DiagnosticsSection />
      <ShSection
        variant="page"
        icon={<TrashIcon size={14} />}
        title={t("settings_advanced_reset_title")}
        note={t("settings_advanced_reset_desc")}
      >
        <ShButtonSet fill>
          <ShButton
            icon={<TrashIcon size={12} />}
            onActivate={() => confirmReset(screen, "shelves", ["shelves"])}
          >
            {t("settings_advanced_reset_shelves")}
          </ShButton>
          <ShButton
            icon={<TrashIcon size={12} />}
            onActivate={() => confirmReset(screen, "smart", ["smart"])}
          >
            {t("settings_advanced_reset_smart")}
          </ShButton>
          <ShButton
            icon={<TrashIcon size={12} />}
            onActivate={() => confirmReset(screen, "all", CATEGORIES)}
          >
            {t("settings_advanced_reset_all")}
          </ShButton>
          <ShButton icon={<TrashIcon size={12} />} onActivate={() => openResetCategories(screen)}>
            {t("settings_advanced_reset_custom")}
          </ShButton>
        </ShButtonSet>
      </ShSection>
      <SnapshotsSection />
      <Caches />
      <PrefToggle field="devModeEnabled" label={t("dev_mode_title")} />
    </>
  );
}
