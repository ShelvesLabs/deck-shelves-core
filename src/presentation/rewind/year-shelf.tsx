// The shelf of the year's games the last card offers on X: made first on the Home, then edited.
import { shelfDraftOf } from "../../editor/templates";
import { emptyYearShelf, yearShelf, yearShelfType } from "../../rewind/shelf";
import { openEditor } from "../editor/editor";
import { useDoc } from "../pages/page";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import type { Wording } from "./figures";
import { yearGames } from "./views";

type Doc = Record<string, unknown>;

// A condition keeps at most this many values.
const MOST = 64;

const yearApps = (w: Wording) =>
  yearGames(w)
    .flatMap((e) => (e.appId === undefined ? [] : [e.appId]))
    .slice(0, MOST);

const sourceOf = (apps: readonly number[]): Doc => ({
  type: "filter",
  filter: {
    condition: {
      match: "all",
      conditions: [{ field: "game.appId", operator: "isAnyOf", value: apps }],
    },
  },
});

// Those apps in the recap's order.
const orderOf = (apps: readonly number[]): Doc => ({
  limit: Math.max(1, apps.length),
  sort: "manual",
  sortReverse: false,
  manualOrder: apps,
});

/** The games the recap shows for its year, as a shelf of those apps in the recap's order. */
export function yearShelfOf(w: Wording): Doc {
  const apps = yearApps(w);
  const title = w.t("rewind_shelf_title", { year: w.edition.year });
  return {
    ...shelfDraftOf(title, sourceOf(apps), Math.random),
    ...yearShelfType(w.edition.year),
    ...orderOf(apps),
  };
}

// A shelf made when the year had no game takes the games now, keeping the rest of it.
async function filled(screen: Screen, w: Wording, empty: Doc | undefined): Promise<boolean> {
  const { commands } = screen.facade;
  const apps = yearApps(w);
  if (empty) return commands.change(String(empty.id), { source: sourceOf(apps), ...orderOf(apps) });
  return (await commands.addFirst(yearShelfOf(w))) !== undefined;
}

async function makeYearShelf(screen: Screen, w: Wording): Promise<void> {
  const empty = emptyYearShelf(screen.facade.document.current() as Doc | undefined, w.edition.year);
  if (await filled(screen, w, empty))
    toast(screen, "success", w.t("toast_shelf_created"), "shelves");
}

/** What X does on the last card, with its footer text: makes the year's shelf, or opens the one
 *  kept in its editor, leaving the story; nothing while the year has no game for a shelf. */
export function useYearShelf(w: Wording, close: () => void) {
  const screen = useScreen();
  const t = useTexts();
  const kept = yearShelf(useDoc(), w.edition.year);
  if (!kept && yearApps(w).length === 0) return undefined;
  if (!kept) return { label: t("rewind_create_shelf"), act: () => void makeYearShelf(screen, w) };
  const edit = () => {
    close();
    openEditor(screen, kept, { kind: "shelf", mode: "edit" });
  };
  return { label: t("edit_shelf"), act: edit };
}
