// The Shelves tab: add a shelf, the unified list switch, and the shelves and smart shelves in two
// columns or in one list, each row with its type, its source and its buttons.
import {
  ShButton,
  ShButtonSet,
  ShColumns,
  ShFocusable,
  ShReorderList,
  ShSection,
  ShTag,
} from "@shelveslabs/ui";
import { unifiedShelfIds } from "../../shelves/commands";
import type { SettingsDocument } from "../../settings/model";
import { confirmDelete } from "../dialogs";
import { kindOf, openCreate, openEditor } from "../editor/open";
import { PencilIcon, PlusCircleIcon, TrashIcon } from "../icons";
import { reorderTexts } from "../panel/lists";
import { useScreen, useTexts } from "../screen";
import { PrefToggle, useDoc } from "./page";

type Doc = Record<string, unknown>;
type Row = Doc & { readonly id: string; readonly smart: boolean };

const list = (value: unknown) => (Array.isArray(value) ? (value as Doc[]) : []);

/** What a row's source is, in the developer's words 3.4.2 shows. */
export function sourceText(shelf: Doc, smart: boolean): string {
  if (smart) return `mode: ${shelf.mode ?? "—"}`;
  const s = shelf.source as Doc | undefined;
  if (!s) return "—";
  switch (s.type) {
    case "tab":
      return `tab: ${s.tab}`;
    case "collection":
      return `collection: ${s.collectionId}`;
    case "filter":
      return "filter";
    case "composite":
      return `composite: ${s.combine ?? "union"}`;
    default:
      return String(s.type ?? "—");
  }
}

function RowActions(p: {
  row: Row;
  ids: readonly string[];
  move: (id: string, dir: -1 | 1) => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const at = p.ids.indexOf(p.row.id);
  const { facade } = screen;
  const remove = () =>
    confirmDelete(screen, String(p.row.title || p.row.id), () => facade.commands.remove(p.row.id));
  return (
    <ShFocusable className="ds-row-buttons" flow="horizontal">
      {at > 0 ? (
        <ShButton
          shape="square"
          ariaLabel={t("settings_move_up")}
          onActivate={() => p.move(p.row.id, -1)}
        >
          ↑
        </ShButton>
      ) : null}
      {at < p.ids.length - 1 ? (
        <ShButton
          shape="square"
          ariaLabel={t("settings_move_down")}
          onActivate={() => p.move(p.row.id, 1)}
        >
          ↓
        </ShButton>
      ) : null}
      <ShButton
        shape="square"
        ariaLabel={t("settings_edit_action")}
        icon={<PencilIcon size={14} />}
        onActivate={() => openEditor(screen, p.row, { kind: kindOf(p.row.smart), mode: "edit" })}
      />
      <ShButton
        shape="square"
        ariaLabel={t("settings_delete_action")}
        icon={<TrashIcon size={14} />}
        onActivate={remove}
      />
    </ShFocusable>
  );
}

function Rows(p: {
  rows: readonly Row[];
  move: (id: string, dir: -1 | 1) => void;
  reorder: (ids: string[]) => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  if (p.rows.length === 0)
    return <div className="ds-page-empty">{t("settings_empty_shelves")}</div>;
  const ids = p.rows.map((r) => r.id);
  return (
    <ShReorderList<Row>
      items={p.rows}
      getId={(r) => r.id}
      renderLabel={(r) => (
        <span className="ds-shelf-line">
          <span className="ds-shelf-line__title">
            <span>{String(r.title || "—")}</span>
            <ShTag
              tone={r.smart ? "warning" : "info"}
              label={t(r.smart ? "shelf_type_smart" : "shelf_type_normal")}
            />
          </span>
          <span className="ds-shelf-line__source">{sourceText(r, r.smart)}</span>
        </span>
      )}
      renderActions={(r) => <RowActions row={r} ids={ids} move={p.move} />}
      grabButton="x"
      rowAction={(r) => openEditor(screen, r, { kind: kindOf(r.smart), mode: "edit" })}
      rowActionText={t("settings_edit_action")}
      onReorder={p.reorder}
      texts={reorderTexts(t)}
      pointer
    />
  );
}

export function ShelvesTab() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const doc = useDoc();
  if (!doc) return null;
  const shelves = list(doc.shelves).map((s) => ({ ...s, id: String(s.id), smart: false }) as Row);
  const smart = list(doc.smartShelves).map((s) => ({ ...s, id: String(s.id), smart: true }) as Row);
  const unified = doc.unifiedListEnabled === true;
  const add = (
    <div className="ds-page-row">
      <ShButtonSet fill>
        <ShButton icon={<PlusCircleIcon size={14} />} onActivate={() => openCreate(screen)}>
          {t("add_shelf")}
        </ShButton>
      </ShButtonSet>
      <PrefToggle field="unifiedListEnabled" label={t("unified_list_enabled")} />
    </div>
  );
  if (unified) {
    const byId = new Map([...shelves, ...smart].map((r) => [r.id, r] as const));
    const order = unifiedShelfIds(doc as SettingsDocument);
    const rows = order.map((id) => byId.get(id)).filter((r): r is Row => !!r);
    const save = (ids: readonly string[]) => void facade.preferences.setUnifiedOrder(ids);
    const swap = (id: string, dir: -1 | 1) => {
      const ids = rows.map((r) => r.id);
      const at = ids.indexOf(id);
      const to = at + dir;
      if (at < 0 || to < 0 || to >= ids.length) return;
      [ids[at], ids[to]] = [ids[to] as string, ids[at] as string];
      save(ids);
    };
    return (
      <>
        {add}
        <ShSection variant="page" className="ds-shelf-list" title={t("settings_tab_shelves")}>
          <Rows rows={rows} move={swap} reorder={save} />
        </ShSection>
      </>
    );
  }
  return (
    <>
      {add}
      <div className="ds-shelf-columns">
        <ShColumns
          left={
            <ShSection variant="page" className="ds-shelf-list" title={t("settings_tab_shelves")}>
              <Rows
                rows={shelves}
                move={(id, dir) => void facade.commands.move(id, dir)}
                reorder={(ids) => void facade.commands.reorder(ids)}
              />
            </ShSection>
          }
          right={
            <ShSection variant="page" className="ds-shelf-list" title={t("smart_section_header")}>
              <Rows
                rows={smart}
                move={(id, dir) => void facade.commands.moveSmart(id, dir)}
                reorder={(ids) => void facade.commands.reorderSmart(ids)}
              />
            </ShSection>
          }
        />
      </div>
    </>
  );
}
