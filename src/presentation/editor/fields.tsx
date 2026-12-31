// The rows the editors share: the labels of what they offer, the sort field with its chain and
// direction, the saved filter bar, and the places other tabs draw in.
import {
  ShButton,
  ShButtonSet,
  ShDropdownBox,
  ShDropdownRow,
  ShRow,
  ShSliderRow,
  ShTextField,
  ShToggleRow,
  type ShChoiceOption,
} from "@shelveslabs/ui";
import { type ReactNode, useId, useState } from "react";
import {
  FOLLOW_SHELF,
  type Named,
  type PluginChoice,
  SHELF_LIMIT_MAX,
  SINGLE_KEYS,
  SORT_KEYS,
} from "../../editor/choices";
import type { ProviderName } from "../../editor/conditions";
import { primarySortKey, RANDOM_HOLDS, type Reverse, type Sort } from "../../editor/shelf-draft";
import type { SavedFilterList } from "../../shelves/saved-filters";
import { OnlineIcon, SaveIcon, SortDownIcon, SortUpIcon, XIcon } from "../icons";
import { onOff } from "../in-use";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { type Levels, useLevels } from "./levels";

type Doc = Record<string, unknown>;

/** A choice's name in the user's language; a plugin's by the text its id has, else its own. */
export function nameOf(t: Translate, label: Named, id?: string): string {
  if ("text" in label) return t(label.text);
  if (id) {
    const key = `integration_${id}`;
    const named = t(key);
    if (named !== key) return named;
  }
  return label.name;
}

/** A plugin's entry in the user's language, after the name of the data provider it comes from. */
export function pluginName(t: Translate, label: Named, id: string, provider?: ProviderName) {
  const name = nameOf(t, label, id);
  if (!provider) return name;
  return t("plugin_entry_name", {
    provider: nameOf(t, { name: provider.name }, provider.id),
    name,
  });
}

/** A plugin's sort by its name; one with `listed` false is offered only while it is in use. */
interface PluginSort {
  readonly id: string;
  readonly label: string;
  readonly listed?: false;
}

