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
import type { FoundLine } from "../../editor/preview";
import { useTexts } from "../screen";
import { useNoGamesText } from "./preview";

export interface EditorTab {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly content: ReactNode;
}

function CountLine({ line }: { line: FoundLine | null }) {
  const t = useTexts();
  const none = useNoGamesText();
  const empty = line?.key === "preview_empty";
  const text = line ? t(line.key, { count: line.count }) : t("preview_loading");
  return (
    <div className="ds-editor-count" data-ds-empty={empty ? "true" : undefined}>
      {empty ? `⚠️ ${none}` : text}
    </div>
  );
}

export function EditorFrame(p: {
  heading: string;
  title: string;
  onTitle: (title: string) => void;
  /** What was found, for the count line; unset while the draft resolves. */
  line?: FoundLine | null;
  tabs: readonly EditorTab[];
  active: string;
  onTab: (id: string) => void;
  preview: ReactNode;
  /** Unset while the draft cannot be saved: Save is off. */
  onSave?: () => void;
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
          <ShButton
            shape="wide"
            variant="primary"
            disabled={!p.onSave}
            onActivate={() => p.onSave?.()}
          >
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
        {p.countLine ?? <CountLine line={p.line ?? null} />}
      </div>
      <ShPillTabs tabs={strip} active={current?.id ?? ""} onChange={p.onTab} bumperMarks />
      <div role="tabpanel">{current?.content}</div>
      {p.preview}
    </ShModal>
  );
}
