// The alert dialog: its name, the shelf or filter it follows, whether games that leave are told,
// its switch, the condition that narrows it and how many games match now.
import { ShDropdownRow, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import type { AlertDraft } from "../../alerts/commands";
import {
  ALERT_LIMIT,
  type Alert,
  type AlertTarget,
  needsOnline,
  requestOf,
  targetName,
} from "../../alerts/requests";
import { TARGET_KINDS, type TargetKind, targetEntities } from "../../alerts/targets";
import type { Condition } from "../../conditions";
import { storedEntry } from "../../shelves/canonical";
import { ConditionEditor } from "../editor/conditions";
import { Hint } from "../editor/fields";
import { EditorFrame, type EditorTab } from "../editor/frame";
import { useDraftResult } from "../editor/preview";
import { FunnelIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";

type Doc = Record<string, unknown>;

interface Draft extends Omit<AlertDraft, "target"> {
  readonly target?: AlertTarget;
}

type SetDraft = (patch: Partial<Draft>) => void;

const NONE: readonly number[] = [];
const DRAFT_ID = "alert-draft";

const optionOf = (target: AlertTarget | undefined) => (target ? `${target.kind}:${target.id}` : "");

function targetFrom(value: string): AlertTarget | undefined {
  const at = value.indexOf(":");
  const kind = value.slice(0, at) as TargetKind;
  return TARGET_KINDS.includes(kind) ? { kind, id: value.slice(at + 1) } : undefined;
}

function firstTarget(doc: Doc | undefined): AlertTarget | undefined {
  const first = targetEntities(doc)[0];
  return first && { kind: first.kind, id: String(first.entity.id) };
}

const targetOptions = (doc: Doc | undefined) =>
  targetEntities(doc).map(({ kind, entity }) => ({
    value: optionOf({ kind, id: String(entity.id) }),
    label: targetName(entity) || "—",
  }));

function draftOf(alert: Alert | undefined, target: AlertTarget | undefined): Draft {
  if (!alert) return { name: "", target, leaving: false, enabled: true };
  return {
    name: String(alert.name ?? ""),
    target: alert.target,
    leaving: alert.leaving === true,
    enabled: alert.enabled !== false,
    condition: alert.condition,
  };
}

// The request the draft would check, the alert's own condition left out when asked.
function requestOfDraft(doc: Doc | undefined, id: string, draft: Draft, narrowed = true) {
  if (!draft.target) return undefined;
  const condition = narrowed ? draft.condition : undefined;
  return requestOf(doc, { id, target: draft.target, ...(condition ? { condition } : {}) });
}

function useMatches(doc: Doc | undefined, id: string, draft: Draft): number | null {
  const request = requestOfDraft(doc, id, draft);
  return useDraftResult({
    saved: request ? storedEntry(request) : { id },
    smart: request?.stored === "smart",
    limit: ALERT_LIMIT,
    manual: false,
    manualOrder: NONE,
    hiddenPickerOpen: false,
    empty: !request,
  }).count;
}

function MatchLine({ count }: { count: number | null }) {
  const t = useTexts();
  return (
    <div className="ds-editor-count" data-ds-empty={count === 0 ? "true" : undefined}>
      {count === null ? t("alert_match_loading") : t("alert_match_count", { count })}
    </div>
  );
}

async function stored(screen: Screen, alert: Alert | undefined, draft: AlertDraft) {
  const { alertCommands } = screen.facade;
  if (alert) return alertCommands.update(alert.id, draft);
  return (await alertCommands.create(draft)) !== undefined;
}

function saveDraft(screen: Screen, alert: Alert | undefined, draft: Draft, close: () => void) {
  const { target } = draft;
  if (!target) return;
  close();
  const t = screen.texts.current();
  void stored(screen, alert, { ...draft, target }).then((done) => {
    if (done) toast(screen, "success", t("toast_alert_saved"), "alerts");
  });
}

const heading = (t: Translate, alert: Alert | undefined) =>
  alert ? t("alert_edit_title", { name: String(alert.name ?? "") }) : t("alert_new");

/** Opens the dialog on a stored alert, or on a new one following `target`. */
export function openAlertDialog(
  screen: Screen,
  opened: { readonly alert?: Alert; readonly target?: AlertTarget } = {},
): void {
  screen.open((close) => <AlertDialog alert={opened.alert} target={opened.target} close={close} />);
}

// The alert in the editors' frame: what it follows on the first tab, what narrows it on the second.
function alertTabs(t: Translate, doc: Doc | undefined, draft: Draft, set: SetDraft): EditorTab[] {
  const base = requestOfDraft(doc, DRAFT_ID, draft, false);
  const follows = (
    <>
      <ShDropdownRow
        label={t("alert_target")}
        menuTitle={t("alert_target")}
        options={targetOptions(doc)}
        value={optionOf(draft.target)}
        onChange={(value) => set({ target: targetFrom(value) })}
      />
      <ShToggleRow
        label={t("alert_leaving")}
        checked={draft.leaving}
        onChange={(leaving) => set({ leaving })}
      />
      <ShToggleRow
        label={t("alert_enabled")}
        checked={draft.enabled}
        onChange={(enabled) => set({ enabled })}
      />
    </>
  );
  const narrows = (
    <div className="ds-editor-area">
      <Hint strong>{t("alert_narrow")}</Hint>
      <ConditionEditor
        tree={draft.condition as Condition | undefined}
        onChange={(condition) => set({ condition: { ...condition } })}
        allowOnlineFilters={base !== undefined && needsOnline(base)}
      />
    </div>
  );
  return [
    { id: "source", label: t("edit_tab_source"), content: follows },
    { id: "filters", label: t("edit_tab_filters"), icon: <FunnelIcon />, content: narrows },
  ];
}

function AlertDialog(p: { alert?: Alert; target?: AlertTarget; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const doc = useReading(screen.facade.document) as Doc | undefined;
  const [draft, setDraft] = useState(() => draftOf(p.alert, p.target ?? firstTarget(doc)));
  const [tab, setTab] = useState("source");
  const set: SetDraft = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const count = useMatches(doc, p.alert?.id ?? DRAFT_ID, draft);
  return (
    <EditorFrame
      heading={heading(t, p.alert)}
      title={draft.name}
      onTitle={(name) => set({ name })}
      titleLabel={t("alert_name")}
      count={count}
      countLine={<MatchLine count={count} />}
      tabs={alertTabs(t, doc, draft, set)}
      active={tab}
      onTab={setTab}
      preview={null}
      onSave={() => saveDraft(screen, p.alert, draft, p.close)}
      close={p.close}
    />
  );
}
