// The tabs that wait for a higher interface level while something they hold is in use: each draws
// one line for each thing, in place of its content.
import type { Alert } from "../../alerts/alerts";
import {
  type BindingAction,
  buttonBindings,
  buttonText,
  CARD_ACTIONS,
  DEFAULT_BUTTONS,
  DEFAULT_KEYS,
  keyBindings,
  keyText,
} from "../../bindings/bindings";
import { levelAbove } from "../../settings/controls";
import type { Presentation } from "../facade";
import { InUse, type InUseProps, onOff } from "../in-use";
import { useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { ACTION_TEXTS, navActions } from "./bindings";
import { integrationGroups } from "./integrations";
import { tabTarget } from "./targets";

type Doc = Record<string, unknown>;

interface Told {
  readonly doc: Doc;
  readonly t: Translate;
  readonly facade: Presentation;
}

/** A switch away from how it starts, with the press that takes it back. */
function told({ doc, t, facade }: Told, id: string, text: string, startsOn = false): InUseProps[] {
  const on = typeof doc[id] === "boolean" ? doc[id] === true : startsOn;
  if (on === startsOn) return [];
  return [
    {
      id,
      label: t(text),
      value: onOff(t, on),
      back: () => void facade.preferences.set(id, startsOn),
      backLabel: t(startsOn ? "alert_turn_on" : "alert_turn_off"),
    },
  ];
}

// One line for the switch and the alerts it runs: it stays while there is an alert, on or off.
function alertLines({ doc, t, facade }: Told): InUseProps[] {
  const alerts = Array.isArray(doc.alerts) ? (doc.alerts as Alert[]) : [];
  const on = doc.alertsEnabled !== false;
  if (on && alerts.length === 0) return [];
  const names = alerts.map(({ name }) => String(name ?? "")).join(", ");
  return [
    {
      id: "alertsEnabled",
      label: t("alerts_enabled"),
      value: [onOff(t, on), names].filter(Boolean).join(" · "),
      back: () => void facade.preferences.set("alertsEnabled", !on),
      backLabel: t(on ? "alert_turn_off" : "alert_turn_on"),
    },
  ];
}

function integrationLines({ doc, t, facade }: Told): InUseProps[] {
  const enabled = (doc.integrationsEnabled ?? {}) as Record<string, boolean>;
  const off = Object.keys(enabled).filter((id) => enabled[id] === false);
  if (off.length === 0) return [];
  const names = new Map(
    integrationGroups(facade, t).flatMap(({ entries }) => entries.map((e) => [e.id, e.name])),
  );
  return [
    {
      id: tabTarget("integrations"),
      label: off.map((id) => names.get(id) ?? id).join(", "),
      value: onOff(t, false),
      back: () => void facade.preferences.setFields({ integrationsEnabled: {} }),
      backLabel: t("alert_turn_on"),
    },
  ];
}

function bindingLines(at: Told): InUseProps[] {
  const { doc, t, facade } = at;
  // The card's combinations as saved, also while the one switch over them is off.
  const each = { ...doc, cardActionShortcutsEnabled: true };
  const buttons = buttonBindings(each);
  const keys = keyBindings(each);
  const isOwn = (action: BindingAction) =>
    buttons[action] !== DEFAULT_BUTTONS[action] || keys[action] !== DEFAULT_KEYS[action];
  const lineOf = (action: BindingAction): InUseProps => {
    const combos = [buttonText(buttons[action]) || onOff(t, false), keyText(keys[action])];
    return {
      id: tabTarget("bindings"),
      label: t(ACTION_TEXTS[action]),
      value: combos.filter(Boolean).join(" · "),
      back: () =>
        void facade.preferences.resetBindings(
          { [action]: DEFAULT_BUTTONS[action] },
          { [action]: DEFAULT_KEYS[action] },
        ),
      backLabel: t("binding_reset"),
    };
  };
  return [
    ...told(at, "cardActionShortcutsEnabled", "card_action_shortcuts_enabled", true),
    ...[...CARD_ACTIONS, ...navActions(doc)].filter(isOwn).map(lineOf),
  ];
}

const suggestionLines = (at: Told) => [
  ...told(at, "templateSuggestionsEnabled", "settings_statistics_suggest_on_create"),
  ...told(at, "removalSuggestionsEnabled", "settings_statistics_suggest_removal"),
];

const developerLines = (at: Told) => [
  ...told(at, "debugOverlayEnabled", "dev_overlay_title"),
  ...told(at, "verboseLoggingEnabled", "settings_advanced_verbose_title"),
];

const LINES: Readonly<Record<string, (at: Told) => InUseProps[]>> = {
  alerts: alertLines,
  integrations: integrationLines,
  bindings: bindingLines,
  suggestions: suggestionLines,
  advanced: (at) => told(at, "devModeEnabled", "dev_mode_title"),
  developer: developerLines,
};

/** What of a tab above the document's level is in use, one line each. */
export function useToldTab(doc: Doc): (tab: string) => readonly InUseProps[] {
  const { facade } = useScreen();
  const t = useTexts();
  return (tab) => {
    if (!levelAbove(doc, "pages", tabTarget(tab))) return [];
    return LINES[tab]?.({ doc, t, facade }) ?? [];
  };
}

export const ToldTab = ({ lines }: { lines: readonly InUseProps[] }) =>
  lines.map((line) => <InUse key={`${line.id} ${line.label}`} {...line} />);
