// The editors' frame: a full-size dialog with the title field and the count, the tab strip that L1
// and R1 switch, the open tab's rows and the preview under them.
import {
  ShButton,
  ShButtonSet,
  ShModal,
  ShPillTabs,
  type ShPillTab,
  ShTextField,
} from "@shelveslabs/ui";
import { type ReactNode, useId } from "react";
import { useTexts } from "../screen";

export interface EditorTab {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly content: ReactNode;
}

export function EditorFrame(p: {
  heading: string;
  title: string;
  onTitle: (title: string) => void;
  count: number | null;
  tabs: readonly EditorTab[];
  active: string;
  onTab: (id: string) => void;
  preview: ReactNode;
  onSave: () => void;
  close: () => void;
}) {
  const t = useTexts();
  const id = useId();
  const current = p.tabs.find((tab) => tab.id === p.active) ?? p.tabs[0];
  const strip: ShPillTab[] = p.tabs.map((tab) => ({
    id: tab.id,
    label: tab.label,
    icon: tab.icon,
  }));
  return (
    <ShModal
      title={p.heading}
      size="full"
      onCancel={p.close}
      onConfirm={p.onSave}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" variant="primary" onActivate={p.onSave}>
            {t("save")}
          </ShButton>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="ds-editor-header">
        <ShTextField id={id} label={t("title")} value={p.title} onChange={p.onTitle} autoFocus />
        <div className="ds-editor-count" data-ds-empty={p.count === 0 ? "true" : undefined}>
          {p.count === null
            ? t("preview_loading")
            : p.count === 0
              ? `⚠️ ${t("preview_empty")}`
              : t("preview_count", { count: p.count })}
        </div>
      </div>
      <ShPillTabs tabs={strip} active={current?.id ?? ""} onChange={p.onTab} bumperMarks />
      <div role="tabpanel">{current?.content}</div>
      {p.preview}
    </ShModal>
  );
}
