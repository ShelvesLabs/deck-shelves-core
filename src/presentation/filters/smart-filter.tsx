// A smart shelf's fields over a saved smart filter: the draft the editor opens on, what only a
// smart shelf shows, the title and the save of the filter itself.
import type { ReactNode } from "react";
import type { EditorChoices } from "../../editor/choices";
import { type SmartDraft, smartDraft, withSmartFilter } from "../../editor/smart-draft";
import { filterName } from "../../shelves/saved-filters";
import type { Screen } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";

type Doc = Record<string, unknown>;

/** The draft the editor opens on, with a saved smart filter applied when the opening gives one. */
export function firstDraft(shelf: Doc, opening: { apply?: Doc }, choices: EditorChoices) {
  const draft: SmartDraft = smartDraft(shelf, choices);
  return opening.apply ? withSmartFilter(draft, opening.apply, choices) : draft;
}

/** What only a smart shelf shows; a saved smart filter saves none of it. */
export function ShelfOnly(p: { when: boolean; children: ReactNode }) {
  return p.when ? p.children : null;
}

/** The shelf's title, or a saved smart filter's: a new one, or the one of this id. */
export function smartEditorHeading(t: Translate, filterId: string | undefined, name: string) {
  if (filterId === undefined) return t("editing", { name });
  return filterId ? t("filter_edit_smart_title", { name }) : t("filter_new_smart");
}

export function nameNote(t: Translate, refused: number) {
  return refused ? { text: t("filter_name_required"), times: refused } : undefined;
}

/** Writes the filter in one save and toasts it; false, saving nothing, for an empty name. */
export function storeSmartFilter(screen: Screen, id: string, name: string, fields: Doc): boolean {
  if (!filterName(name)) return false;
  const { savedFilters } = screen.facade;
  const t = screen.texts.current();
  const saved = id
    ? savedFilters.update("savedSmartFilters", id, name, fields)
    : savedFilters.save("savedSmartFilters", name, fields).then((entry) => entry !== undefined);
  void saved.then((done) => {
    if (done) toast(screen, "success", t("toast_filter_saved"), "filters");
  });
  return true;
}
