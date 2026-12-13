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

function CountLine({ count }: { count: number | null }) {
  const t = useTexts();
  return (
    <div className="ds-editor-count" data-ds-empty={count === 0 ? "true" : undefined}>
      {count === null
        ? t("preview_loading")
        : count === 0
          ? `⚠️ ${t("preview_empty")}`
          : t("preview_count", { count })}
    </div>
  );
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
  /** Said under the title field; each new note puts the focus back there. */
  titleNote?: { readonly text: string; readonly times: number };
  /** The title field's label, "Title" when not given. */
  titleLabel?: string;
  /** The line under the title field, the count of games when not given. */
  countLine?: ReactNode;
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
        <ShTextField
          key={p.titleNote?.times}
          id={id}
          label={p.titleLabel ?? t("title")}
          description={p.titleNote?.text}
          value={p.title}
          onChange={p.onTitle}
          autoFocus
        />
        {p.countLine ?? <CountLine count={p.count} />}
      </div>
      <ShPillTabs tabs={strip} active={current?.id ?? ""} onChange={p.onTab} bumperMarks />
      <div role="tabpanel">{current?.content}</div>
      {p.preview}
    </ShModal>
  );
}
