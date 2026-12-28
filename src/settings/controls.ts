// What a document's interface level draws of the declared controls.
import { type ControlLevel, CONTROLS, type Need, type Surface } from "./control-list";

type Doc = Record<string, unknown>;

const NOT_LIGHT: Need = ["lightModeEnabled", false];
const ADVANCED: Need = ["advancedModeEnabled", true];

// Each field is read on its own, so a file with both levels' fields on still leaves out what
// Light leaves out.
const NEEDS: Readonly<Record<ControlLevel, readonly Need[]>> = {
  light: [],
  normal: [NOT_LIGHT],
  "normal-or-advanced": [NOT_LIGHT],
  advanced: [ADVANCED],
  developer: [ADVANCED, ["devModeEnabled", true]],
};

const isMet = (doc: Doc, [field, on]: Need) => (doc[field] === true) === on;

const drawnWhileOn = (doc: Doc, id: string) =>
  CONTROLS[id]?.everyLevelWhileOn === true && doc[id] === true;

/** The fields that keep a control from being drawn on a surface: none for one its level draws, or
 *  for one declared nowhere, as an edition's own row. */
export function levelUnmet(doc: Doc, surface: Surface, id: string): readonly Need[] {
  if (drawnWhileOn(doc, id)) return [];
  const level = CONTROLS[id]?.[surface];
  if (level === "normal-or-advanced" && isMet(doc, ADVANCED)) return [];
  return level ? NEEDS[level].filter((need) => !isMet(doc, need)) : [];
}

/** Whether the document's level draws the control on the surface. */
export const levelDraws = (doc: Doc, surface: Surface, id: string): boolean =>
  levelUnmet(doc, surface, id).length === 0;

/** Whether the document holds developer mode, under which the searches also match the fields' own
 *  names. */
export const developerMode = (doc: Doc) => NEEDS.developer.every((need) => isMet(doc, need));
