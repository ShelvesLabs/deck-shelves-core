// The settings a screen row changes one at a time, checked against the table, with the fields a few
// of them change along. Each change saves the whole document once; a value equal to the shown one
// saves nothing.
import type { Logger } from "../ports";
import { hiddenRowKeys, LEVEL_ROW, levelRowHidden } from "./level";
import type { SettingsDocument } from "./model";
import { TABLE } from "./table";

export interface PreferencesStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

/** The areas the notifications switch silences when turned off with none chosen. */
export const NOTIFICATION_AREAS = [
  "shelves",
  "profiles",
  "filters",
  "triggers",
  "cloudSync",
  "update",
  "alerts",
] as const;

type Doc = Record<string, unknown>;

/** A shelf the Home draws: enabled and not hidden. */
export const isVisibleShelf = (shelf: unknown): boolean => {
  const row = shelf as Doc;
  return Boolean(row.enabled) && !row.hidden;
};

// Undefined when the table refuses the value for the field.
function checked(field: string, value: unknown): { value: unknown } | undefined {
  const rule = TABLE.fields[field];
  if (!rule) return undefined;
  if (rule.values) {
    if (value === null && rule.default === undefined) return { value };
    return typeof value === "string" && rule.values.includes(value) ? { value } : undefined;
  }
  if (rule.min !== undefined || rule.max !== undefined) {
    if (value === null && rule.default === undefined) return { value };
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    const low = rule.min ?? -Infinity;
    const high = rule.max ?? Infinity;
    return { value: Math.max(low, Math.min(high, Math.round(value))) };
  }
  if (typeof rule.default === "boolean" || typeof value === "boolean")
    return typeof value === "boolean" ? { value } : undefined;
  return { value };
}

// The fields a change brings along, so the document stays whole: modes that exclude each other, the
// list a switch needs, the dismissed update a new choice forgets.
function alongWith(doc: Doc, field: string, value: unknown): Doc | undefined {
  switch (field) {
    case "hideRecents":
      if (value === true && !(doc.shelves as unknown[] | undefined)?.some(isVisibleShelf))
        return undefined;
      return {};
    case "notificationsDisabled": {
      const areas = doc.notificationsDisabledAreas as unknown[] | undefined;
      return value === true && !areas?.length
        ? { notificationsDisabledAreas: [...NOTIFICATION_AREAS] }
        : {};
    }
    case "updateNotifyEnabled":
      return value === true ? { updateNotifyDismissedVersion: undefined } : {};
    case "betaChannelEnabled":
      return { updateNotifyDismissedVersion: undefined };
    case "lightModeEnabled":
      return value === true ? { advancedModeEnabled: false } : {};
    case "advancedModeEnabled":
      return value === true ? { lightModeEnabled: false } : {};
    case "onlineHideOwnedGames":
      return value === false ? { onlineHideOwnedNonSteam: false } : {};
    default:
      return {};
  }
}

const listedIn = (doc: Doc, field: string): string[] =>
  Array.isArray(doc[field]) ? (doc[field] as string[]) : [];

const KEPT_BINDINGS = new Set(["navSearch", "navSideNav"]);

const unchanged = (doc: Doc, patch: Doc) =>
  Object.entries(patch).every(
    ([field, value]) => JSON.stringify(doc[field]) === JSON.stringify(value),
  );

const sameList = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

