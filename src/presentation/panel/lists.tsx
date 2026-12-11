// The panel's lists: the shelves (or the unified list), the smart shelves and the saved filters,
// each row with its menu, and the toolbars above them.
import {
  ShActionMenu,
  ShButton,
  ShButtonSet,
  ShContextBridge,
  type ShContextValue,
  type ShMenuAction,
  ShReorderList,
  type ShReorderTexts,
  ShSliderRow,
  useSh,
} from "@shelveslabs/ui";
import { type ReactNode, useContext, useMemo } from "react";
import { unifiedShelfIds } from "../../shelves/commands";
import type { SavedFilterList } from "../../shelves/saved-filters";
import { confirmAction, confirmDelete, openImportChoices, openRename } from "../dialogs";
import type { ImportChoice, ResetScope } from "../dialogs";
import { type HandlerEntry, openExport, openImport, openSnapshotPreview } from "../files";
import { confirmReset } from "../dialogs";
import {
  AddIcon,
  BookmarkIcon,
  ExportIcon,
  EyeClosedIcon,
  EyeOpenIcon,
  ImportIcon,
  MoreDotsIcon,
  OnlineIcon,
  ResetIcon,
  SparkleIcon,
  StackIcon,
} from "../icons";
import { type Screen, useScreen } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { openCreate, openEditor } from "../editor/open";
import { SmartFirstRunNotice } from "./notices";
import { isOnlineSource } from "../../settings/sources";
import { Target } from "../search-field";
import { Note, PanelContext, Section, Toggle, usePanelView } from "./rows";
import { entityTarget } from "./targets";

type Doc = Record<string, unknown>;
type Row = Doc & { readonly id: string; readonly title?: string; readonly hidden?: boolean };

const rowsOf = (doc: Doc, list: "shelves" | "smartShelves"): Row[] =>
  Array.isArray(doc[list]) ? (doc[list] as Row[]) : [];

// A shelf whose order or content a refresh draws again.
function refreshable(shelf: Row): boolean {
  const source = shelf.source as Doc | undefined;
  if (source?.type === "smart" || shelf.sort === "random") return true;
  return source?.type === "filter" && (source.filter as Doc | undefined)?.sort === "random";
}

export const reorderTexts = (t: Translate): ShReorderTexts => ({
  grab: t("reorder_label"),
  drop: t("reorder_save_order"),
  cancel: t("cancel"),
  up: t("move_up"),
  down: t("move_down"),
});

export function Nameplate(p: {
  name: ReactNode;
  hidden?: boolean;
  online?: boolean;
  before?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <span className={p.hidden ? "ds-nameplate ds-nameplate--hidden" : "ds-nameplate"}>
      {p.online ? (
        <span className="ds-nameplate__mark">
          <OnlineIcon size={14} />
        </span>
      ) : null}
      {p.before}
      <span className="ds-nameplate__mark">{p.hidden ? <EyeClosedIcon /> : <EyeOpenIcon />}</span>
      <span className="ds-nameplate__name">{p.name}</span>
      {p.after}
    </span>
  );
}

/** The ⋯ button at the end of a row, opening its menu. */
// The client's menu opens behind the column beside the panel, so the column closes first.
function closingFirst(sh: ShContextValue, close: (() => void) | undefined): ShContextValue {
  const choice = sh.ui.choice;
  const openMenu = choice?.openMenu;
  if (!close || !openMenu) return sh;
  const opening = (menu: unknown, target?: unknown) => {
    close();
    return openMenu(menu, target);
  };
  return { ...sh, ui: { ...sh.ui, choice: { ...choice, openMenu: opening } } };
}

export function RowMenu(p: { title: string; actions: readonly ShMenuAction[] }) {
  const { t } = usePanelView();
  const sh = useSh();
  const column = useContext(PanelContext).column;
  const context = useMemo(() => closingFirst(sh, column?.close), [sh, column]);
  return (
    <ShContextBridge value={context}>
      <ShActionMenu
        label={t("actions")}
        icon={<MoreDotsIcon />}
        menuTitle={p.title}
        actions={p.actions}
        closeLabel={t("cancel")}
      />
    </ShContextBridge>
  );
}

interface Place {
  readonly index: number;
  readonly count: number;
  move(direction: -1 | 1): void;
}

function moves(t: Translate, place: Place, group?: string): ShMenuAction[] {
  return [
    {
      id: "up",
      label: t("move_up"),
      group,
      disabled: place.index <= 0,
      onSelect: () => place.move(-1),
    },
    {
      id: "down",
      label: t("move_down"),
      group,
      disabled: place.index >= place.count - 1,
      onSelect: () => place.move(1),
    },
  ];
}

