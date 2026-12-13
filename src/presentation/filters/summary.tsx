// The summary line under a saved filter's name: its top conditions as the condition editor heads
// them, a smart filter's recipe first.
import { useCallback } from "react";
import type { Condition } from "../../conditions";
import { filterSummary } from "../../editor/saved-filter";
import { describeCondition, useEditingValue } from "../editor/conditions";
import { nameOf } from "../editor/fields";
import { useScreen, useTexts } from "../screen";

type Doc = Record<string, unknown>;

export function useFilterSummary(): (filter: Doc, smart: boolean) => string {
  const { facade } = useScreen();
  const t = useTexts();
  const editing = useEditingValue();
  const recipeName = useCallback(
    (id: string) => {
      const found = facade.choices.recipes().find((r) => r.id === id);
      if (found) return nameOf(t, found.label, id);
      return facade.choices.isOfficialRecipe(id) ? t(`smart_template_${id}`) : id;
    },
    [facade, t],
  );
  const words = {
    and: t("filter_summary_and"),
    or: t("filter_summary_or"),
    all: t("filter_summary_all"),
  };
  return (filter, smart) =>
    filterSummary(
      filter.condition as Condition | undefined,
      (c) => describeCondition(editing, c),
      words,
      smart ? recipeName(String(filter.mode ?? "")) : undefined,
    );
}
