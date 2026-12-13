// What the alerts put in the panel: the bell on a row an enabled alert follows, "Add alert" in its
// menu, and the question before deleting an entity alerts follow.
import { ShIcon } from "@shelveslabs/ui";
import type { AlertTarget } from "../../alerts/requests";
import { alertedOn, alertsOn, kindOfList } from "../../alerts/targets";
import type { Screen } from "../screen";
import type { Translate } from "../texts";
import { openAlertDialog } from "./dialog";

type Doc = Record<string, unknown>;

/** The bell after a row's name while an enabled alert follows it. */
export function AlertBell(p: { doc: Doc | undefined; list: string; id: string; label: string }) {
  const kind = kindOfList(p.list);
  if (!kind || !alertedOn(p.doc, kind, p.id)) return null;
  return (
    <span className="ds-nameplate__mark" role="img" aria-label={p.label} title={p.label}>
      <ShIcon name="bell" />
    </span>
  );
}

/** The "Add alert" entry of a row's menu. */
export function addAlertEntry(screen: Screen, t: Translate, list: string, id: string) {
  const kind = kindOfList(list);
  const target: AlertTarget | undefined = kind && { kind, id };
  return {
    id: "alert",
    label: t("alert_add"),
    onSelect: () => openAlertDialog(screen, { target }),
  };
}

/** How many alerts follow an entity of a list. */
export function alertsFollowing(screen: Screen, list: string, id: string): number {
  const kind = kindOfList(list);
  return kind ? alertsOn(screen.facade.document.current(), kind, id) : 0;
}

/** The line a delete question adds for the alerts that go with the entity; none without any. */
export function alertsGoing(screen: Screen, list: string, id: string): string | undefined {
  const count = alertsFollowing(screen, list, id);
  return count > 0 ? screen.texts.current()("alert_delete_with", { count }) : undefined;
}