function shelfMenu(screen: Screen, t: Translate, shelf: Row, others: readonly Row[], place: Place) {
  const { facade } = screen;
  const online = isOnlineSource(shelf.source);
  const compose = (target: Row) =>
    confirmAction(screen, {
      title: t("compose_with_confirm_title"),
      body: t("compose_with_confirm_body", { source: shelf.title, target: target.title }),
      okText: t("compose_with"),
      cancelText: t("cancel"),
      onConfirm: () =>
        void facade.commands.compose(shelf.id, target.id).then((done) => {
          if (done) toast(screen, "success", t("toast_shelf_composed"), "shelves");
        }),
    });
  const actions: ShMenuAction[] = [
    { id: "edit", label: t("edit_shelf"), onSelect: () => openEditor(screen, shelf, false) },
  ];
  if (others.length > 0)
    actions.push({
      id: "compose",
      label: t("compose_with"),
      actions: others.map((target) => ({
        id: `compose-${target.id}`,
        label: target.title ?? "",
        onSelect: () => compose(target),
      })),
    });
  actions.push(...moves(t, place, "move"), {
    id: "hide",
    label: t(shelf.hidden ? "show_shelf" : "hide_shelf"),
    group: "state",
    onSelect: () => void facade.commands.toggleHidden(shelf.id),
  });
  if (online || refreshable(shelf))
    actions.push({
      id: "refresh",
      label: t(online ? "refresh_cache" : "refresh"),
      group: "state",
      onSelect: () => facade.refreshShelf(shelf.id),
    });
  actions.push(
    {
      id: "duplicate",
      label: t("duplicate_shelf"),
      group: "copy",
      onSelect: () =>
        void facade.commands.duplicate(shelf.id, t("copy_suffix")).then((copy) => {
          if (copy) toast(screen, "success", t("toast_shelf_duplicated"), "shelves");
        }),
    },
    {
      id: "delete",
      label: t("delete_shelf"),
      group: "copy",
      onSelect: () =>
        confirmDelete(screen, shelf.title ?? "", () => facade.commands.remove(shelf.id)),
    },
  );
  return actions;
}

function smartMenu(screen: Screen, t: Translate, shelf: Row, place: Place): ShMenuAction[] {
  const { facade } = screen;
  return [
    { id: "edit", label: t("edit_shelf"), onSelect: () => openEditor(screen, shelf, true) },
    {
      id: "hide",
      label: t(shelf.hidden ? "show_shelf" : "hide_shelf"),
      onSelect: () => void facade.commands.toggleHidden(shelf.id),
    },
    ...moves(t, place),
    {
      id: "delete",
      label: t("delete_shelf"),
      onSelect: () =>
        confirmDelete(screen, shelf.title ?? "", () => facade.commands.remove(shelf.id)),
    },
  ];
}

function menuTitle(t: Translate, shelf: Row): string {
  return shelf.title?.trim() || t("actions");
}

type Kind = "shelf" | "smart";

function ShelfList(p: { kind: Kind | "unified" }) {
  const screen = useScreen();
  const { facade, t, doc } = usePanelView();
  const shelves = rowsOf(doc, "shelves");
  const smart = rowsOf(doc, "smartShelves");
  const kindOf = new Map<string, Kind>([
    ...shelves.map((s) => [s.id, "shelf"] as const),
    ...smart.map((s) => [s.id, "smart"] as const),
  ]);
  const byId = new Map([...shelves, ...smart].map((s) => [s.id, s] as const));
  const items =
    p.kind === "unified"
      ? unifiedShelfIds(doc).flatMap((id) => byId.get(id) ?? [])
      : p.kind === "smart"
        ? smart
        : shelves;
  const ids = items.map((s) => s.id);
  const reorder = (next: string[]) => {
    if (p.kind === "unified") void facade.preferences.setUnifiedOrder(next);
    else if (p.kind === "smart") void facade.commands.reorderSmart(next);
    else void facade.commands.reorder(next);
  };
  const placeOf = (shelf: Row): Place => ({
    index: ids.indexOf(shelf.id),
    count: ids.length,
    move(direction) {
      if (p.kind === "shelf") return void facade.commands.move(shelf.id, direction);
      if (p.kind === "smart") return void facade.commands.moveSmart(shelf.id, direction);
      const from = ids.indexOf(shelf.id);
      const to = from + direction;
      if (to < 0 || to >= ids.length) return;
      const next = [...ids];
      next[from] = ids[to] as string;
      next[to] = shelf.id;
      reorder(next);
    },
  });
  if (items.length === 0)
    return <Note>{t(p.kind === "smart" ? "smart_no_shelves" : "no_shelves")}</Note>;
  return (
    <ShReorderList<Row>
      items={items}
      getId={(s) => s.id}
      renderLabel={(s) => (
        <Target id={entityTarget(kindOf.get(s.id) ?? "shelf", s.id)}>
          <Nameplate name={s.title} hidden={s.hidden === true} online={isOnlineSource(s.source)} />
        </Target>
      )}
      renderActions={(s) => (
        <RowMenu
          title={menuTitle(t, s)}
          actions={
            kindOf.get(s.id) === "smart"
              ? smartMenu(screen, t, s, placeOf(s))
              : shelfMenu(
                  screen,
                  t,
                  s,
                  shelves.filter((o) => o.id !== s.id),
                  placeOf(s),
                )
          }
        />
      )}
      onReorder={reorder}
      texts={reorderTexts(t)}
      pointer
    />
  );
}

