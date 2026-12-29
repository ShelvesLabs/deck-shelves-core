// The panel's sections and rows as the search finds them: each with its text, the section and row
// above it and what it needs on to be drawn. The panel marks each one it draws with the same id.
import type { Target } from "../../search/search";
import { type Control, CONTROLS, type Need } from "../../settings/control-list";
import { levelUnmet } from "../../settings/controls";
import { type InterfaceLevel, isLevelField, levelShowing } from "../../settings/level";
import type { Landing } from "../search-field";

type Doc = Record<string, unknown>;

const SECTION = "section:";
const FOUND = Object.entries(CONTROLS).filter(([, control]) => control.panel && control.label);
const SECTIONS = FOUND.filter(([id]) => id.startsWith(SECTION));
const ROWS = FOUND.filter(([id]) => !id.startsWith(SECTION));

// Fields that read as on until the user turns them off.
const ON_UNLESS_OFF = new Set([
  "gameContextMenuEnabled",
  "updateNotifyEnabled",
  "onlineHideOwnedGames",
]);

const isOn = (doc: Doc, field: string) =>
  ON_UNLESS_OFF.has(field) ? doc[field] !== false : doc[field] === true;

export const sectionTarget = (id: string) => `${SECTION}${id}`;
export const rowTarget = (key: string) => `row:${key}`;

/** The field of a row's target. */
export const rowOf = (target: Target): string => target.id.replace(/^row:/, "");

const sectionIdOf = (target: Target) =>
  (target.id.startsWith(SECTION) ? target.id : target.path[0])?.replace(/^section:/, "");

const unmetSwitches = (doc: Doc, { needs = [] }: Control) =>
  needs.filter(([field, on]) => isOn(doc, field) !== on);

function unmetByRow(doc: Doc, id: string): readonly Need[] {
  const control = CONTROLS[id] ?? {};
  const level = levelUnmet(doc, "panel", id);
  // A switch its own level leaves out is reached by that level first.
  const switches = unmetSwitches(doc, control).flatMap((need) => [
    ...levelUnmet(doc, "panel", need[0]),
    need,
  ]);
  return control.switchFirst ? [...switches, ...level] : [...level, ...switches];
}

/** What keeps a target from being drawn, its section's needs first. */
function unmetNeeds(doc: Doc, target: Target): readonly Need[] {
  const section = sectionTarget(sectionIdOf(target) ?? "");
  const held = [
    ...unmetSwitches(doc, CONTROLS[section] ?? {}),
    ...levelUnmet(doc, "panel", section),
  ];
  return target.id === section ? held : [...held, ...unmetByRow(doc, rowOf(target))];
}

/** The row that controls a target the document leaves undrawn: the first need that does not
 *  hold, unless the interface level holds it back first. */
export function controllingRow(doc: Doc, target: Target): string | undefined {
  const [first] = unmetNeeds(doc, target);
  return first && !isLevelField(first[0]) ? rowTarget(first[0]) : undefined;
}

/** The interface level that draws a target, when the level is the first thing that holds it
 *  back. */
export function levelFor(doc: Doc, target: Target): InterfaceLevel | undefined {
  const unmet = unmetNeeds(doc, target);
  if (!unmet[0] || !isLevelField(unmet[0][0])) return undefined;
  return levelShowing(
    unmet.filter(([field]) => isLevelField(field)),
    doc,
  );
}

const pathOf = ({ section, under }: Control) => [
  ...(section ? [sectionTarget(section)] : []),
  ...(under ? [rowTarget(under)] : []),
];

/** Where a pick lands on a declared row, or on a section, which it opens. */
export const landingOf = (id: string): Landing =>
  id.startsWith(SECTION)
    ? { path: [id], target: id }
    : { path: pathOf(CONTROLS[id] ?? {}), target: rowTarget(id) };

const asTarget = (c: Control, id: string, alias: string): Target => ({
  id,
  label: c.label,
  description: c.description,
  keywords: c.keywords,
  aliases: [alias],
  path: pathOf(c),
  focus: id,
});

const ROW_IDS = new Set(ROWS.map(([field]) => field));

/** Whether the search finds the row that saves this field. */
export const isRowTarget = (field: string) => ROW_IDS.has(field);

/** The panel's sections and rows, in the order it draws them. */
export function panelTargets(): Target[] {
  return [
    ...SECTIONS.map(([id, c]) => asTarget(c, id, id.slice(SECTION.length))),
    ...ROWS.map(([field, c]) => asTarget(c, rowTarget(field), field)),
  ];
}

export type EntityKind = "shelf" | "smart" | "profile";

export const entityTarget = (kind: EntityKind, id: string) => `${kind}:${id}`;

// The key that hides a kind's whole list in the panel, where it has one.
const LIST_KEYS: Partial<Record<string, string>> = { profile: "profileList" };

interface Named {
  readonly id?: unknown;
  readonly title?: unknown;
  readonly name?: unknown;
}

const nameOf = (entry: Named) => {
  const name = typeof entry.title === "string" ? entry.title : entry.name;
  return typeof name === "string" && name.trim() ? name : undefined;
};

function entitiesOf(list: unknown, kind: EntityKind, section: string): Target[] {
  const entries = (Array.isArray(list) ? list : []) as Named[];
  return entries.flatMap((entry) => {
    const name = nameOf(entry);
    if (typeof entry.id !== "string" || !name) return [];
    const id = entityTarget(kind, entry.id);
    return [{ id, name, path: [sectionTarget(section)], focus: id }];
  });
}

/** The entities the panel lists, by kind, read from the document when asked. */
export function panelEntities(doc: () => Doc): Record<EntityKind, () => Target[]> {
  const smartSection = () => (doc().unifiedListEnabled === true ? "shelves" : "smart");
  return {
    shelf: () => entitiesOf(doc().shelves, "shelf", "shelves"),
    smart: () => entitiesOf(doc().smartShelves, "smart", smartSection()),
    profile: () => entitiesOf(doc().profiles, "profile", "profiles"),
  };
}

/** The keys a target is hidden by in the panel: its section's and its own. */
export function hideKeysOf(target: Target): { section?: string; row?: string } {
  const field = rowOf(target);
  const own = isRowTarget(field)
    ? (CONTROLS[field]?.hideKey ?? field)
    : LIST_KEYS[target.id.split(":")[0] ?? ""];
  return { section: sectionIdOf(target), row: own };
}
