// The pages' search: the settings' tabs and groups with the level or mode a hidden one waits for,
// and the documentation's lines.
import { useEffect, useMemo, useRef } from "react";
import { type Hit, type SearchIndexOptions, searchIndex, type Target } from "../../search/search";
import { developerMode } from "../../settings/controls";
import { isLevelField, levelShowing } from "../../settings/level";
import type { Presentation } from "../facade";
import { levelFound } from "../panel/level";
import { useScreen } from "../screen";
import { englishTexts, type Found } from "../search-field";
import type { Translate } from "../texts";
import type { PageSearch } from "./page";
import { alertTargets, hidingModes, settingsTargets } from "./targets";

const MOST = 12;

type Doc = Record<string, unknown>;

const MODE_LABELS: Readonly<Record<string, string>> = { devModeEnabled: "dev_mode_title" };

// A target the interface level alone hides is reached by switching the level; one that also waits
// for another mode names that mode, whose switch is on another tab.
function foundOf(hit: Hit, t: Translate, doc: Doc, plugins: boolean, facade: Presentation): Found {
  const modes = hidingModes(doc, hit.target, plugins);
  if (modes.length === 0) return landing(hit);
  const other = modes.find(([field]) => !isLevelField(field));
  if (!other) return levelFound(hit, t, facade, levelShowing(modes, doc));
  return { hit, mark: t("search_needs_mode_on", { mode: t(MODE_LABELS[other[0]] ?? other[0]) }) };
}

const landing = (hit: Hit): Found => ({
  hit,
  seek: { path: hit.target.path, target: hit.target.focus },
});

/** A page's search over its targets, every hit landing where it points; `technical` matches
 *  the fields' own names while it holds. */
export function usePageSearch(
  t: Translate,
  targets: () => Target[],
  placeholder: string,
  technical = false,
  entities?: SearchIndexOptions["entities"],
): PageSearch {
  const held = useRef(technical);
  held.current = technical;
  const index = useMemo(
    () =>
      searchIndex({
        targets,
        entities,
        texts: () => ({ user: t, english: englishTexts }),
        technical: () => held.current,
        limit: MOST,
      }),
    [t, targets, entities],
  );
  useEffect(() => index.dropTexts(), [index, technical]);
  return { index, placeholder: t(placeholder), found: landing };
}

export function useSettingsSearch(t: Translate, doc: Doc, plugins: boolean): PageSearch {
  const { facade } = useScreen();
  const current = useRef(doc);
  current.current = doc;
  const entities = useMemo(() => ({ alert: () => alertTargets(current.current) }), []);
  const search = usePageSearch(
    t,
    settingsTargets,
    "search_settings_placeholder",
    developerMode(doc),
    entities,
  );
  const { index } = search;
  useEffect(() => index.dropEntities("alert"), [index, doc.alerts]);
  return { ...search, found: (hit) => foundOf(hit, t, doc, plugins, facade) };
}