function ToolButton(p: { icon: ReactNode; label: string; onActivate?: () => void }) {
  return (
    <ShButton
      shape="square"
      icon={p.icon}
      ariaLabel={p.label}
      okLabel={p.label}
      disabled={!p.onActivate}
      onActivate={p.onActivate ?? (() => {})}
    />
  );
}

/** The import types plugins registered for a list: one shows as itself, more as one button. */
interface ImportType {
  readonly id: string;
  readonly displayName?: string;
  readonly label?: string;
  readonly target?: string;
  readonly icon?: unknown;
  readonly importer?: () => unknown;
  readonly runImport?: () => unknown;
}

// The importer's text through the handler of the same id, as a snapshot to preview.
async function importedText(screen: Screen, type: ImportType, handler: HandlerEntry) {
  const text = await Promise.resolve()
    .then(() => type.importer?.())
    .catch(() => undefined);
  return typeof text === "string" ? screen.facade.files.previewThrough(handler, text) : undefined;
}

/** An import type with an importer, beside an import handler of its id, previews that handler's
 *  snapshot of the importer's text; any other runs its own import. */
function runImportType(screen: Screen, type: ImportType): void {
  const handler = type.importer
    ? screen.facade.registrations.find<HandlerEntry>("importHandler", type.id)?.descriptor
    : undefined;
  if (!handler) {
    void Promise.resolve(type.runImport?.()).catch(() => {});
    return;
  }
  void importedText(screen, type, handler).then((found) =>
    openSnapshotPreview(screen, handler.displayName, found),
  );
}

function ImportTypes({ target }: { target: "shelves" | "smart_shelves" }) {
  const screen = useScreen();
  const { facade, t } = usePanelView();
  const types = facade.registrations
    .list<ImportType>("importType")
    .filter((d) => (d.target ?? "shelves") === target);
  const choices: ImportChoice[] = types.map((d) => {
    const key = `integration_${d.id}`;
    const named = t(key);
    return {
      id: d.id,
      label: named !== key ? named : d.displayName || d.label || d.id,
      icon: (d.icon as ReactNode) ?? <ImportIcon />,
      run: () => runImportType(screen, d),
    };
  });
  if (choices.length === 0) return null;
  if (choices.length === 1) {
    const [only] = choices as [ImportChoice];
    return <ToolButton icon={only.icon} label={only.label} onActivate={only.run} />;
  }
  return (
    <ToolButton
      icon={<MoreDotsIcon />}
      label={t("import_more_options")}
      onActivate={() => openImportChoices(screen, t("import_more_options"), choices)}
    />
  );
}

function ListToolbar(p: { smart?: boolean; scope: ResetScope }) {
  const screen = useScreen();
  const { t } = usePanelView();
  const [add, imp, exp, reset] = p.smart
    ? ["smart_add_shelf", "import_smart_shelves", "export_smart_shelves", "reset_smart_shelves"]
    : ["add_shelf", "import_shelves", "export_shelves", "reset_shelves"];
  return (
    <ShButtonSet fill>
      <ToolButton
        icon={<AddIcon />}
        label={t(add as string)}
        onActivate={() => openCreate(screen, p.smart ? "smart" : "standard")}
      />
      <ToolButton
        icon={<ImportIcon />}
        label={t(imp as string)}
        onActivate={() => openImport(screen, p.smart ? "smart" : "shelves")}
      />
      <ToolButton
        icon={<ExportIcon />}
        label={t(exp as string)}
        onActivate={() => openExport(screen, p.smart ? "smart" : "shelves")}
      />
      <ImportTypes target={p.smart ? "smart_shelves" : "shelves"} />
      <ToolButton
        icon={<ResetIcon />}
        label={t(reset as string)}
        onActivate={() => confirmReset(screen, p.scope)}
      />
    </ShButtonSet>
  );
}