export function preferences(store: PreferencesStore, log?: Logger) {
  const save = (patch: Doc) => {
    const doc = store.current();
    log?.debug("settings: changed", { fields: Object.keys(patch) });
    return doc ? store.save({ ...doc, ...patch }) : Promise.resolve(false);
  };

  function toggleListed(field: string, item: string, listed: boolean): Promise<boolean> {
    const doc = store.current();
    if (!doc) return Promise.resolve(false);
    const current = Array.isArray(doc[field]) ? (doc[field] as string[]) : [];
    if (current.includes(item) === listed) return Promise.resolve(false);
    const next = listed ? [...current, item] : current.filter((x) => x !== item);
    return save({ [field]: next });
  }

  function hideLevelRow(hidden: boolean): Promise<boolean> {
    const doc = store.current();
    const current = doc ? listedIn(doc, "qamHiddenToggles") : [];
    if (!doc || hiddenRowKeys(current).includes(LEVEL_ROW) === hidden)
      return Promise.resolve(false);
    return save({ qamHiddenToggles: levelRowHidden(current, hidden) });
  }

  return {
    /** Sets one preference; false when nothing was saved. */
    set(field: string, value: unknown): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      const allowed = checked(field, value);
      if (!doc || !allowed || doc[field] === allowed.value) return Promise.resolve(false);
      const along = alongWith(doc, field, allowed.value);
      if (!along) return Promise.resolve(false);
      return save({ [field]: allowed.value, ...along });
    },

    /** Sets several number preferences at once, as a size group does; nothing when all equal. */
    setValues(values: Readonly<Record<string, number | null>>): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      if (!doc || Object.entries(values).every(([k, v]) => doc[k] === v))
        return Promise.resolve(false);
      return save(values);
    },

    /** Several fields in one save, each checked as `set` checks it; nothing when one is refused
     *  or all are equal. */
    setFields(values: Readonly<Record<string, unknown>>): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      const allowed = Object.entries(values).map(([field, value]) => ({
        field,
        ok: checked(field, value),
      }));
      if (!doc || allowed.some(({ ok }) => !ok)) return Promise.resolve(false);
      const patch = Object.fromEntries(allowed.map(({ field, ok }) => [field, ok?.value]));
      return unchanged(doc, patch) ? Promise.resolve(false) : save(patch);
    },

    /** Silences one notification area, or lets it toast again. */
    silence(area: string, silenced: boolean): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      const current = (doc.notificationsDisabledAreas as string[] | undefined) ?? [];
      if (current.includes(area) === silenced) return Promise.resolve(false);
      const next = silenced ? [...current, area] : current.filter((a) => a !== area);
      return save({ notificationsDisabledAreas: next.length ? next : undefined });
    },

    /** Hides a panel row by its key; the Enabled row stays. */
    hideRow(key: string, hidden: boolean): Promise<boolean> {
      if (key === "enabled") return Promise.resolve(false);
      return key === LEVEL_ROW
        ? hideLevelRow(hidden)
        : toggleListed("qamHiddenToggles", key, hidden);
    },

    hideSection: (id: string, hidden: boolean) => toggleListed("qamHiddenSections", id, hidden),

    dismissUpdate(version: string): Promise<boolean> {
      const doc = store.current();
      return !doc || doc.updateNotifyDismissedVersion === version
        ? Promise.resolve(false)
        : save({ updateNotifyDismissedVersion: version });
    },

    acceptOnlinePrivacy(): Promise<boolean> {
      const doc = store.current();
      return !doc || doc.onlinePrivacyAccepted === true
        ? Promise.resolve(false)
        : save({ onlinePrivacyAccepted: true });
    },

    /** A plugin registration on or off: off is listed as false, on is left out. */
    setIntegration(id: string, on: boolean): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      const current = (doc.integrationsEnabled ?? {}) as Record<string, boolean>;
      if ((current[id] !== false) === on) return Promise.resolve(false);
      const next = { ...current };
      if (on) delete next[id];
      else next[id] = false;
      return save({ integrationsEnabled: next });
    },

    /** An action's controller or keyboard combination; null clears it, and the search and side
     *  menu keep their controller combination unless given another. */
    setBinding(action: string, combo: string | null, keyboard = false): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      const field = keyboard ? "keyboardBindings" : "buttonBindings";
      const current = (doc[field] ?? {}) as Record<string, string | null>;
      if (!keyboard && KEPT_BINDINGS.has(action) && !combo) return Promise.resolve(false);
      if (action in current && current[action] === combo) return Promise.resolve(false);
      return save({ [field]: { ...current, [action]: combo } });
    },

    setBindingOff(action: string, off: boolean, keyboard = false): Promise<boolean> {
      return toggleListed(
        keyboard ? "keyboardBindingsDisabled" : "buttonBindingsDisabled",
        action,
        off,
      );
    },

    /** The actions' controller and keyboard combinations to the given defaults, all enabled. */
    resetBindings(
      buttons: Readonly<Record<string, string>>,
      keys: Readonly<Record<string, string | null>>,
    ): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      const actions = Object.keys(buttons);
      const without = (field: string) =>
        (Array.isArray(doc[field]) ? (doc[field] as string[]) : []).filter(
          (a) => !actions.includes(a),
        );
      return save({
        buttonBindings: { ...((doc.buttonBindings ?? {}) as Doc), ...buttons },
        buttonBindingsDisabled: without("buttonBindingsDisabled"),
        keyboardBindings: { ...((doc.keyboardBindings ?? {}) as Doc), ...keys },
        keyboardBindingsDisabled: without("keyboardBindingsDisabled"),
      });
    },

    /** The unified list's order; empty ids dropped. */
    setUnifiedOrder(ids: readonly string[]): Promise<boolean> {
      const doc = store.current();
      if (!doc) return Promise.resolve(false);
      const cleaned = ids.filter((id) => typeof id === "string" && id.length > 0);
      const current = Array.isArray(doc.allShelvesOrder) ? (doc.allShelvesOrder as string[]) : [];
      return sameList(current, cleaned)
        ? Promise.resolve(false)
        : save({ allShelvesOrder: cleaned });
    },
  };
}

export type Preferences = ReturnType<typeof preferences>;
