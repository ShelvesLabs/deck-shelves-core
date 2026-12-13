// The dialog that creates and edits a saved filter outside the shelf editor: its name, the count,
// its description, the source it previews, its conditions and the games it finds.
import { ShDropdownRow, ShModal, ShTextField, ShButton, ShButtonSet } from "@shelveslabs/ui";
import { useId, useState } from "react";
import type { Condition } from "../../conditions";
import { isOnlineValue, sourceOfValue, sourceValue } from "../../editor/saved-filter";
import { filterName } from "../../shelves/saved-filters";
import { ConditionEditor } from "../editor/conditions";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { CountLine, FilterCards, useFilterResult } from "./games";
import { useFilterSources } from "./sources";

type Doc = Record<string, unknown>;

interface Draft {
  readonly name: string;
  readonly description: string;
  readonly source: string;
  readonly condition: Condition | undefined;
}

const draftOf = (entry: Doc | undefined): Draft => ({
  name: String(entry?.name ?? ""),
  description: String(entry?.description ?? ""),
  source: sourceValue(entry?.source as Doc | undefined),
  condition: entry?.condition as Condition | undefined,
});

/** What a save writes besides the name. */
const fieldsOf = (draft: Draft): Doc => ({
  condition: draft.condition,
  description: draft.description.trim() || undefined,
  source: sourceOfValue(draft.source),
});

/** Opens the dialog on a stored filter, or on a new one. */
export function openFilterDialog(screen: Screen, entry?: Doc): void {
  screen.open((close) => <FilterDialog entry={entry} close={close} />);
}

async function store(screen: Screen, entry: Doc | undefined, draft: Draft): Promise<boolean> {
  const { savedFilters } = screen.facade;
  const fields = fieldsOf(draft);
  if (entry?.id) return savedFilters.update("savedFilters", String(entry.id), draft.name, fields);
  return (await savedFilters.save("savedFilters", draft.name, fields)) !== undefined;
}

function heading(t: Translate, entry: Doc | undefined): string {
  return entry?.id ? t("filter_edit_title", { name: String(entry.name ?? "") }) : t("filter_new");
}

function blockedNote(t: Translate, blocked: string | undefined): string | undefined {
  return blocked === "online" ? t("filter_online_needed") : undefined;
}

function FilterDialog({ entry, close }: { entry?: Doc; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const id = useId();
  const [draft, setDraft] = useState(() => draftOf(entry));
  const [refused, setRefused] = useState(0);
  const sources = useFilterSources(t, entry?.source as Doc | undefined);
  const blocked = sources.blocked(draft.source);
  const result = useFilterResult({ id: entry?.id ?? "new", ...fieldsOf(draft) }, !!blocked);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const save = () => {
    if (!filterName(draft.name)) return setRefused((n) => n + 1);
    close();
    void store(screen, entry, draft).then((done) => {
      if (done) toast(screen, "success", t("toast_filter_saved"), "filters");
    });
  };
  return (
    <ShModal
      title={heading(t, entry)}
      size="full"
      onCancel={close}
      onConfirm={save}
      confirmHint={t("save")}
      closeModal={close}
      actions={<SaveButtons onSave={save} onCancel={close} />}
    >
      <ShTextField
        key={refused}
        id={`${id}-name`}
        label={t("filter_name")}
        description={refused ? t("filter_name_required") : undefined}
        value={draft.name}
        onChange={(name) => set({ name })}
        autoFocus
      />
      <CountLine count={blocked ? 0 : result.count} />
      <ShTextField
        id={`${id}-description`}
        label={t("filter_description")}
        value={draft.description}
        onChange={(description) => set({ description })}
      />
      <ShDropdownRow
        label={t("filter_preview_source")}
        menuTitle={t("filter_preview_source")}
        options={sources.options}
        value={draft.source}
        onChange={(source) => set({ source })}
      />
      <ConditionEditor
        tree={draft.condition}
        onChange={(condition) => set({ condition })}
        allowOnlineFilters={isOnlineValue(draft.source)}
      />
      <FilterCards result={result} note={blockedNote(t, blocked)} />
    </ShModal>
  );
}

/** Save first, then Cancel, as the editors' frame orders them. */
export function SaveButtons(p: { onSave: () => void; onCancel: () => void }) {
  const t = useTexts();
  return (
    <ShButtonSet fill>
      <ShButton shape="wide" variant="primary" onActivate={p.onSave}>
        {t("save")}
      </ShButton>
      <ShButton shape="wide" onActivate={p.onCancel}>
        {t("cancel")}
      </ShButton>
    </ShButtonSet>
  );
}
