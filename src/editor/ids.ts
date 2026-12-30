// The ids the editors know, as data without the screens, so an edition can check its documentation
// against them.
import { OFFICIAL_RECIPES } from "../registry/official";
import { RETIRED_MODES } from "../settings/retired";
import { BUILT_IN_LISTS } from "./choices";
import { offeredTemplates, SMART_TEMPLATES } from "./templates";

const OFFLINE_TEMPLATES = offeredTemplates(false);

/**
 * The ids the shelf editors offer, as plain lists: built-in sources, smart recipes (retired ones
 * apart) and the templates.
 */
export const EDITOR_IDS = {
  builtInSources: BUILT_IN_LISTS.map((choice) => choice.id),
  /** Every recipe a smart shelf may hold, `custom` among them, in the order the core registers. */
  smartRecipes: [...OFFICIAL_RECIPES],
  /** Recipes a document may still name, read as the recipe that replaced them. */
  retiredSmartRecipes: Object.keys(RETIRED_MODES),
  shelfTemplates: OFFLINE_TEMPLATES.map((template) => template.id),
  /** The templates offered only while the online features are on. */
  onlineTemplates: offeredTemplates(true)
    .filter((template) => !OFFLINE_TEMPLATES.includes(template))
    .map((template) => template.id),
  smartTemplates: SMART_TEMPLATES.map((template) => template.recipe),
} as const;
