// The settings page: ten tabs, which the interface level and developer mode show or leave out, but
// for one that holds something in use.
import {
  BookmarkIcon,
  GamepadIcon,
  GearIcon,
  PersonIcon,
  PuzzleIcon,
  SaveIcon,
  SlidersIcon,
  SparkleIcon,
  ToolsIcon,
} from "../icons";
import { useTexts } from "../screen";
import { ShIcon } from "@shelveslabs/ui";
import { AdvancedTab } from "./advanced";
import { AlertsTab } from "./alerts";
import { BackupTab } from "./backup";
import { BindingsTab } from "./bindings";
import { DeveloperTab } from "./developer";
import { IntegrationsTab } from "./integrations";
import { PageFrame, type PageTab, useDoc } from "./page";
import { ProfilesTab } from "./profiles";
import { ShelvesTab } from "./shelves";
import { StatisticsTab } from "./statistics";
import { useSettingsSearch } from "./search";
import { SuggestionsTab } from "./suggestions";
import { ToldTab, useToldTab } from "./told-tabs";
import { SETTINGS_TABS, settingsTabs } from "./targets";

export { settingsTabs };

export function SettingsPage({ initial }: { initial?: string }) {
  const t = useTexts();
  const doc = useDoc();
  const search = useSettingsSearch(t, doc ?? {});
  const told = useToldTab(doc ?? {});
  if (!doc) return null;
  const all: Readonly<Record<string, Omit<PageTab, "id">>> = {
    shelves: {
      label: t("settings_card_shelves_title"),
      icon: <BookmarkIcon />,
      content: () => <ShelvesTab />,
    },
    profiles: {
      label: t("settings_card_profiles_title"),
      icon: <PersonIcon />,
      content: () => <ProfilesTab />,
    },
    alerts: {
      label: t("settings_card_alerts_title"),
      icon: <ShIcon name="bell" />,
      content: () => <AlertsTab />,
    },
    integrations: {
      label: t("settings_card_integrations_title"),
      icon: <PuzzleIcon />,
      content: () => <IntegrationsTab />,
    },
    bindings: {
      label: t("settings_card_bindings_title"),
      icon: <GamepadIcon />,
      content: () => <BindingsTab />,
    },
    backup: {
      label: t("settings_card_backup_title"),
      icon: <SaveIcon />,
      content: () => <BackupTab />,
    },
    suggestions: {
      label: t("settings_card_suggestions_title"),
      icon: <SparkleIcon />,
      content: () => <SuggestionsTab />,
    },
    statistics: {
      label: t("settings_card_statistics_title"),
      icon: <SlidersIcon />,
      content: () => <StatisticsTab />,
    },
    advanced: {
      label: t("settings_card_advanced_title"),
      icon: <ToolsIcon />,
      content: () => <AdvancedTab />,
    },
    developer: {
      label: t("settings_card_developer_title"),
      icon: <GearIcon />,
      content: () => <DeveloperTab />,
    },
  };
  const drawn = settingsTabs(doc);
  const tabOf = (id: string): PageTab[] => {
    const tab = { id, ...(all[id] as Omit<PageTab, "id">) };
    if (drawn.includes(id)) return [tab];
    const lines = told(id);
    return lines.length > 0 ? [{ ...tab, content: () => <ToldTab lines={lines} /> }] : [];
  };
  return (
    <PageFrame
      title={t("settings_page_title")}
      current="settings"
      initial={initial}
      tabs={SETTINGS_TABS.flatMap(tabOf)}
      search={search}
    />
  );
}
