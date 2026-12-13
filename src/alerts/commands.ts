// The alerts as the document keeps them: saved in one save each, the name trimmed and cut at 64,
// the target's name when left empty; turned on and off; deleted.
import type { SettingsDocument } from "../settings/model";
import { filterName } from "../shelves/saved-filters";
import { type Alert, type AlertTarget, alertsOf, targetName, targetOf } from "./requests";

type Doc = Record<string, unknown>;

interface Store {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

/** What the alert dialog saves. */
export interface AlertDraft {
  readonly name: string;
  readonly target: AlertTarget;
  readonly leaving: boolean;
  readonly enabled: boolean;
  readonly condition?: Doc;
}

/** A new alert's id. */
export const newAlertId = (random: () => number): string =>
  `al_${random().toString(36).slice(2, 10)}`;

function alertOf(doc: SettingsDocument, id: string, draft: AlertDraft): Alert {
  const named = filterName(draft.name) || filterName(targetName(targetOf(doc, draft.target)));
  const { condition, ...rest } = draft;
  return { id, ...rest, name: named, ...(condition ? { condition } : {}) };
}

export function alertCommands(store: Store, random: () => number = Math.random) {
  const write = (doc: SettingsDocument, alerts: readonly Doc[]) => store.save({ ...doc, alerts });
  const change = (id: string, edit: (alert: Alert) => Alert) => {
    const doc = store.current();
    if (!doc || !alertsOf(doc).some((a) => a.id === id)) return Promise.resolve(false);
    return write(
      doc,
      alertsOf(doc).map((a) => (a.id === id ? edit(a) : a)),
    );
  };
  return {
    /** Saves a new alert after the others; its id, or none when nothing was saved. */
    async create(draft: AlertDraft): Promise<string | undefined> {
      const doc = store.current();
      if (!doc) return undefined;
      const alert = alertOf(doc, newAlertId(random), draft);
      return (await write(doc, [...alertsOf(doc), alert])) ? alert.id : undefined;
    },
    /** Writes the draft over a stored alert, its clock aside. */
    update(id: string, draft: AlertDraft): Promise<boolean> {
      const doc = store.current();
      return change(id, (a) => ({ ...alertOf(doc ?? {}, id, draft), updatedAt: a.updatedAt }));
    },
    setEnabled: (id: string, enabled: boolean) => change(id, (a) => ({ ...a, enabled })),
    remove(id: string): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      return write(
        doc,
        alertsOf(doc).filter((a) => a.id !== id),
      );
    },
  };
}

export type AlertCommands = ReturnType<typeof alertCommands>;
