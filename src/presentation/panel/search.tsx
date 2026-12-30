// The search field at the top of the panel: its sections, rows and lists found by their texts,
// and a pick that opens the way to the row and focuses it.
import { useContext, useEffect, useMemo, useRef } from "react";
import { placeGives } from "../../panel/place";
import { type Hit, type SearchIndex, searchIndex, type Target } from "../../search/search";
import { developerMode } from "../../settings/controls";
import { hiddenRowKeys, levelFields } from "../../settings/level";
import { englishTexts, type Found, SearchField, type Seek, seekTo } from "../search-field";
import { hiddenWithParents, PanelContext, type PanelView, usePanelView } from "./rows";
import { levelFound } from "./level";
import {
  controllingRow,
  hideKeysOf,
  levelFor,
  panelEntities,
  panelTargets,
  rowOf,
} from "./targets";

const MOST = 8;

type Doc = Record<string, unknown>;

const listed = (doc: Doc, field: string) =>
  Array.isArray(doc[field]) ? (doc[field] as string[]) : [];

/** Whether the panel leaves the target out, by its own key or by a section above it. */
function hiddenInPanel(doc: Doc, target: Target): boolean {
  const { section, row } = hideKeysOf(target);
  const sectionHidden = section !== undefined && listed(doc, "qamHiddenSections").includes(section);
  return (
    sectionHidden ||
    (row !== undefined && hiddenWithParents(row, hiddenRowKeys(listed(doc, "qamHiddenToggles"))))
  );
}

// A target whose row is not drawn lands on the row that controls it.
function drawnOrControlled(hit: Hit, view: PanelView, index: SearchIndex): Found {
  const control = controllingRow(view.doc, hit.target);
  const lands = control ? index.find(control) : hit;
  const mark = control ? view.t("search_needs", { row: lands?.label ?? "" }) : undefined;
  const seek = lands && { path: lands.target.path, target: lands.target.focus };
  return { hit, mark, seek };
}

// A hidden target is reached in the column; one the interface level leaves out, by switching to
// the level that draws it, then as a pick at that level lands.
function foundOf(hit: Hit, view: PanelView, index: SearchIndex, column: boolean): Found {
  const { doc, t, facade } = view;
  if (hiddenInPanel(doc, hit.target))
    return { hit, mark: t("search_in_column"), reachable: column };
  const level = view.stays(rowOf(hit.target)) ? undefined : levelFor(doc, hit.target);
  if (!level) return drawnOrControlled(hit, view, index);
  const there = { ...view, doc: { ...doc, ...levelFields(level) } };
  return levelFound(hit, t, facade, level, drawnOrControlled(hit, there, index).seek);
}

// The index lives while the language does; a kind's entities are read again when its list changes.
function useIndex(view: PanelView): SearchIndex {
  const { t, doc } = view;
  const { ports } = view.facade;
  const current = useRef(doc);
  current.current = doc;
  const index = useMemo(
    () =>
      searchIndex({
        // What the place does not give is not there to find.
        targets: () => panelTargets().filter((target) => placeGives(ports, rowOf(target))),
        entities: panelEntities(() => current.current),
        texts: () => ({ user: t, english: englishTexts }),
        technical: () => developerMode(current.current),
        limit: MOST,
      }),
    [t, ports],
  );
  const developer = developerMode(doc);
  useEffect(() => index.dropTexts(), [index, developer]);
  useEffect(() => index.dropEntities("shelf"), [index, doc.shelves]);
  useEffect(() => index.dropEntities("smart"), [index, doc.smartShelves, doc.unifiedListEnabled]);
  useEffect(() => index.dropEntities("profile"), [index, doc.profiles]);
  return index;
}

export function PanelSearch({ onSeek }: { onSeek: (seek: Seek | undefined) => void }) {
  const { column } = useContext(PanelContext);
  const view = usePanelView();
  const index = useIndex(view);
  const pick = ({ hit, seek }: Found) => {
    if (seek) onSeek(seekTo(seek, () => onSeek(undefined)));
    else column?.reach({ path: hit.target.path, target: hit.target.focus });
  };
  return (
    <SearchField
      index={index}
      placeholder={view.t("search_panel_placeholder")}
      t={view.t}
      found={(hit) => foundOf(hit, view, index, column !== undefined)}
      onPick={pick}
    />
  );
}
