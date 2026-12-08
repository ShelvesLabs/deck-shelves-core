// What both full pages share: opening them, the frame with the header, the tabs and the version
// line, the sections that keep their open state, and a switch bound to a preference.
import {
  type ShHeaderAction,
  ShCollapsible,
  ShFocusable,
  ShPageShell,
  ShPillTabs,
  ShToggleRow,
} from "@shelveslabs/ui";
import { type ReactNode, useState } from "react";
import { isUpdatePending } from "../../panel/notice";
import { hostPageOpener } from "../host-page";
import { DocsIcon, DownloadIcon, GearIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";

type Doc = Record<string, unknown>;

export const SETTINGS_PATH = "/deck-shelves/settings";
export const DOCS_PATH = "/deck-shelves/about";

export type PageName = "settings" | "docs";

/** Opens the pages through the Pages port; the settings page on a tab, once. */
export interface PageOpener {
  open(page: PageName, tab?: string): void;
  back(): void;
  /** The tab asked for, taken once. */
  takeTab(): string | undefined;
}

export function pageOpener(pages: { open(path: string): void; back(): void }): PageOpener {
  let pending: string | undefined;
  return {
    open(page, tab) {
      if (page === "settings") pending = tab;
      pages.open(page === "settings" ? SETTINGS_PATH : DOCS_PATH);
    },
    back: () => pages.back(),
    takeTab() {
      const tab = pending;
      pending = undefined;
      return tab;
    },
  };
}

export const openSettings = (screen: Screen, tab?: string) =>
  screen.edition.pages?.open("settings", tab);

/** The shown document; nothing until it is read. */
export function useDoc(): Doc | undefined {
  const { facade } = useScreen();
  return useReading(facade.document) as Doc | undefined;
}

export interface PageTab {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly content: () => ReactNode;
}

export function PageFrame(p: {
  title: string;
  current: PageName;
  tabs: readonly PageTab[];
  initial?: string;
}) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const pages = screen.edition.pages;
  const [active, setActive] = useState(() =>
    p.tabs.some((tab) => tab.id === p.initial) ? (p.initial as string) : p.tabs[0]?.id,
  );
  const last = useReading({ current: facade.updates.last, subscribe: facade.updates.subscribe });
  const doc = useDoc();
  const download = hostPageOpener(facade.ports.hostPage, "updates");
  const actions: ShHeaderAction[] = [];
  if (download && last && isUpdatePending(last, doc) && last.latestVersion)
    actions.push({
      id: "update",
      icon: <DownloadIcon size={20} />,
      label: t("update_available", { version: last.latestVersion }),
      highlight: true,
      onActivate: download,
    });
  if (pages)
    actions.push(
      {
        id: "docs",
        icon: <DocsIcon size={20} />,
        label: t("about"),
        current: p.current === "docs",
        onActivate: () => pages.open("docs"),
      },
      {
        id: "settings",
        icon: <GearIcon size={20} />,
        label: t("settings_page_title"),
        current: p.current === "settings",
        onActivate: () => pages.open("settings"),
      },
    );
  const back = () => pages?.back();
  const shown = p.tabs.find((tab) => tab.id === active) ?? p.tabs[0];
  return (
    <ShFocusable className="ds-page" onCancel={back}>
      <ShPageShell
        title={p.title}
        onBack={back}
        backLabel={t("setup_back")}
        actions={actions}
        tabs={
          <ShPillTabs
            tabs={p.tabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon }))}
            active={shown?.id ?? ""}
            onChange={setActive}
            bumperMarks
          />
        }
      >
        {shown?.content()}
        <div className="ds-version-line">
          {t("about_version")}: {facade.pluginVersion}
        </div>
      </ShPageShell>
    </ShFocusable>
  );
}

/** A section whose open state is kept by id with the panel's. */
export function PageSection(p: {
  id: string;
  title: string;
  icon?: ReactNode;
  count?: number;
  initialOpen?: boolean;
  after?: ReactNode;
  children: ReactNode;
}) {
  const { sections } = useScreen();
  const [open, setOpen] = useState(() => sections.open(p.id) ?? p.initialOpen ?? false);
  return (
    <ShCollapsible
      variant="box"
      icon={p.icon}
      title={p.title}
      count={p.count ? p.count : undefined}
      after={p.after}
      open={open}
      onToggle={(next) => {
        setOpen(next);
        sections.keep(p.id, next);
      }}
    >
      {p.children}
    </ShCollapsible>
  );
}

/** A switch over one preference. */
export function PrefToggle(p: {
  field: string;
  label: string;
  description?: string;
  /** How an absent field reads. */
  absent?: boolean;
  disabled?: boolean;
}) {
  const { facade } = useScreen();
  const doc = useDoc() ?? {};
  const value = doc[p.field];
  return (
    <ShToggleRow
      label={p.label}
      description={p.description}
      checked={value === undefined ? p.absent === true : value === true}
      disabled={p.disabled}
      onChange={(next) => void facade.preferences.set(p.field, next)}
    />
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <div className="ds-page-hint">{children}</div>;
}
