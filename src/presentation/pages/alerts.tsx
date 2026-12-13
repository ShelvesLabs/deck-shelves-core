// The Alerts tab: the switch that runs them, "New alert", each alert with what it follows and its
// state, and the recent alerts with "Clear history".
import {
  ShActionMenu,
  ShButton,
  ShButtonSet,
  ShItemCard,
  type ShMenuAction,
  ShSection,
} from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { Alert, AlertState } from "../../alerts/alerts";
import type { HistoryEntry } from "../../alerts/records";
import { alertsOf, targetName, targetOf } from "../../alerts/requests";
import { targetEntities } from "../../alerts/targets";
import { openAlertDialog } from "../alerts/dialog";
import { historyLine, stateText } from "../alerts/words";
import { agoOf } from "../dates";
import { confirmAction } from "../dialogs";
import { AddIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import { Target } from "../search-field";
import { shareEntry } from "../sharing/share-dialog";
import type { Translate } from "../texts";
import { Hint, PrefToggle, useDoc } from "./page";
import { alertTarget } from "./targets";

type Doc = Record<string, unknown>;

const RECENT = 20;
const WAITING: AlertState = { kind: "waiting" };
const UNCHECKABLE = new Set(["off", "stopped", "target_missing", "needs_online"]);

// Draws again whenever the alerts change; reads the history once while they do not run.
function useAlertsHeard(screen: Screen) {
  const [, setHeard] = useState(0);
  const { alerts } = screen.facade;
  useEffect(() => {
    void alerts.load();
    return alerts.subscribe(() => setHeard((n) => n + 1));
  }, [alerts]);
}

function askDelete(screen: Screen, t: Translate, alert: Alert) {
  confirmAction(screen, {
    title: t("alert_delete_title"),
    body: String(alert.name ?? ""),
    okText: t("alert_delete"),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: () => void screen.facade.alertCommands.remove(alert.id),
  });
}

function alertMenu(screen: Screen, t: Translate, alert: Alert, state: AlertState): ShMenuAction[] {
  const { alerts, alertCommands } = screen.facade;
  const on = alert.enabled !== false;
  return [
    { id: "edit", label: t("alert_edit"), onSelect: () => openAlertDialog(screen, { alert }) },
    {
      id: "enabled",
      label: t(on ? "alert_turn_off" : "alert_turn_on"),
      onSelect: () => void alertCommands.setEnabled(alert.id, !on),
    },
    {
      id: "check",
      label: t("alert_check_now"),
      disabled: UNCHECKABLE.has(state.kind),
      onSelect: () => alerts.checkNow(alert.id),
    },
    { id: "delete", label: t("alert_delete"), onSelect: () => askDelete(screen, t, alert) },
    shareEntry(screen, t, { kind: "alerts", id: alert.id }),
  ];
}

function AlertRow(p: { alert: Alert; state: AlertState; doc: Doc }) {
  const screen = useScreen();
  const t = useTexts();
  const name = String(p.alert.name ?? "");
  return (
    <Target id={alertTarget(p.alert.id)}>
      <ShItemCard
        title={name}
        subtitle={targetName(targetOf(p.doc, p.alert.target)) || "—"}
        meta={stateText(t, p.state, agoOf(screen.facade))}
        dim={p.alert.enabled === false}
        actions={
          <ShActionMenu
            label={t("actions")}
            menuTitle={name}
            actions={alertMenu(screen, t, p.alert, p.state)}
            closeLabel={t("cancel")}
          />
        }
      />
    </Target>
  );
}

function HistoryRows({ history }: { history: readonly HistoryEntry[] }) {
  const screen = useScreen();
  const t = useTexts();
  const ago = agoOf(screen.facade);
  if (history.length === 0) return <Hint>{t("alerts_recent_none")}</Hint>;
  return history
    .slice(0, RECENT)
    .map((entry) => (
      <ShItemCard
        key={`${entry.at}:${entry.alert}:${entry.kind}`}
        title={entry.name}
        subtitle={historyLine(t, entry)}
        meta={ago(entry.at)}
      />
    ));
}

function RecentAlerts() {
  const { facade } = useScreen();
  const t = useTexts();
  const history = facade.alerts.history();
  return (
    <ShSection variant="page" title={t("alerts_recent")}>
      <HistoryRows history={history} />
      <ShButtonSet align="start">
        <ShButton disabled={history.length === 0} onActivate={() => facade.alerts.clearHistory()}>
          {t("alerts_clear_history")}
        </ShButton>
      </ShButtonSet>
    </ShSection>
  );
}

function AlertRows({ doc }: { doc: Doc }) {
  const { facade } = useScreen();
  const t = useTexts();
  const alerts = alertsOf(doc);
  if (alerts.length === 0) return <Hint>{t("alerts_none")}</Hint>;
  const states = facade.alerts.states();
  return alerts.map((alert) => (
    <AlertRow key={alert.id} alert={alert} state={states.get(alert.id) ?? WAITING} doc={doc} />
  ));
}

export function AlertsTab() {
  const screen = useScreen();
  const t = useTexts();
  const doc = useDoc();
  useAlertsHeard(screen);
  if (!doc) return null;
  return (
    <>
      <PrefToggle
        field="alertsEnabled"
        label={t("alerts_enabled")}
        description={t("alerts_enabled_desc")}
        absent
      />
      <ShSection variant="page" title={t("settings_card_alerts_title")}>
        <ShButtonSet align="start">
          <ShButton
            icon={<AddIcon />}
            disabled={targetEntities(doc).length === 0}
            onActivate={() => openAlertDialog(screen)}
          >
            {t("alert_new")}
          </ShButton>
        </ShButtonSet>
        <AlertRows doc={doc} />
      </ShSection>
      <RecentAlerts />
    </>
  );
}
