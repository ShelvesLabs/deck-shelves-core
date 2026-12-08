// Drafts and registrations for the editor's tests.
import type { Descriptor } from "../../src/registry/registry";
import { CORE } from "../../src/registry/official";
import { createRegistry } from "../../src/registry/registry";
import { RECIPES } from "../../src/providers/recipes";
import { editorChoices } from "../../src/editor/choices";
import { type DraftContext, type ShelfDraft, shelfDraft } from "../../src/editor/shelf-draft";
import type { Doc } from "../../src/settings/values";

/** The official recipes as the core registers them, and what a test adds as a plugin. */
export function registrations(
  plugins: {
    kind: "smartSource" | "source" | "contextSource" | "orderProvider" | "dataProvider";
    d: Doc;
  }[] = [],
) {
  const registry = createRegistry();
  for (const [id, recipe] of Object.entries(RECIPES))
    registry.register("smartSource", CORE, { id, defaultParams: recipe.defaults } as Descriptor);
  const offs = plugins.map(({ kind, d }) =>
    registry.register(kind, "acme", d as unknown as Descriptor),
  );
  return { registry, choices: editorChoices(registry), offs };
}

export const ctx: DraftContext = { mode: "edit", collections: [], tabs: [], externalSources: [] };

export const shelfOf = (source: unknown, more: Doc = {}): Doc => ({
  id: "s",
  title: "S",
  enabled: true,
  limit: 10,
  source,
  ...more,
});

/** A draft on a filter source with every field at the editor's start. */
export const draftOf = (more: Partial<ShelfDraft> = {}): ShelfDraft => ({
  ...shelfDraft(shelfOf({ type: "filter", filter: { sort: "alphabetical" } }, { limit: 20 }), ctx),
  ...more,
});
