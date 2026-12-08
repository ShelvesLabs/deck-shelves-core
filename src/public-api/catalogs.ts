// The catalogs the public API lists: the rule kinds, the shelf templates and the shortcuts, from the
// same tables the editors and the bindings use. Each call hands out copies.
import type {
  PublicKeyboardShortcut,
  PublicShelfSource,
  PublicShelfTemplate,
  PublicShortcut,
  PublicTriggerKind,
} from "@deck-shelves/api";
import { ACTIONS, DEFAULT_BUTTONS, keyBindings } from "../bindings/bindings";
import { RULE_CATEGORIES } from "../editor/rules";
import { ONLINE_TEMPLATES, SHELF_TEMPLATES, type ShelfTemplate } from "../editor/templates";

type Doc = Readonly<Record<string, unknown>>;

export function triggerCatalog(): PublicTriggerKind[] {
  return RULE_CATEGORIES.flatMap((category) =>
    category.kinds.map((k) => ({
      kind: k.kind,
      category: category.id,
      categoryTitleKey: `visibility_cat_${category.id}`,
      ...(k.defaults ? { defaults: structuredClone(k.defaults) } : {}),
      invertible: k.inverse === true,
    })),
  );
}

const templateOf =
  (online: boolean) =>
  (t: ShelfTemplate): PublicShelfTemplate => ({
    id: t.id,
    titleKey: t.title,
    category: t.category,
    requiresOnline: online,
    ...(t.sort ? { defaultSort: t.sort } : {}),
    source: structuredClone(t.source) as PublicShelfSource,
  });

export const shelfTemplates = (): PublicShelfTemplate[] => [
  ...SHELF_TEMPLATES.map(templateOf(false)),
  ...ONLINE_TEMPLATES.map(templateOf(true)),
];

const savedButtons = (doc: Doc) =>
  typeof doc.buttonBindings === "object" && doc.buttonBindings !== null
    ? (doc.buttonBindings as Doc)
    : {};

/** The saved combination when it is text, else the default, even for an action turned off. */
export function shortcuts(doc: Doc): PublicShortcut[] {
  const saved = savedButtons(doc);
  return ACTIONS.map((action) => {
    const value = saved[action];
    const combo = typeof value === "string" && value ? value : DEFAULT_BUTTONS[action];
    return { action, defaultCombo: DEFAULT_BUTTONS[action], combo };
  });
}

export function keyboardShortcuts(doc: Doc): PublicKeyboardShortcut[] {
  const keys = keyBindings(doc as Record<string, unknown>);
  return ACTIONS.map((action) => ({ action, combo: keys[action] }));
}
