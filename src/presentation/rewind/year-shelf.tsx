// The shelf of the year's games the last card offers on X: made first on the Home, then edited.
import { shelfDraftOf } from "../../editor/templates";
import { openEditor } from "../editor/editor";
import { useDoc } from "../pages/page";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import type { Wording } from "./figures";
import { yearGames } from "./views";

type Doc = Record<string, unknown>;

// A condition keeps at most this many values.
const MOST = 64;

/** The id the year's shelf is kept under, so the recap finds it again, edited or not. */
export const yearShelfId = (year: number) => `rewind-${year}`;

/** The games the recap shows for its year, as a shelf of those apps in the recap's order. */
export function yearShelfOf(w: Wording): Doc {
  const apps = yearGames(w)
    .flatMap((e) => (e.appId === undefined ? [] : [e.appId]))
    .slice(0, MOST);
  const source = {
    type: "filter",
    filter: {
      condition: {
        match: "all",
        conditions: [{ field: "game.appId", operator: "isAnyOf", value: apps }],
      },
    },
  };
  const title = w.t("rewind_shelf_title", { year: w.edition.year });
  return {
    ...shelfDraftOf(title, source, () => 0),
    id: yearShelfId(w.edition.year),
    limit: Math.max(1, apps.length),
    sort: "manual",
    sortReverse: false,
    manualOrder: apps,
  };
}

/** The shelf kept for the year, if any. */
export function yearShelf(doc: Doc | undefined, year: number): Doc | undefined {
  const shelves = Array.isArray(doc?.shelves) ? (doc.shelves as Doc[]) : [];
  return shelves.find((s) => s.id === yearShelfId(year));
}

async function makeYearShelf(screen: Screen, w: Wording): Promise<void> {
  const row = await screen.facade.commands.addFirst(yearShelfOf(w));
  if (row) toast(screen, "success", w.t("toast_shelf_created"), "shelves");
}

/** What X does on the last card, with its footer text: makes the year's shelf, or opens the one
 *  kept in its editor, leaving the story. */
export function useYearShelf(w: Wording, close: () => void) {
  const screen = useScreen();
  const t = useTexts();
  const kept = yearShelf(useDoc(), w.edition.year);
  if (!kept) return { label: t("rewind_create_shelf"), run: () => void makeYearShelf(screen, w) };
  const edit = () => {
    close();
    openEditor(screen, kept, { kind: "shelf", mode: "edit" });
  };
  return { label: t("edit_shelf"), run: edit };
}