export function Shelves() {
  const { t, doc } = usePanelView();
  const shown = rowsOf(doc, "shelves").filter((s) => s.enabled && !s.hidden).length;
  return (
    <Section
      id="shelves"
      icon={<StackIcon />}
      title={t("shelves_section")}
      count={shown}
      initialOpen
    >
      <ListToolbar scope="shelves" />
      <ShelfList kind={doc.unifiedListEnabled === true ? "unified" : "shelf"} />
    </Section>
  );
}

export function SmartShelves() {
  const screen = useScreen();
  const { t, doc, light } = usePanelView();
  const enabled = doc.smartShelvesEnabled === true;
  const surprise = doc.smartSurpriseMe === true;
  const smart = rowsOf(doc, "smartShelves");
  const count = typeof doc.smartSurpriseMeCount === "number" ? doc.smartSurpriseMeCount : 0;
  const view = usePanelView();
  return (
    <Section
      id="smart"
      icon={<SparkleIcon />}
      title={t("smart_section_header")}
      count={enabled ? smart.filter((s) => !s.hidden).length : 0}
    >
      <Toggle field="smartShelvesEnabled" label={t("smart_shelves_enabled")} failedOff />
      {enabled && !light ? (
        <>
          <Toggle
            field="smartShelvesAtBottom"
            label={t("smart_shelves_at_bottom")}
            failedOff
            indent={1}
          />
          <Toggle field="smartSurpriseMe" label={t("smart_surprise_me")} failedOff indent={1} />
        </>
      ) : null}
      {enabled && surprise ? (
        <>
          <ShSliderRow
            label={t("smart_surprise_count")}
            value={count}
            min={0}
            max={5}
            step={1}
            indent={1}
            onChange={(v) => view.set("smartSurpriseMeCount", v)}
          />
          {count ? null : <Note center>{t("smart_surprise_count_auto")}</Note>}
        </>
      ) : null}
      {enabled && !surprise && smart.length === 0 ? (
        <SmartFirstRunNotice onAdd={() => openCreate(screen, "smart")} />
      ) : null}
      {enabled && !surprise && smart.length > 0 ? (
        <>
          <ListToolbar smart scope="smart" />
          <ShelfList kind="smart" />
        </>
      ) : null}
    </Section>
  );
}

function SavedFilterRows({ list }: { list: SavedFilterList }) {
  const screen = useScreen();
  const { facade, t, doc } = usePanelView();
  const entries = Array.isArray(doc[list]) ? (doc[list] as { id: string; name: string }[]) : [];
  const smart = list === "savedSmartFilters";
  return entries.map((f) => (
    <div key={f.id} className="ds-nameplate">
      <span className="ds-nameplate__name">{f.name}</span>
      <RowMenu
        title={t("actions")}
        actions={[
          {
            id: "rename",
            label: t(smart ? "saved_smart_filter_rename" : "saved_filter_rename"),
            onSelect: () =>
              openRename(
                screen,
                t(smart ? "saved_smart_filter_rename" : "saved_filter_rename"),
                f.name,
                (name) =>
                  facade.savedFilters.rename(list, f.id, name).then((done) => {
                    if (done) toast(screen, "success", t("toast_filter_renamed"), "filters");
                  }),
              ),
          },
          {
            id: "delete",
            label: t(smart ? "saved_smart_filter_delete" : "saved_filter_delete"),
            onSelect: () =>
              void facade.savedFilters.remove(list, f.id).then((done) => {
                if (done)
                  toast(screen, smart ? "reset" : "delete", t("toast_filter_deleted"), "filters");
              }),
          },
        ]}
      />
    </div>
  ));
}

export function SavedFilters({ list }: { list: SavedFilterList }) {
  const { t, doc } = usePanelView();
  const count = Array.isArray(doc[list]) ? (doc[list] as unknown[]).length : 0;
  const smart = list === "savedSmartFilters";
  return (
    <Section
      id={smart ? "saved_smart_filters" : "saved_filters"}
      icon={<BookmarkIcon />}
      title={t(smart ? "saved_smart_filters_section" : "saved_filters_section")}
      count={count}
    >
      <SavedFilterRows list={list} />
    </Section>
  );
}

/** Import, export and reset of everything, under the sections. */
export function BottomToolbar() {
  const screen = useScreen();
  const { t } = usePanelView();
  return (
    <ShButtonSet fill>
      <ToolButton
        icon={<ImportIcon />}
        label={t("import_settings")}
        onActivate={() => openImport(screen, "all")}
      />
      <ToolButton
        icon={<ExportIcon />}
        label={t("export_settings")}
        onActivate={() => openExport(screen, "all")}
      />
      <ToolButton
        icon={<ResetIcon />}
        label={t("reset_all_button")}
        onActivate={() => confirmReset(screen, "all")}
      />
    </ShButtonSet>
  );
}