/** The plugins' sorts in the user's language, by name. */
export function pluginSortOptions(
  t: Translate,
  sorts: readonly PluginChoice[],
  language: string,
): PluginSort[] {
  const collator = new Intl.Collator(language);
  return sorts
    .map(({ id, label, provider, listed }) => ({
      id,
      label: pluginName(t, label, id, provider),
      ...(listed === false && { listed }),
    }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** The plugins' sorts in the place's language, by name. */
export function pluginSortsOf(screen: Screen, t: Translate) {
  const language = screen.facade.ports.environment?.locale?.current() ?? "en-US";
  return pluginSortOptions(t, screen.facade.choices.pluginSorts(), language);
}

export const onlineMark = (): ShChoiceOption<string>["icon"] => <OnlineIcon size={14} />;

export type SortOption = ShChoiceOption<string> & Pick<PluginSort, "listed">;

export const pluginOptions = (plugins: readonly PluginSort[]): SortOption[] =>
  plugins.map(({ id, ...rest }) => ({ value: id, ...rest }));

/** The sort keys a list offers, with the plugins' after them. */
export function sortOptions(
  t: Translate,
  plugins: readonly PluginSort[],
  keep: (key: (typeof SORT_KEYS)[number]) => boolean,
): SortOption[] {
  return [
    ...SORT_KEYS.filter(keep).map((k) => ({
      value: k.id,
      label: nameOf(t, k.label),
      icon: k.online ? onlineMark() : undefined,
    })),
    ...pluginOptions(plugins),
  ];
}

/** The options of a list with an unset or unknown value named as unavailable. */
export function withUnavailable(
  t: Translate,
  options: ShChoiceOption<string>[],
  values: readonly string[],
): ShChoiceOption<string>[] {
  const missing = values.filter((v) => v && !options.some((o) => o.value === v));
  return [
    ...options,
    ...missing.map((v) => ({ value: v, label: t("filter_type_unavailable", { type: v }) })),
  ];
}

export function Hint({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <div className={strong ? "ds-editor-heading" : "ds-editor-hint"}>{children}</div>;
}

const asList = <T,>(value: T | readonly T[]): T[] =>
  Array.isArray(value) ? [...value] : [value as T];

/** The limit, and "Infinite shelf" where the edition offers it, which turns the limit off and keeps
 *  its value. */
export function LimitRows(p: {
  draft: { readonly limit: number; readonly unlimited: boolean };
  onChange: (next: { readonly limit?: number; readonly unlimited?: boolean }) => void;
  line: "thick" | "none";
  /** A saved filter keeps a limit alone. */
  limitOnly?: boolean;
}) {
  const t = useTexts();
  const offered = useScreen().edition.unlimitedShelves === true && !p.limitOnly;
  const { limit, unlimited } = p.draft;
  return (
    <>
      <ShSliderRow
        label={t("limit")}
        value={limit}
        min={1}
        max={SHELF_LIMIT_MAX}
        step={1}
        line={offered ? "thick" : p.line}
        disabled={offered && unlimited}
        onChange={(next) => p.onChange({ limit: next })}
      />
      {offered ? (
        <ShToggleRow
          label={t("unlimited")}
          checked={unlimited}
          line={p.line}
          onChange={(next) => p.onChange({ unlimited: next })}
        />
      ) : null}
    </>
  );
}

interface SortFieldProps {
  label: string;
  options: readonly SortOption[];
  sort: Sort;
  reverse: Reverse;
  onSort: (next: Sort) => void;
  onReverse: (next: Reverse) => void;
  chain?: boolean;
  line?: "thin" | "thick" | "none";
}

const reversesOf = (reverse: Reverse, keys: readonly string[]): boolean[] =>
  Array.isArray(reverse) ? [...reverse] : keys.map(() => !!reverse);

// A chain is kept as a list only while it holds more than one key.
const alone = <T,>(list: readonly T[], none: T): T | T[] =>
  list.length <= 1 ? (list[0] ?? none) : [...list];

/** The changes of a chain of keys, each with its own direction. */
function chainChanges(p: SortFieldProps) {
  const keys = asList(p.sort);
  const reverse = reversesOf(p.reverse, keys);
  const put = (nextKeys: string[], nextReverse: boolean[]) => {
    p.onSort(alone(nextKeys, "alphabetical"));
    p.onReverse(alone(nextReverse, false));
  };
  return {
    keys,
    reverse,
    setKey(i: number, next: string) {
      if (i === 0 && SINGLE_KEYS.has(next)) return put([next], reverse.slice(0, 1));
      p.onSort(
        alone(
          keys.map((key, at) => (at === i ? next : key)),
          next,
        ),
      );
    },
    setReverse: (i: number, next: boolean) =>
      p.onReverse(
        alone(
          reverse.map((one, at) => (at === i ? next : one)),
          next,
        ),
      ),
    add: (key: string) => put([...keys, key], [...reverse, false]),
    remove: (i: number) =>
      put(
        keys.filter((_, at) => at !== i),
        reverse.filter((_, at) => at !== i),
      ),
    dropLater: () => put(keys.slice(0, 1), reverse.slice(0, 1)),
  };
}

type ChainChanges = ReturnType<typeof chainChanges>;

function SortKeyRow(p: {
  i: number;
  /** The place of the last key drawn. */
  last: number;
  label: string;
  line: "thin" | "thick" | "none";
  options: ShChoiceOption<string>[];
  chain: ChainChanges;
}) {
  const t = useTexts();
  const { i, last, chain } = p;
  const key = chain.keys[i] ?? "";
  return (
    <ShRow
      label={last > 0 ? `${p.label} (${i + 1})` : p.label}
      line={i < last ? "none" : p.line}
      after={
        <>
          <ShDropdownBox
            options={p.options}
            value={key}
            onChange={(next) => chain.setKey(i, next)}
            menuTitle={p.label}
          />
          <Direction
            sort={key}
            reverse={chain.reverse[i] ?? false}
            onChange={(v) => chain.setReverse(i, v)}
          />
          {i > 0 ? (
            <ShButton
              shape="square"
              icon={<XIcon color="currentColor" />}
              ariaLabel={t("sort_remove_key")}
              okLabel={t("sort_remove_key")}
              onActivate={() => chain.remove(i)}
            />
          ) : null}
        </>
      }
    />
  );
}

/** "Order by" with its direction button and, when allowed, a chain of further keys, which wait for
 *  their interface level. */
export function SortField(p: SortFieldProps) {
  const t = useTexts();
  const levels = useLevels();
  const chain = chainChanges(p);
  const { keys } = chain;
  const listed = p.options.filter((o) => o.listed !== false || keys.includes(o.value));
  const offered = withUnavailable(t, listed, keys);
  const later = offered.filter((o) => !SINGLE_KEYS.has(o.value));
  const laterShown = levels.shows("shelf:laterKeys");
  const shown = laterShown ? keys : keys.slice(0, 1);
  const last = shown.length - 1;
  const addable = p.chain === true && laterShown && !SINGLE_KEYS.has(keys[0] ?? "");
  return (
    <>
      {last > 0 ? (
        <ShRow label={t("sort_chain_label")} description={t("sort_chain_desc")} line="none" />
      ) : null}
      {shown.map((_, i) => (
        <SortKeyRow
          key={i}
          i={i}
          last={last}
          chain={chain}
          label={p.label}
          line={p.line ?? "thick"}
          options={i === 0 ? offered : later}
        />
      ))}
      <LaterKeys keys={keys} names={offered} levels={levels} onDrop={chain.dropLater} />
      {addable ? <AddKey onAdd={() => chain.add(later[0]?.value ?? "alphabetical")} /> : null}
    </>
  );
}

function AddKey({ onAdd }: { onAdd: () => void }) {
  const t = useTexts();
  return (
    <ShButtonSet fill>
      <ShButton okLabel={t("sort_add_secondary")} onActivate={onAdd}>
        {`+ ${t("sort_add_secondary")}`}
      </ShButton>
    </ShButtonSet>
  );
}

/** The line of the keys after the first, where they wait for a higher level. */
function LaterKeys(p: {
  keys: readonly string[];
  names: readonly ShChoiceOption<string>[];
  levels: Levels;
  onDrop: () => void;
}) {
  const t = useTexts();
  const nameOfKey = (key: string) => String(p.names.find((o) => o.value === key)?.label ?? key);
  if (p.keys.length < 2 || p.levels.shows("shelf:laterKeys")) return null;
  return p.levels.row("shelf:laterKeys", () => null, {
    label: t("sort_chain_label"),
    value: p.keys.slice(1).map(nameOfKey).join(", "),
    back: p.onDrop,
    backLabel: t("remove"),
  });
}

function Direction(p: { sort: string; reverse: boolean; onChange: (next: boolean) => void }) {
  const t = useTexts();
  if (p.sort === "manual" || p.sort === "random" || p.sort === FOLLOW_SHELF) return null;
  const label = t(p.reverse ? "sort_direction_asc" : "sort_direction_desc");
  return (
    <ShButton
      shape="square"
      icon={p.reverse ? <SortUpIcon /> : <SortDownIcon />}
      ariaLabel={label}
      okLabel={label}
      onActivate={() => p.onChange(!p.reverse)}
    />
  );
}

/** Whether a sort is on offer: by hand from its level up, and while it is the one in use. */
export const offersSort = (levels: Levels, current: Sort, key: string) =>
  key !== "manual" || levels.shows("shelf:manualOrder") || primarySortKey(current) === "manual";

/** The line of the order under a manual one; none while it is the one it starts with. */
export function toldBaseSort(
  t: Translate,
  options: readonly ShChoiceOption<string>[],
  sort: Sort,
  reverse: Reverse,
  back: () => void,
) {
  if (sort === "alphabetical" && !reverse) return false;
  const nameOfKey = (key: string) => String(options.find((o) => o.value === key)?.label ?? key);
  const value = asList<string>(sort).map(nameOfKey).join(", ");
  return { label: t("manual_base_sort"), value, back, backLabel: t("binding_reset") };
}

/** One card for the games of one name. */
export function DedupeRow(p: { levels: Levels; on: boolean; onChange: (on: boolean) => void }) {
  const t = useTexts();
  const label = t("edit_dedupe_by_name");
  return p.levels.row(
    "shelf:dedupeByExactName",
    () => <ShToggleRow label={label} checked={p.on} onChange={p.onChange} />,
    p.on && { label, value: onOff(t, true), back: () => p.onChange(false) },
  );
}

/** "Shuffle again" under a random order: how long its draw holds. */
export function HoldField(p: { sort: Sort; hours: number; onChange: (hours: number) => void }) {
  const t = useTexts();
  if (primarySortKey(p.sort) !== "random") return null;
  return (
    <ShDropdownRow
      label={t("sort_random_hold")}
      description={t("sort_random_hold_desc")}
      menuTitle={t("sort_random_hold")}
      options={RANDOM_HOLDS.map((h) => ({ value: String(h), label: t(`sort_random_hold_${h}`) }))}
      value={String(p.hours)}
      onChange={(next) => p.onChange(Number(next))}
    />
  );
}

/** Apply a saved filter to an area, or save the area's tree as one. */
export function SavedFilterBar(p: {
  list: SavedFilterList;
  /** What a saved filter holds besides its name: the area's tree, or a smart shelf's fields. */
  current: () => Doc;
  onApply: (saved: Doc) => void;
  /** Leaves out the saved filters the area cannot use. */
  accepts?: (saved: Doc) => boolean;
}) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const id = useId();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const smart = p.list === "savedSmartFilters";
  const keys = smart
    ? [
        "saved_smart_filter_placeholder",
        "saved_smart_filter_apply",
        "saved_smart_filter_save",
        "saved_smart_filter_save_current",
      ]
    : [
        "saved_filter_placeholder",
        "saved_filter_apply",
        "saved_filter_save",
        "saved_filter_save_current",
      ];
  const [placeholder, apply, save, saveCurrent] = keys.map((k) => t(k)) as [
    string,
    string,
    string,
    string,
  ];
  const listed = (Array.isArray(doc[p.list]) ? (doc[p.list] as Doc[]) : []).filter(
    (f) => !p.accepts || p.accepts(f),
  );
  const [picked, setPicked] = useState("");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const stop = () => {
    setNaming(false);
    setName("");
  };
  const store = async () => {
    const saved = await facade.savedFilters.save(p.list, name, p.current());
    if (!saved) return;
    stop();
    toast(screen, "success", t("toast_filter_saved"), "filters");
  };
  return (
    <div className="ds-saved-filters">
      {listed.length > 0 ? (
        <ShDropdownRow
          label={apply}
          options={[
            { value: "", label: placeholder },
            ...listed.map((f) => ({ value: String(f.id), label: String(f.name ?? "") })),
          ]}
          value={picked}
          menuTitle={apply}
          onChange={(value) => {
            setPicked(value);
            const found = listed.find((f) => f.id === value);
            if (found) p.onApply(found);
          }}
        />
      ) : null}
      {naming ? (
        <ShRow
          label={saveCurrent}
          line="none"
          after={
            <>
              <ShTextField id={id} inline label={save} value={name} onChange={setName} autoFocus />
              <ShButton
                shape="square"
                icon={<SaveIcon />}
                ariaLabel={save}
                okLabel={save}
                disabled={!name.trim()}
                onActivate={() => void store()}
              />
              <ShButton
                shape="square"
                icon={<XIcon color="currentColor" />}
                ariaLabel={t("cancel")}
                okLabel={t("cancel")}
                onActivate={stop}
              />
            </>
          }
        />
      ) : (
        <ShButtonSet fill>
          <ShButton onActivate={() => setNaming(true)}>{saveCurrent}</ShButton>
        </ShButtonSet>
      )}
    </div>
  );
}
