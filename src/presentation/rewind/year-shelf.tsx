// The shelf of the year's games the last card offers: made first on the Home, or opened once kept.
import { ShButton } from "@shelveslabs/ui";
import type { ReactNode } from "react";
import { shelfDraftOf } from "../../editor/templates";
import { PLAYED_YEARS } from "../../providers/played";
import { openEditor } from "../editor/editor";
import { useDoc } from "../pages/page";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";

type Doc = Record<string, unknown>;

/** The games played in the year, as the play history holds them, the last played first. */
export const yearSource = (year: number) => ({
  type: "filter",
  filter: {
    sort: "recent",
    condition: {
      match: "all",
      conditions: [{ field: PLAYED_YEARS, operator: "hasAnyOf", value: [String(year)] }],
    },
  },
});

interface FilterSource {
  readonly type?: unknown;
  readonly filter?: { readonly condition?: { readonly conditions?: unknown } };
}

const namesOnly = (year: string) => (c: unknown) => {
  const { field, value } = (c ?? {}) as { field?: unknown; value?: unknown };
  return field === PLAYED_YEARS && JSON.stringify(value) === JSON.stringify([year]);
};

// A shelf keeps the year while its filter tests the launches of that year alone, edited or not.
function holdsYear(shelf: Doc, year: string): boolean {
  const source = (shelf.source ?? {}) as FilterSource;
  const conditions = source.type === "filter" ? source.filter?.condition?.conditions : undefined;
  return Array.isArray(conditions) && conditions.some(namesOnly(year));
}

/** The shelf kept for the year, if any. */
export function yearShelf(doc: Doc | undefined, year: number): Doc | undefined {
  const shelves = Array.isArray(doc?.shelves) ? (doc.shelves as Doc[]) : [];
  return shelves.find((s) => holdsYear(s, String(year)));
}

async function makeYearShelf(screen: Screen, year: number): Promise<void> {
  const t = screen.texts.current();
  const random = screen.facade.ports.environment?.random ?? Math.random;
  const draft = shelfDraftOf(t("rewind_shelf_title", { year }), yearSource(year), random);
  const row = await screen.facade.commands.addFirst(draft);
  if (row) toast(screen, "success", t("toast_shelf_created"), "shelves");
}

/** Makes the year's shelf, or opens the one kept, leaving the story for its editor. */
export function useYearShelfButton(year: number, close: () => void): ReactNode {
  const screen = useScreen();
  const t = useTexts();
  const kept = yearShelf(useDoc(), year);
  if (!kept) {
    const make = () => void makeYearShelf(screen, year);
    return <ShButton onActivate={make}>{t("rewind_create_shelf")}</ShButton>;
  }
  const open = () => {
    close();
    openEditor(screen, kept, { kind: "shelf", mode: "edit" });
  };
  return <ShButton onActivate={open}>{t("rewind_open_shelf")}</ShButton>;
}
