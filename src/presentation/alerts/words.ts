// How the screens word an alert: its state, its toast and a line of its history.
import type { AlertState } from "../../alerts/alerts";
import type { HistoryEntry } from "../../alerts/records";
import type { AlertToast } from "../../alerts/telling";
import type { Translate } from "../texts";

const SHOWN_GAMES = 3;

const STATE_TEXTS = {
  off: "alert_state_off",
  waiting: "alert_state_waiting",
  behind: "alert_state_behind",
  needs_online: "alert_state_needs_online",
  too_many: "alert_state_too_many",
  target_missing: "alert_state_target_missing",
} as const;

const UNAVAILABLE = new Set(["error", "offline", "absent", "loading"]);

function unavailableText(t: Translate, state: string): string {
  return t(`alert_unavailable_${UNAVAILABLE.has(state) ? state : "error"}`);
}

export function stateText(t: Translate, state: AlertState, ago: (ms: number) => string): string {
  if (state.kind === "stopped")
    return t("alert_state_stopped", { reason: t(`alert_stop_${state.reason}`) });
  if (state.kind === "checked") return t("alert_state_checked", { ago: ago(state.at) });
  if (state.kind === "unavailable")
    return t("alert_state_unavailable", { reason: unavailableText(t, state.state) });
  return t(STATE_TEXTS[state.kind]);
}

/** Up to three names, then "+N more" for the rest of `total`. */
export function namesLine(t: Translate, names: readonly string[], total = names.length): string {
  const shown = names.slice(0, SHOWN_GAMES).join(", ");
  const rest = total - Math.min(names.length, SHOWN_GAMES);
  return rest > 0 ? `${shown} ${t("alert_toast_more_games", { count: rest })}` : shown;
}

export function toastBody(t: Translate, toast: AlertToast): string {
  const parts = [
    toast.entries.length > 0 ? namesLine(t, toast.entries) : "",
    toast.exits.length > 0 ? t("alert_toast_left", { names: namesLine(t, toast.exits) }) : "",
    toast.more > 0 ? t("alert_toast_more_alerts", { count: toast.more }) : "",
  ];
  return `${toast.name}: ${parts.filter(Boolean).join(" · ")}`;
}

export function historyLine(t: Translate, entry: HistoryEntry): string {
  const names = namesLine(
    t,
    entry.games.map((g) => g.name),
    entry.count,
  );
  return entry.kind === "exit" ? t("alert_toast_left", { names }) : names;
}
