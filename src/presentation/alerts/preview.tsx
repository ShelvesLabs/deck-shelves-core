// The developer's preview of the alerts: the Alerts tab, the bell and the alert dialog over sample
// alerts held in memory, and sample toasts through the real toast path. Nothing is saved.
import {
  ShButton,
  ShButtonSet,
  ShItemCard,
  ShModal,
  ShPillTabs,
  type ShPillTab,
  ShSection,
} from "@shelveslabs/ui";
import { type ReactNode, useState } from "react";
import type { AlertState } from "../../alerts/alerts";
import { alertCommands } from "../../alerts/commands";
import type { HistoryEntry } from "../../alerts/records";
import { alertsOf } from "../../alerts/requests";
import { preferences } from "../../settings/preferences";
import type { SettingsDocument } from "../../settings/model";
import { tellAlert } from "../announcements";
import { nowOf } from "../dates";
import { AlertsTab } from "../pages/alerts";
import { useDoc } from "../pages/page";
import { Nameplate } from "../panel/lists";
import type { Screen } from "../screen";
import { ScreenContext, useTexts } from "../screen-context";
import { AlertBell } from "./entries";
import { SAMPLE_TOASTS, withSampleAlerts, sampleHistory, sampleStates } from "../../alerts/sample";

type Doc = Record<string, unknown>;

const WAITING: AlertState = { kind: "waiting" };
const OFF: AlertState = { kind: "off" };
const STOPPED: AlertState = { kind: "stopped", reason: "switch" };

function heard() {
  const listeners = new Set<() => void>();
  return {
    add(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    tell: () => {
      for (const listener of [...listeners]) listener();
    },
  };
}

function memoryDocument(first: Doc) {
  let doc = first as SettingsDocument;
  const listeners = heard();
  return {
    current: () => doc,
    subscribe: listeners.add,
    async save(next: SettingsDocument) {
      doc = next;
      listeners.tell();
      return true;
    },
  };
}

type MemoryDocument = ReturnType<typeof memoryDocument>;

function stateOf(doc: Doc, alert: Doc, kept: ReadonlyMap<string, AlertState>): AlertState {
  if (alert.enabled === false) return OFF;
  if (doc.alertsEnabled === false) return STOPPED;
  return kept.get(String(alert.id)) ?? WAITING;
}

function sampleAlerts(document: MemoryDocument, now: number) {
  const kept = sampleStates(now);
  const listeners = heard();
  let history: readonly HistoryEntry[] = sampleHistory(now);
  return {
    states: (): ReadonlyMap<string, AlertState> => {
      const doc = document.current() as Doc;
      return new Map(alertsOf(doc).map((a) => [a.id, stateOf(doc, a, kept)]));
    },
    history: () => history,
    load: async () => {},
    stopped: () => undefined,
    checkNow: (_id: string) => undefined,
    clearHistory() {
      history = [];
      listeners.tell();
    },
    subscribe: listeners.add,
  };
}

/** The same screen over the sample alerts: what it saves stays in this preview. */
export function previewScreen(screen: Screen): Screen {
  const document = memoryDocument(withSampleAlerts(screen.facade.document.current() ?? {}));
  const facade = {
    ...screen.facade,
    document,
    preferences: preferences(document),
    alerts: sampleAlerts(document, nowOf(screen.facade)),
    alertCommands: alertCommands(document),
  };
  const preview: Screen = {
    ...screen,
    facade,
    open: (content) =>
      screen.open((close) => (
        <ScreenContext.Provider value={preview}>{content(close)}</ScreenContext.Provider>
      )),
  };
  return preview;
}

const PANEL_ROWS = [
  ["shelves", "sample-installed", "Ready to play"],
  ["smartShelves", "sample-quick", "Quick play"],
  ["savedFilters", "sample-wishlist", "Wishlist at 75 % off"],
  ["shelves", "sample-everything", "Whole library"],
] as const;

// The panel's rows as the bell marks them: only an enabled alert's target carries it.
function PanelRows() {
  const t = useTexts();
  const doc = useDoc();
  return (
    <ShSection variant="page" title={t("dev_alerts_preview_panel")}>
      {PANEL_ROWS.map(([list, id, name]) => (
        <ShItemCard
          key={id}
          title={
            <Nameplate
              name={name}
              after={<AlertBell doc={doc} list={list} id={id} label={t("alert_bell")} />}
            />
          }
        />
      ))}
    </ShSection>
  );
}

function SampleToasts({ screen }: { screen: Screen }) {
  const t = useTexts();
  const button = (kind: keyof typeof SAMPLE_TOASTS, label: string): ReactNode => (
    <ShButton onActivate={() => tellAlert(screen, SAMPLE_TOASTS[kind])}>{label}</ShButton>
  );
  return (
    <ShSection variant="page" title={t("dev_alerts_preview_toasts")}>
      <ShButtonSet align="start">
        {button("single", t("dev_alerts_toast_single"))}
        {button("both", t("dev_alerts_toast_both"))}
        {button("grouped", t("dev_alerts_toast_grouped"))}
      </ShButtonSet>
    </ShSection>
  );
}

type Part = "alerts" | "panel" | "toasts";

// One part at a time, under the tabs L1 and R1 switch, as in the editors.
function AlertsPreview(p: { screen: Screen; close: () => void }) {
  const t = useTexts();
  const [part, setPart] = useState<Part>("alerts");
  const parts: Record<Part, ReactNode> = {
    alerts: <AlertsTab />,
    panel: <PanelRows />,
    toasts: <SampleToasts screen={p.screen} />,
  };
  const tabs: ShPillTab<Part>[] = [
    { id: "alerts", label: t("settings_card_alerts_title") },
    { id: "panel", label: t("dev_alerts_preview_panel") },
    { id: "toasts", label: t("dev_alerts_preview_toasts") },
  ];
  return (
    <ShModal
      title={t("dev_alerts_preview_heading")}
      size="full"
      onCancel={p.close}
      closeModal={p.close}
      tabs={<ShPillTabs tabs={tabs} active={part} onChange={setPart} bumperMarks />}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("close")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="ds-sections" role="tabpanel">
        {parts[part]}
      </div>
    </ShModal>
  );
}

/** Opens the preview; the toasts go through the screen it opened from. */
export function openAlertsPreview(screen: Screen): void {
  const preview = previewScreen(screen);
  screen.open((close) => (
    <ScreenContext.Provider value={preview}>
      <AlertsPreview screen={screen} close={close} />
    </ScreenContext.Provider>
  ));
}
