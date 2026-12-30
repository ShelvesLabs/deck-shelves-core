// The game menu's entries about why a game is on its shelf: the recommendation's reason, "Not now"
// and "Why is it here".
import type { AppMenuEntry } from "../../ports";
import type { Recommendation } from "../../recommendations/recommended";
import type { SnoozeSpan } from "../../recommendations/snoozes";
import { levelDraws } from "../../settings/controls";
import type { Stored } from "../../settings/values";
import { recommends, whyOn } from "../recommendation-why";
import type { Screen } from "../screen";
import { toast } from "../toast";
import { openWhyHere } from "./why-here";

/** How long the toast that undoes "Not now" stays. */
export const UNDO_MS = 5000;

// By length; a week is the default, and the focus starts on it.
const DEFAULT_SPAN: SnoozeSpan = "week";
const SPANS: readonly (readonly [SnoozeSpan, string])[] = [
  ["day", "not_now_day"],
  ["week", "not_now_week"],
  ["month", "not_now_month"],
  ["never", "not_now_never"],
];

/** The entries that take the card off its shelf. */
export const SNOOZE_ENTRIES = SPANS.map(([span]) => `ds-card-snooze-${span}`);

const nameOf = (screen: Screen, appId: number) =>
  screen.facade.ports.library?.apps().find((a) => a.appId === appId)?.name ?? "";

function putOff(screen: Screen, r: Recommendation, span: SnoozeSpan) {
  const undo = screen.facade.snoozes.put(r.providerId, r.appId, span);
  const body = screen.texts.current()("not_now_toast", {
    name: nameOf(screen, r.appId) || r.appId,
  });
  toast(screen, "info", body, "recommendations", { durationMs: UNDO_MS, onActivate: undo });
}

function reasonEntry(screen: Screen, doc: Stored, r: Recommendation): AppMenuEntry[] {
  if (!whyOn(doc, "recommendationWhyInMenu")) return [];
  const t = screen.texts.current();
  const label = r.reason
    ? t("recommended_because", { reason: r.reason, from: r.from })
    : t("recommended_by", { from: r.from });
  return [{ id: "ds-card-reason", label, disabled: true }];
}

function snoozeEntry(screen: Screen, r: Recommendation): AppMenuEntry {
  const t = screen.texts.current();
  return {
    id: "ds-card-snooze",
    label: t("menu_not_now"),
    children: SPANS.map(([span, key]) => ({
      id: `ds-card-snooze-${span}`,
      label: t(key),
      onSelect: () => putOff(screen, r, span),
      ...(span === DEFAULT_SPAN ? { initial: true } : {}),
    })),
  };
}

/** The reason and "Not now", for a game a Recommended shelf holds. */
export function recommendationEntries(
  screen: Screen,
  shelf: Stored,
  appId: number,
): AppMenuEntry[] {
  const r = recommends(shelf) ? screen.facade.recommended.why(appId) : undefined;
  if (!r) return [];
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  return [...reasonEntry(screen, doc, r), snoozeEntry(screen, r)];
}

/** "Why is it here", from the level whose editor tells a shelf's sources apart. */
export function whyHereEntry(screen: Screen, shelfId: string, appId: number): AppMenuEntry[] {
  const doc = (screen.facade.document.current() ?? {}) as Stored;
  if (!levelDraws(doc, "editor", "card:whyHere")) return [];
  const label = screen.texts.current()("menu_why_here");
  return [
    {
      id: "ds-card-why",
      label,
      onSelect: () => openWhyHere(screen, shelfId, appId, nameOf(screen, appId)),
    },
  ];
}
