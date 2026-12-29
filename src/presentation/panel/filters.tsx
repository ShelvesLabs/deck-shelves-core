// The Saved filters and Saved smart filters sections: a toolbar with the new entry, then each filter
// with its summary and its menu.
import { ShButton, ShButtonSet, type ShMenuAction } from "@shelveslabs/ui";
import type { SavedFilterList } from "../../shelves/saved-filters";
import { addAlertEntry, AlertBell, alertsGoing } from "../alerts/entries";
import { confirmAction, openRename } from "../dialogs";
import { createShelfFrom, editFilter, openFilterDetails } from "../filters/filter-details";
import { shareEntry } from "../sharing/share-dialog";
import { useFilterSummary } from "../filters/summary";
import { AddIcon, BookmarkIcon } from "../icons";
import { type Screen, useScreen } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { RowMenu } from "./lists";
import { InUse } from "../in-use";
import { Section, usePanelView } from "./rows";
import { sectionTarget } from "./targets";

type Doc = Record<string, unknown>;
type Entry = Doc & { readonly id: string; readonly name?: string };

/** What the alerts add to a filter's menu, after its own entries and before Share. */
export type FilterMenuMore = (list: SavedFilterList, filter: Entry) => readonly ShMenuAction[];

const TEXTS = {
  savedFilters: {
    id: "saved_filters",
    title: "saved_filters_section",
    add: "filter_new",
    rename: "saved_filter_rename",
    remove: "saved_filter_delete",
  },
  savedSmartFilters: {
    id: "saved_smart_filters",
    title: "saved_smart_filters_section",
    add: "filter_new_smart",
    rename: "saved_smart_filter_rename",
    remove: "saved_smart_filter_delete",
  },
} as const;

function renamed(screen: Screen, list: SavedFilterList, f: Entry) {
  const t = screen.texts.current();
  const label = t(TEXTS[list].rename);
  openRename(screen, label, String(f.name ?? ""), (name) =>
    screen.facade.savedFilters.rename(list, f.id, name).then((done) => {
      if (done) toast(screen, "success", t("toast_filter_renamed"), "filters");
    }),
  );
}

function deleted(screen: Screen, list: SavedFilterList, f: Entry) {
  const t = screen.texts.current();
  void screen.facade.savedFilters.remove(list, f.id).then((done) => {
    if (done)
      toast(
        screen,
        list === "savedSmartFilters" ? "reset" : "delete",
        t("toast_filter_deleted"),
        "filters",
      );
  });
}

// A filter alerts follow asks first, saying how many go with it.
function removed(screen: Screen, list: SavedFilterList, f: Entry) {
  const going = alertsGoing(screen, list, f.id);
  if (!going) return deleted(screen, list, f);
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t(TEXTS[list].remove),
    body: `${String(f.name ?? "")}: ${going}`,
    okText: t(TEXTS[list].remove),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: () => deleted(screen, list, f),
  });
}

function duplicated(screen: Screen, list: SavedFilterList, f: Entry) {
  const t = screen.texts.current();
  void screen.facade.savedFilters.duplicate(list, f.id, t("copy_suffix")).then((copy) => {
    if (copy) toast(screen, "success", t("toast_filter_saved"), "filters");
  });
}

/** Edit, Preview, Create shelf, Duplicate, Rename, Delete and Add alert, then what others add,
 *  then Share. */
export function filterMenu(
  screen: Screen,
  t: Translate,
  list: SavedFilterList,
  f: Entry,
  more: FilterMenuMore = () => [],
): ShMenuAction[] {
  return [
    { id: "edit", label: t("filter_edit"), onSelect: () => editFilter(screen, list, f) },
    {
      id: "preview",
      label: t("filter_preview"),
      onSelect: () => openFilterDetails(screen, list, f),
    },
    {
      id: "shelf",
      label: t("filter_create_shelf"),
      onSelect: () => createShelfFrom(screen, list, f),
    },
    { id: "duplicate", label: t("filter_duplicate"), onSelect: () => duplicated(screen, list, f) },
    { id: "rename", label: t(TEXTS[list].rename), onSelect: () => renamed(screen, list, f) },
    { id: "delete", label: t(TEXTS[list].remove), onSelect: () => removed(screen, list, f) },
    addAlertEntry(screen, t, list, f.id),
    ...more(list, f),
    shareEntry(screen, t, { kind: list, id: f.id }),
  ];
}

function FilterRows(p: {
  list: SavedFilterList;
  entries: readonly Entry[];
  more?: FilterMenuMore;
}) {
  const screen = useScreen();
  const { t, doc } = usePanelView();
  const summary = useFilterSummary();
  const smart = p.list === "savedSmartFilters";
  return p.entries.map((f) => (
    <div key={f.id} className="ds-nameplate ds-saved-row">
      <span className="ds-nameplate__name">
        {f.name}
        <span className="ds-nameplate__summary">{summary(f, smart)}</span>
      </span>
      <AlertBell doc={doc} list={p.list} id={f.id} label={t("alert_bell")} />
      <RowMenu title={t("actions")} actions={filterMenu(screen, t, p.list, f, p.more)} />
    </div>
  ));
}

/** The filters by name, where the section waits for a higher level. */
export function FilterNames({ list }: { list: SavedFilterList }) {
  const { t, doc } = usePanelView();
  const entries = Array.isArray(doc[list]) ? (doc[list] as Entry[]) : [];
  const { id, title } = TEXTS[list];
  if (entries.length === 0) return null;
  return (
    <InUse
      id={sectionTarget(id)}
      label={t(title)}
      value={entries.map((f) => String(f.name ?? "")).join(", ")}
    />
  );
}

/** The section, drawn only once the list holds a filter: the first one is saved from a shelf
 *  editor's filter. */
export function SavedFilters({ list, more }: { list: SavedFilterList; more?: FilterMenuMore }) {
  const screen = useScreen();
  const { t, doc, shows } = usePanelView();
  const entries = Array.isArray(doc[list]) ? (doc[list] as Entry[]) : [];
  const texts = TEXTS[list];
  if (entries.length === 0) return null;
  if (!shows(sectionTarget(texts.id))) return <FilterNames list={list} />;
  return (
    <Section id={texts.id} icon={<BookmarkIcon />} title={t(texts.title)} count={entries.length}>
      <ShButtonSet fill>
        <ShButton
          shape="square"
          icon={<AddIcon />}
          ariaLabel={t(texts.add)}
          okLabel={t(texts.add)}
          onActivate={() => editFilter(screen, list)}
        />
      </ShButtonSet>
      <FilterRows list={list} entries={entries} more={more} />
    </Section>
  );
}
