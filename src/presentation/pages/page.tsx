// What both full pages share: opening them, the frame with the header and the tabs, the sections
// that keep their open state, and a switch bound to a preference.
import {
  focusElement,
  type ShHeaderAction,
  ShFocusable,
  ShKeptSection,
  ShPageShell,
  ShPillTabs,
  ShToggleRow,
  useSh,
} from "@shelveslabs/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { isUpdatePending } from "../../panel/notice";
import { hostPageOpener } from "../host-page";
import { DocsIcon, DownloadIcon, GearIcon } from "../icons";
import { type Screen, useKeptOpen, useReading, useScreen, useTexts } from "../screen";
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
import { levelDraws } from "../../settings/controls";
import { groupTarget, isPrefTarget, prefTarget, tabOf, tabTarget } from "./targets";

type Doc = Record<string, unknown>;

export const SETTINGS_PATH = "/deck-shelves/settings";
export const DOCS_PATH = "/deck-shelves/about";
export const REWIND_PATH = "/deck-shelves/rewind";

export type PageName = "settings" | "docs" | "rewind";

/** What the recap's page is opened on for the developer's preview, in place of a year. */
export const PREVIEW = "preview";

const PATHS: Readonly<Record<PageName, string>> = {
  settings: SETTINGS_PATH,
  docs: DOCS_PATH,
  rewind: REWIND_PATH,
};

/** Opens the pages through the Pages port: the settings page on a tab and the recap on a year,
 *  each taken once. */
export interface PageOpener {
  open(page: PageName, tab?: string): void;
  back(): void;
  /** The tab asked for, taken once. */
  takeTab(): string | undefined;
  /** The recap's year asked for, or its preview, taken once. */
  takeYear(): number | typeof PREVIEW | undefined;
}

export function pageOpener(pages: { open(path: string): void; back(): void }): PageOpener {
  const pending: Partial<Record<PageName, string>> = {};
  const take = (page: PageName) => {
    const asked = pending[page];
    delete pending[page];
    return asked;
  };
  return {
    open(page, tab) {
      pending[page] = tab;
      pages.open(PATHS[page]);
    },
    back: () => pages.back(),
    takeTab: () => take("settings"),
    takeYear() {
      const asked = take("rewind");
      if (asked === PREVIEW) return PREVIEW;
      const year = Number(asked);
      return Number.isSafeInteger(year) ? year : undefined;
    },
  };
}

export function openSettings(screen: Screen, tab?: string) {
  screen.facade.logger.debug("screens: the settings opened", { tab });
  screen.edition.pages?.open("settings", tab);
}

/** The shown document; nothing until it is read. */
export function useDoc(): Doc | undefined {
  const { facade } = useScreen();
  return useReading(facade.document) as Doc | undefined;
}

/** Whether the document's interface level draws a control of the pages. */
export const usePageDraws = (id: string) => levelDraws(useDoc() ?? {}, "pages", id);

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

// The field in the header, between the title and the round buttons, so the header keeps the
// height of a page without it: a pick shows the target's tab, then opens its way.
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

const searchStrip = (
  search: PageSearch | undefined,
  show: (tab: string) => void,
  seek: (seek: Seek | undefined) => void,
) => (search ? <PageSearchField search={search} show={show} seek={seek} /> : null);

function PageTabs(p: { tabs: readonly PageTab[]; shown?: string; show: (tab: string) => void }) {
  return (
    <ShPillTabs
      tabs={p.tabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon }))}
      active={p.shown ?? ""}
      onChange={p.show}
      bumperMarks
    />
  );
}

const SELECTED_TAB = '.sh-page__tabs [aria-selected="true"]';

// The page opens with the focus on its tab, which the controller reaches from the header and the
// content alike.
function useTabFocus() {
  const { ui } = useSh();
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    focusElement(ui, page.current?.querySelector(SELECTED_TAB));
  }, []);
  return page;
}

// Another tab shows from its top, unless a search pick is taking it to a target, and the focus
// that left with the old tab's content comes back to the tab strip.
function startTab(ui: Screen["ui"], root: HTMLElement, seek: Seek | undefined) {
  const body = root.querySelector(".sh-page__body");
  if (body && !seek) body.scrollTop = 0;
  if (!root.contains(root.ownerDocument.activeElement))
    focusElement(ui, root.querySelector(SELECTED_TAB));
}

function useTabStart(page: { readonly current: HTMLElement | null }, shown?: string, seek?: Seek) {
  const { ui } = useSh();
  const first = useRef(true);
  useEffect(() => {
    const root = page.current;
    if (root && !first.current) startTab(ui, root, seek);
    first.current = false;
  }, [shown]);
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
  const back = () => pages?.back();
  const shown = p.tabs.find((tab) => tab.id === active) ?? p.tabs[0];
  const [seek, setSeek] = useState<Seek>();
  useSeekEnd(seek);
  const page = useTabFocus();
  useTabStart(page, shown?.id, seek);
  return (
    <ShFocusable className="ds-page" elementRef={page} onCancel={back}>
      <ShPageShell
        title={p.title}
        onBack={back}
        backLabel={t("setup_back")}
        actions={actions}
        headerExtra={searchStrip(p.search, setActive, setSeek)}
        tabs={<PageTabs tabs={p.tabs} shown={shown?.id} show={setActive} />}
      >
        <SeekContext.Provider value={seek}>
          <Target id={tabTarget(shown?.id ?? "")}>{shown?.content()}</Target>
        </SeekContext.Provider>
      </ShPageShell>
    </ShFocusable>
  );
}

interface PageSectionProps {
  id: string;
  title: string;
  icon?: ReactNode;
  count?: number;
  initialOpen?: boolean;
  after?: ReactNode;
  children: ReactNode;
}

/** A section whose open state is kept by id with the panel's, where its interface level draws
 *  it. */
export function PageSection(p: PageSectionProps) {
  return usePageDraws(groupTarget(p.id)) ? <KeptSection {...p} /> : null;
}

function KeptSection(p: PageSectionProps) {
  const { sections } = useScreen();
  // Until the user chooses, the section opens as its count was when it was first drawn.
  const [byDefault] = useState(() => p.initialOpen ?? (p.count ?? 0) > 0);
  const open = useKeptOpen(sections, p.id, byDefault);
  useOpenedBySeek(groupTarget(p.id), open, () => sections.keep(p.id, true));
  return (
    <Target id={groupTarget(p.id)}>
      <ShKeptSection
        id={p.id}
        memory={sections}
        defaultOpen={byDefault}
        variant="box"
        icon={p.icon}
        title={p.title}
        count={p.count ? p.count : undefined}
        countOnlyClosed
        after={p.after}
      >
        {p.children}
      </ShKeptSection>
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
  /** The library's own row even where the client lends its switch. */
  own?: boolean;
}) {
  const { facade } = useScreen();
  const doc = useDoc() ?? {};
  if (!levelDraws(doc, "pages", p.field)) return null;
  const value = doc[p.field];
  const row = (
    <ShToggleRow
      own={p.own}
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
