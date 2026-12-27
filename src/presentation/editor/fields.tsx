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
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";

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

/** The plugins' sorts in the user's language, by name. */
export function pluginSortOptions(t: Translate, sorts: readonly PluginChoice[], language: string) {
  const collator = new Intl.Collator(language);
  return sorts
    .map((s) => ({ id: s.id, label: pluginName(t, s.label, s.id, s.provider) }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** The plugins' sorts in the place's language, by name. */
export function pluginSortsOf(screen: Screen, t: Translate) {
  const language = screen.facade.ports.environment?.locale?.current() ?? "en-US";
  return pluginSortOptions(t, screen.facade.choices.pluginSorts(), language);
}

export const onlineMark = (): ShChoiceOption<string>["icon"] => <OnlineIcon size={14} />;

/** The sort keys a list offers, with the plugins' after them. */
export function sortOptions(
  t: Translate,
  plugins: readonly { id: string; label: string }[],
  keep: (key: (typeof SORT_KEYS)[number]) => boolean,
): ShChoiceOption<string>[] {
  return [
    ...SORT_KEYS.filter(keep).map((k) => ({
      value: k.id,
      label: nameOf(t, k.label),
      icon: k.online ? onlineMark() : undefined,
    })),
    ...plugins.map((p) => ({ value: p.id, label: p.label })),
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

/** "Order by" with its direction button and, when allowed, a chain of further keys. */
export function SortField(p: {
  label: string;
  options: ShChoiceOption<string>[];
  sort: Sort;
  reverse: Reverse;
  onSort: (next: Sort) => void;
  onReverse: (next: Reverse) => void;
  chain?: boolean;
  line?: "thin" | "thick" | "none";
}) {
  const t = useTexts();
  const keys = asList(p.sort);
  const reverse: boolean[] = Array.isArray(p.reverse)
    ? [...p.reverse]
    : keys.map(() => !!p.reverse);
  const primary = keys[0] ?? "";
  const several = keys.length > 1;
  const offered = withUnavailable(t, p.options, keys);
  const later = offered.filter((o) => !SINGLE_KEYS.has(o.value));
  const canChain = p.chain === true && !SINGLE_KEYS.has(primary);

  const setKey = (i: number, next: string) => {
    if (i === 0 && SINGLE_KEYS.has(next)) {
      p.onSort(next);
      return p.onReverse(reverse[0] ?? false);
    }
    if (!several) return p.onSort(next);
    const out = [...keys];
    out[i] = next;
    p.onSort(out);
  };
  const setReverse = (i: number, next: boolean) => {
    if (!several) return p.onReverse(next);
    const out = [...reverse];
    out[i] = next;
    p.onReverse(out);
  };
  const add = () => {
    p.onSort([...keys, later[0]?.value ?? "alphabetical"]);
    p.onReverse([...reverse, false]);
  };
  const remove = (i: number) => {
    const nextKeys = keys.filter((_, at) => at !== i);
    const nextReverse = reverse.filter((_, at) => at !== i);
    p.onSort(nextKeys.length <= 1 ? (nextKeys[0] ?? "alphabetical") : nextKeys);
    p.onReverse(nextReverse.length <= 1 ? (nextReverse[0] ?? false) : nextReverse);
  };
  const row = (key: string, i: number) => (
    <ShRow
      key={i}
      label={several ? `${p.label} (${i + 1})` : p.label}
      line={several && i < keys.length - 1 ? "none" : (p.line ?? "thick")}
      after={
        <>
          <ShDropdownBox
            options={i === 0 ? offered : later}
            value={key}
            onChange={(next) => setKey(i, next)}
            menuTitle={p.label}
          />
          <Direction sort={key} reverse={reverse[i] ?? false} onChange={(v) => setReverse(i, v)} />
          {i > 0 ? (
            <ShButton
              shape="square"
              icon={<XIcon color="currentColor" />}
              ariaLabel={t("sort_remove_key")}
              okLabel={t("sort_remove_key")}
              onActivate={() => remove(i)}
            />
          ) : null}
        </>
      }
    />
  );
  return (
    <>
      {several ? (
        <ShRow label={t("sort_chain_label")} description={t("sort_chain_desc")} line="none" />
      ) : null}
      {keys.map(row)}
      {canChain ? (
        <ShButtonSet fill>
          <ShButton okLabel={t("sort_add_secondary")} onActivate={add}>
            {`+ ${t("sort_add_secondary")}`}
          </ShButton>
        </ShButtonSet>
      ) : null}
    </>
  );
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
