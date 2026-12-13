// The parts the file dialogs share: the busy state of a button, the dialog buttons, a browse
// button for the file picker, the folder row and report lines.
import { ShButton, ShButtonSet } from "@shelveslabs/ui";
import { useState } from "react";
import { pickFolder, useCanPick } from "./file-picker";
import { useScreen, useTexts } from "./screen";
import { toast } from "./toast";

export function useBusy(): [busy: boolean, run: (work: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [
    busy,
    (work) => {
      setBusy(true);
      void work().finally(() => setBusy(false));
    },
  ];
}

// A set of keys switched on and off one by one, or replaced at once.
export function useKeySet(
  initial: () => readonly string[],
): [
  keys: ReadonlySet<string>,
  toggle: (key: string, on: boolean) => void,
  reset: (keys: readonly string[]) => void,
] {
  const [keys, setKeys] = useState(() => new Set(initial()));
  const toggle = (key: string, on: boolean) =>
    setKeys((before) => {
      const next = new Set(before);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  return [keys, toggle, (all) => setKeys(new Set(all))];
}

export function DialogButtons(p: {
  cancel: string;
  confirm: string;
  busy?: boolean;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ShButtonSet fill>
      <ShButton shape="wide" onActivate={p.onCancel}>
        {p.cancel}
      </ShButton>
      <ShButton
        shape="wide"
        variant={p.destructive ? "danger" : "primary"}
        busy={p.busy ? p.confirm : undefined}
        onActivate={p.onConfirm}
      >
        {p.confirm}
      </ShButton>
    </ShButtonSet>
  );
}

/** A browse button while a file can be picked; otherwise the path is typed. */
export function Browse(p: {
  label: string;
  pick: () => Promise<string | undefined>;
  done: (path: string) => void;
  autoFocus?: boolean;
}) {
  const screen = useScreen();
  const t = useTexts();
  const [busy, run] = useBusy();
  const canPick = useCanPick();
  if (!canPick) return null;
  return (
    <ShButton
      autoFocus={p.autoFocus}
      busy={busy ? t("loading") : undefined}
      onActivate={() =>
        run(() =>
          p.pick().then(
            (path) => {
              if (path) p.done(path);
            },
            (error) => toast(screen, "error", String(error)),
          ),
        )
      }
    >
      {p.label}
    </ShButton>
  );
}

export function FolderRow(p: { folder: string; onChange: (folder: string) => void }) {
  const screen = useScreen();
  const t = useTexts();
  return (
    <div className="ds-folder">
      <span className="ds-folder__path">{p.folder}</span>
      <Browse
        label={t("browse")}
        pick={() => pickFolder(screen, { start: p.folder })}
        done={p.onChange}
      />
    </div>
  );
}

export function Lines({ lines }: { lines: readonly string[] }) {
  return (
    <>
      {lines.map((line, at) => (
        <span key={`${at}:${line}`} className="ds-preview-line">
          {line}
        </span>
      ))}
    </>
  );
}
