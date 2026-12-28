// The interface level: one choice of Light, Normal or Advanced, kept in 3.4.2's two mode fields so
// a file stays readable by 3.4.2.

type Doc = Record<string, unknown>;

export type InterfaceLevel = "light" | "normal" | "advanced";

export const LEVELS: readonly InterfaceLevel[] = ["light", "normal", "advanced"];

/** The two fields a level is kept in. */
export const LEVEL_FIELDS = ["lightModeEnabled", "advancedModeEnabled"] as const;

/** The panel's key for the level's row. */
export const LEVEL_ROW = "interfaceLevel";

/** The level a document holds; both fields on read as Advanced. */
export function levelOf(doc: Doc): InterfaceLevel {
  if (doc.advancedModeEnabled === true) return "advanced";
  return doc.lightModeEnabled === true ? "light" : "normal";
}

/** The two fields that keep a level, never both on. */
export const levelFields = (level: InterfaceLevel) => ({
  lightModeEnabled: level === "light",
  advancedModeEnabled: level === "advanced",
});

export const isLevelField = (field: string) => (LEVEL_FIELDS as readonly string[]).includes(field);

const ADVANCED_FIELDS = [
  "ownQamTabEnabled",
  "showcaseModeEnabled",
  "screensaverShelvesEnabled",
  "onlineMetadataEnabled",
] as const;

/** The document at Advanced when one of its Advanced options is on, so nothing that runs is out
 *  of the panel's reach. */
export function promotedToAdvanced(doc: Doc): Doc {
  if (levelOf(doc) === "advanced") return doc;
  const on = ADVANCED_FIELDS.some((field) => doc[field] === true);
  return on ? { ...doc, ...levelFields("advanced") } : doc;
}

/** The level that draws what waits for these fields: Advanced when one of them asks for it, or
 *  when the document is already there, Normal otherwise. */
export function levelShowing(
  needs: readonly (readonly [string, boolean])[],
  doc: Doc,
): InterfaceLevel {
  const advanced = needs.some(([field, on]) => field === "advancedModeEnabled" && on);
  return advanced || levelOf(doc) === "advanced" ? "advanced" : "normal";
}

// The level's row is hidden by 3.4.2's keys of the two mode switches, so a downgrade keeps both
// switches hidden and a 3.4.2 file that hid only one still shows the row.
/** The hidden row keys as the panel reads them: the level's row among them while both mode
 *  switches are hidden. */
export function hiddenRowKeys(listed: readonly string[]): readonly string[] {
  return LEVEL_FIELDS.every((key) => listed.includes(key)) ? [...listed, LEVEL_ROW] : listed;
}

/** The hidden row keys once the level's row is hidden or shown again. */
export function levelRowHidden(listed: readonly string[], hidden: boolean): string[] {
  const others = listed.filter((key) => !isLevelField(key));
  return hidden ? [...others, ...LEVEL_FIELDS] : others;
}
