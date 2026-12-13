// What a handler's snapshot would create, grouped by kind: each entity a switch with its state and
// report lines, and under one that lacks a collection a choice of this library's collections.
import { ShDropdownRow, ShModal, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import {
  BUNDLE_CONCEPTS,
  type BundleConcept,
  type CollectionPicks,
  type PreviewItem,
  type SnapshotPreview,
} from "../backups/files";
import { DialogButtons, Lines, useBusy, useKeySet } from "./dialog-parts";
import { type Screen, useScreen, useTexts } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

const STATE_TEXTS: Readonly<Record<PreviewItem["state"], string>> = {
  shown: "import_preview_shown",
  hidden: "import_preview_hidden",
  off: "import_preview_off",
};

const GROUP_TEXTS: Readonly<Record<BundleConcept, string>> = {
  shelves: "shelves_section",
  smartShelves: "smart_section_header",
  savedFilters: "saved_filters_section",
  savedSmartFilters: "saved_smart_filters_section",
  alerts: "alerts_section",
};

function linesOf(t: Translate, item: PreviewItem): string[] {
  const lines = [t(STATE_TEXTS[item.state])];
  if (item.sameTitle) lines.push(t("import_preview_same_title"));
  return [...lines, ...item.notes];
}

/** Shows what a handler's snapshot would create; only the entities left on are imported. Without
 *  a snapshot, the failure names `source`: the file, or the handler without one. */
export function openSnapshotPreview(
  screen: Screen,
  title: string,
  found: SnapshotPreview | undefined,
  source = title,
): void {
  const t = screen.texts.current();
  if (!found) {
    toast(screen, "error", t("import_error_failed", { path: source }));
    return;
  }
  screen.open((close) => <SnapshotPreviewDialog title={title} found={found} close={close} />);
}

type Picks = Record<string, Record<string, string>>;

function CollectionChoice(p: {
  need: PreviewItem["needs"][number];
  value: string;
  onChange: (id: string) => void;
}) {
  const { facade } = useScreen();
  const t = useTexts();
  const options = [
    { value: "", label: t("share_keep_as_is") },
    ...(facade.ports.library?.collections() ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const label = t("share_collection_choice", { name: p.need.name });
  return (
    <ShDropdownRow
      label={label}
      menuTitle={label}
      options={options}
      value={p.value}
      onChange={p.onChange}
    />
  );
}

function PreviewRow(p: {
  item: PreviewItem;
  on: boolean;
  locked: boolean;
  onToggle: (on: boolean) => void;
  picks: Readonly<Record<string, string>>;
  onPick: (from: string, to: string) => void;
}) {
  const t = useTexts();
  return (
    <>
      <ShToggleRow
        label={p.item.title || "—"}
        description={<Lines lines={linesOf(t, p.item)} />}
        checked={p.on && !p.locked}
        disabled={p.locked}
        onChange={p.onToggle}
      />
      {p.item.needs.map((need) => (
        <CollectionChoice
          key={need.id}
          need={need}
          value={p.picks[need.id] ?? ""}
          onChange={(to) => p.onPick(need.id, to)}
        />
      ))}
    </>
  );
}

// The picks of an item, with one collection picked or put back as it is.
function withPick(picks: Picks, key: string, from: string, to: string): Picks {
  const { [from]: _, ...rest } = picks[key] ?? {};
  return { ...picks, [key]: to ? { ...rest, [from]: to } : rest };
}

function useChoices(items: readonly PreviewItem[]) {
  const keys = () => items.map((item) => item.key);
  const [chosen, toggle, reset] = useKeySet(keys);
  const [picks, setPicks] = useState<Picks>({});
  const all = items.length > 0 && items.every((item) => chosen.has(item.key));
  return {
    chosen,
    picks: picks as CollectionPicks,
    all,
    toggle,
    toggleAll: (on: boolean) => reset(on ? keys() : []),
    pick: (key: string, from: string, to: string) => setPicks((p) => withPick(p, key, from, to)),
  };
}

async function imported(
  screen: Screen,
  found: SnapshotPreview,
  choices: ReturnType<typeof useChoices>,
): Promise<void> {
  const t = screen.texts.current();
  const done = await screen.facade.files.importPreview(found, [...choices.chosen], choices.picks);
  toast(screen, done ? "import" : "error", t(done ? "toast_imported" : "toast_failed_save"));
}

function SnapshotPreviewDialog(p: { title: string; found: SnapshotPreview; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const choices = useChoices(p.found.items);
  const [busy, run] = useBusy();
  const confirm = () => run(() => imported(screen, p.found, choices).then(p.close));
  const label = t("settings_backup_import");
  return (
    <ShModal
      title={p.title}
      onCancel={p.close}
      onConfirm={confirm}
      confirmHint={label}
      closeModal={p.close}
      actions={
        <DialogButtons
          cancel={t("cancel")}
          confirm={busy ? `${label}…` : label}
          onCancel={p.close}
          onConfirm={confirm}
        />
      }
    >
      <Lines lines={p.found.notes} />
      <ShToggleRow
        label={<strong>{t("select_items_all")}</strong>}
        checked={choices.all}
        line="thick"
        onChange={choices.toggleAll}
      />
      {BUNDLE_CONCEPTS.map((kind) => (
        <Group key={kind} kind={kind} items={p.found.items} choices={choices} />
      ))}
    </ShModal>
  );
}

function Group(p: {
  kind: BundleConcept;
  items: readonly PreviewItem[];
  choices: ReturnType<typeof useChoices>;
}) {
  const t = useTexts();
  const items = p.items.filter((item) => item.kind === p.kind);
  // An alert whose target is switched off cannot come alone.
  const locked = (item: PreviewItem) =>
    item.follows !== undefined && !p.choices.chosen.has(item.follows);
  if (items.length === 0) return null;
  return (
    <>
      <div className="ds-preview-group">{t(GROUP_TEXTS[p.kind])}</div>
      {items.map((item) => (
        <PreviewRow
          key={item.key}
          item={item}
          on={p.choices.chosen.has(item.key)}
          locked={locked(item)}
          onToggle={(on) => p.choices.toggle(item.key, on)}
          picks={p.choices.picks[item.key] ?? {}}
          onPick={(from, to) => p.choices.pick(item.key, from, to)}
        />
      ))}
    </>
  );
}
