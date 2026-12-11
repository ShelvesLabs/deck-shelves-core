// The pages' search: the settings' tabs and groups with the mode a hidden tab waits for, and the
// documentation's lines.
import { useEffect, useMemo, useRef } from "react";
import { type Hit, searchIndex, type Target } from "../../search/search";
import { englishTexts, type Found } from "../search-field";
import type { Translate } from "../texts";
import type { PageSearch } from "./page";
import { developerMode } from "../panel/targets";
import { hidingMode, settingsTargets } from "./targets";

const MOST = 12;

type Doc = Record<string, unknown>;

const MODE_LABELS: Readonly<Record<string, string>> = {
  lightModeEnabled: "light_mode_enabled",
  advancedModeEnabled: "advanced_mode_enabled",
  devModeEnabled: "dev_mode_title",
};

function foundOf(hit: Hit, t: Translate, doc: Doc, plugins: boolean): Found {
  const mode = hidingMode(doc, hit.target, plugins);
  if (!mode) return landing(hit);
  const [field, on] = mode;
  const label = t(MODE_LABELS[field] ?? field);
  return { hit, mark: t(on ? "search_needs_mode_on" : "search_needs_mode_off", { mode: label }) };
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
): PageSearch {
  const held = useRef(technical);
  held.current = technical;
  const index = useMemo(
    () =>
      searchIndex({
        targets,
        texts: () => ({ user: t, english: englishTexts }),
        technical: () => held.current,
        limit: MOST,
      }),
    [t, targets],
  );
  useEffect(() => index.dropTexts(), [index, technical]);
  return { index, placeholder: t(placeholder), found: landing };
}

export function useSettingsSearch(t: Translate, doc: Doc, plugins: boolean): PageSearch {
  const search = usePageSearch(
    t,
    settingsTargets,
    "search_settings_placeholder",
    developerMode(doc),
  );
  return { ...search, found: (hit) => foundOf(hit, t, doc, plugins) };
}
