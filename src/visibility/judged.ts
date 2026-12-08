// The rule trees the core judges now, and the fields their kinds read: a shelf's visibility, pin
// and collapse rules while the Home weighs it, and the profiles' triggers while they are on.
import type { RuleDefinition } from "../shelves/aliases";
import { fieldsIn } from "../shelves/outside";

type Doc = Readonly<Record<string, unknown>>;

const listOf = (doc: Doc, key: string): Doc[] =>
  Array.isArray(doc[key]) ? (doc[key] as Doc[]).filter((item) => !!item) : [];

const weighed = (shelf: Doc) => shelf.enabled !== false && shelf.hidden !== true;

function shelfTrees(doc: Doc): unknown[] {
  const smart = doc.smartShelvesEnabled === true ? listOf(doc, "smartShelves") : [];
  const collapse = doc.autoCollapseEnabled === true;
  return [...listOf(doc, "shelves"), ...smart]
    .filter(weighed)
    .flatMap((shelf) => [
      shelf.visibility,
      shelf.autoPin,
      collapse ? shelf.autoCollapse : undefined,
    ]);
}

const triggerTrees = (doc: Doc): unknown[] => [
  ...listOf(doc, "profiles").map((profile) => profile.trigger),
  doc.factoryProfileTrigger,
];

export function judgedTrees(doc: Doc): unknown[] {
  return [
    ...(doc.enabled === true ? shelfTrees(doc) : []),
    ...(doc.profileTriggersEnabled === true ? triggerTrees(doc) : []),
  ];
}

const kindsOf = (tree: unknown): string[] => {
  const rules = (tree as { rules?: unknown } | undefined)?.rules;
  return Array.isArray(rules) ? rules.map((rule) => String(rule?.kind ?? "")) : [];
};

/** The fields the trees' rule kinds read, their evidence included. */
export function ruleFields(
  trees: readonly unknown[],
  rules: Readonly<Record<string, RuleDefinition>>,
): Set<string> {
  const out = new Set<string>();
  for (const kind of trees.flatMap(kindsOf)) {
    fieldsIn(rules[kind]?.condition, out);
    fieldsIn(rules[kind]?.evidence, out);
  }
  return out;
}
