// The interface level in the panel: its row, its tag beside the plugin's name, and the search hit
// that switches to the level a target needs.
import { ShRow, ShSegmented, type ShSegmentedOption, ShTag } from "@shelveslabs/ui";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Hit } from "../../search/search";
import { type InterfaceLevel, LEVEL_ROW, LEVELS, levelFields, levelOf } from "../../settings/level";
import type { Presentation } from "../facade";
import { type Found, type Landing, Target } from "../search-field";
import { useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { useEye, usePanelView } from "./rows";
import { rowTarget } from "./targets";

const levelName = (t: Translate, level: InterfaceLevel) => t(`interface_level_${level}`);
const shortName = (t: Translate, level: InterfaceLevel) => t(`interface_level_${level}_short`);

const switchLevel = (facade: Presentation, level: InterfaceLevel) =>
  facade.preferences.setFields(levelFields(level));

// All three levels stay in view, so switching needs no list to open. The strip spans the row under
// its label (see `.ds-level-row` in the theme).
export function LevelRow() {
  const { facade, t, doc, column, isHidden } = usePanelView();
  const eye = useEye(LEVEL_ROW);
  if (!column && isHidden(LEVEL_ROW)) return null;
  const options: ShSegmentedOption<InterfaceLevel>[] = LEVELS.map((level) => ({
    value: level,
    label: levelName(t, level),
  }));
  return (
    <Target id={rowTarget(LEVEL_ROW)}>
      <ShRow
        className="ds-level-row"
        label={t("interface_level")}
        controlBelow
        control={
          <ShSegmented<InterfaceLevel>
            ariaLabel={t("interface_level")}
            options={options}
            value={levelOf(doc)}
            onChange={(level) => void switchLevel(facade, level)}
          />
        }
        after={eye}
      />
    </Target>
  );
}

type TagForm = "full" | "short" | "none";

// The widest of the tag's two forms that fits the room the row leaves between the name and the
// buttons; none when even the short one does not.
function formIn(room: HTMLElement): TagForm {
  const [full = 0, short = 0] = Array.from(
    room.children,
    (form) => (form as HTMLElement).offsetWidth,
  );
  if (full <= room.clientWidth) return "full";
  return short <= room.clientWidth ? "short" : "none";
}

function useTagForm(room: RefObject<HTMLElement | null>, name: string): TagForm {
  const [form, setForm] = useState<TagForm>("full");
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return undefined;
    const fit = () => setForm(formIn(el));
    fit();
    const Sizes = el.ownerDocument.defaultView?.ResizeObserver;
    if (!Sizes) return undefined;
    const sizes = new Sizes(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [room, name]);
  return form;
}

function FittedTag({ name, short, title }: { name: string; short: string; title: string }) {
  const room = useRef<HTMLSpanElement>(null);
  const form = useTagForm(room, name);
  return (
    <span ref={room} className="ds-level-tag" data-ds-form={form}>
      <ShTag label={name} title={title} />
      <ShTag label={short} title={title} />
    </span>
  );
}

/** The level beside the plugin's name, none at Normal: its whole name at the tag's own size, or
 *  its short form where the whole does not fit. */
export function LevelTag() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useReading(facade.document) as Record<string, unknown> | undefined;
  const level = doc && levelOf(doc);
  if (!level || level === "normal") return null;
  return (
    <FittedTag
      name={levelName(t, level)}
      short={shortName(t, level)}
      title={t("interface_level")}
    />
  );
}

/** A hit the level leaves undrawn: marked with the level that draws it, and picked by switching
 *  to that level first, then landing on the hit or where it says. */
export function levelFound(
  hit: Hit,
  t: Translate,
  facade: Presentation,
  level: InterfaceLevel,
  seek: Landing = { path: hit.target.path, target: hit.target.focus },
): Found {
  const name = levelName(t, level);
  return {
    hit,
    mark: t("search_available_in", { level: name }),
    action: t("search_switch_level", { level: name }),
    before: () => switchLevel(facade, level),
    seek,
  };
}
