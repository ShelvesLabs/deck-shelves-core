// The settings page: nine tabs, which the light, advanced and developer modes and the plugins'
// registrations show or leave out.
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
import { useScreen, useTexts } from "../screen";
import { AdvancedTab } from "./advanced";
import { BackupTab } from "./backup";
import { BindingsTab } from "./bindings";
import { DeveloperTab } from "./developer";
import { hasPluginRegistrations, IntegrationsTab, useRegistrations } from "./integrations";
import { PageFrame, type PageTab, useDoc } from "./page";
import { ProfilesTab } from "./profiles";
import { ShelvesTab } from "./shelves";
import { StatisticsTab } from "./statistics";
import { SuggestionsTab } from "./suggestions";

type Doc = Record<string, unknown>;

/** The tabs a document's modes show, in their order. */
export function settingsTabs(doc: Doc, plugins: boolean): string[] {
  const light = doc.lightModeEnabled === true;
  const advanced = doc.advancedModeEnabled === true;
  return [
    "shelves",
    "profiles",
    ...(advanced || (plugins && !light) ? ["integrations"] : []),
    ...(light ? [] : ["bindings"]),
    "backup",
    ...(light ? [] : ["suggestions", "statistics"]),
    ...(advanced ? ["advanced"] : []),
    ...(advanced && doc.devModeEnabled === true ? ["developer"] : []),
  ];
}

export function SettingsPage({ initial }: { initial?: string }) {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc();
  useRegistrations(facade);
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
  const ids = settingsTabs(doc, hasPluginRegistrations(facade));
  const light = doc.lightModeEnabled === true;
  const first = initial === "suggestions" && light ? "shelves" : initial;
  return (
    <PageFrame
      title={t("settings_page_title")}
      current="settings"
      initial={first}
      tabs={ids.map((id) => ({ id, ...(all[id] as Omit<PageTab, "id">) }))}
    />
  );
}
