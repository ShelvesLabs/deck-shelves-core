// The ids the editors know, read from the domain entry without the screens.
import { describe, expect, it } from "vitest";
import { EDITOR_IDS } from "../../src/index";
import { BUILT_IN_LISTS, SMART_RECIPES } from "../../src/editor/choices";
import { offeredSmartTemplates, offeredTemplates } from "../../src/editor/templates";

describe("the editors' ids as data", () => {
  it("lists the built-in sources, the recipes and the retired ones apart", () => {
    expect(EDITOR_IDS.builtInSources).toEqual(BUILT_IN_LISTS.map((choice) => choice.id));
    expect(EDITOR_IDS.builtInSources).toHaveLength(5);
    expect(EDITOR_IDS.smartRecipes).toHaveLength(34);
    expect(EDITOR_IDS.smartRecipes).toContain("custom");
    expect(SMART_RECIPES.every((id) => EDITOR_IDS.smartRecipes.includes(id))).toBe(true);
    expect(EDITOR_IDS.retiredSmartRecipes).toEqual([
      "long_session_night",
      "never_touched_classics",
      "monthly_spotlight",
      "seasonal_rotation",
    ]);
    expect(EDITOR_IDS.retiredSmartRecipes.some((id) => EDITOR_IDS.smartRecipes.includes(id))).toBe(
      false,
    );
  });

  it("lists the templates the creation dialog offers, in its order", () => {
    const ids = (online: boolean) => offeredTemplates(online).map((template) => template.id);
    expect(EDITOR_IDS.shelfTemplates).toEqual(ids(false));
    expect([...EDITOR_IDS.shelfTemplates, ...EDITOR_IDS.onlineTemplates]).toEqual(ids(true));
    expect(EDITOR_IDS.smartTemplates).toEqual(offeredSmartTemplates(true).map((t) => t.recipe));
  });
});
