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
import {
  type Found,
  SearchField,
  type Seek,
  SeekContext,
  seekTo,
  Target,
  useOpenedBySeek,
  useSeekEnd,
} from "../search-field";
import type { Hit, SearchIndex } from "../../search/search";
import { groupTarget, isPrefTarget, prefTarget, tabOf, tabTarget } from "./targets";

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

/** The page's search: its scope's index and how each hit shows. */
export interface PageSearch {
  readonly index: SearchIndex;
  readonly placeholder: string;
  found(hit: Hit): Found;
}

// The field between the header and the tabs: a pick shows the target's tab, then opens its way.
function PageSearchField(p: {
  search: PageSearch;
  show: (tab: string) => void;
  seek: (seek: Seek | undefined) => void;
}) {
  const t = useTexts();
  const pick = ({ seek }: Found) => {
    const tab = seek && tabOf({ id: seek.target, path: seek.path });
    if (!seek || !tab) return;
    p.show(tab);
    p.seek(seekTo(seek, () => p.seek(undefined)));
  };
  return (
    <SearchField
      index={p.search.index}
      placeholder={p.search.placeholder}
      t={t}
      found={p.search.found}
      onPick={pick}
    />
  );
}

function PageTabs(p: {
  tabs: readonly PageTab[];
  shown?: string;
  search?: PageSearch;
  show: (tab: string) => void;
  seek: (seek: Seek | undefined) => void;
}) {
  return (
    <>
      {p.search ? <PageSearchField search={p.search} show={p.show} seek={p.seek} /> : null}
      <ShPillTabs
        tabs={p.tabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon }))}
        active={p.shown ?? ""}
        onChange={p.show}
        bumperMarks
      />
    </>
  );
}

export function PageFrame(p: {
  title: string;
  current: PageName;
  tabs: readonly PageTab[];
  initial?: string;
  search?: PageSearch;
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
  const version = useReading(facade.version);
  const back = () => pages?.back();
  const shown = p.tabs.find((tab) => tab.id === active) ?? p.tabs[0];
  const [seek, setSeek] = useState<Seek>();
  useSeekEnd(seek);
  return (
    <ShFocusable className="ds-page" onCancel={back}>
      <ShPageShell
        title={p.title}
        onBack={back}
        backLabel={t("setup_back")}
        actions={actions}
        tabs={
          <PageTabs
            tabs={p.tabs}
            shown={shown?.id}
            search={p.search}
            show={setActive}
            seek={setSeek}
          />
        }
      >
        <SeekContext.Provider value={seek}>
          <Target id={tabTarget(shown?.id ?? "")}>{shown?.content()}</Target>
        </SeekContext.Provider>
        <div className="ds-version-line">
          {t("about_version")}: {version}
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
  const toggle = (next: boolean) => {
    setOpen(next);
    sections.keep(p.id, next);
  };
  useOpenedBySeek(groupTarget(p.id), open, () => toggle(true));
  return (
    <Target id={groupTarget(p.id)}>
      <ShCollapsible
        variant="box"
        icon={p.icon}
        title={p.title}
        count={p.count ? p.count : undefined}
        after={p.after}
        open={open}
        onToggle={toggle}
      >
        {p.children}
      </ShCollapsible>
    </Target>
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
  const row = (
    <ShToggleRow
      label={p.label}
      description={p.description}
      checked={value === undefined ? p.absent === true : value === true}
      disabled={p.disabled}
      onChange={(next) => void facade.preferences.set(p.field, next)}
    />
  );
  return isPrefTarget(p.field) ? <Target id={prefTarget(p.field)}>{row}</Target> : row;
}

export function Hint({ children }: { children: ReactNode }) {
  return <div className="ds-page-hint">{children}</div>;
}
