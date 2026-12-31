// The condition editor: a list of conditions with the way they join, one section per condition
// with its type, its fields, and the buttons that negate and remove it.
import {
  focusElement,
  type ShChoiceOption,
  ShButton,
  ShCollapsible,
  ShDropdownRow,
  ShFocusable,
  ShRow,
  ShSliderRow,
  useSh,
} from "@shelveslabs/ui";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type Condition,
  type ConditionGroup,
  type FieldCondition,
  isBounded,
} from "../../conditions";
import {
  asList,
  type ConditionField,
  conditionOf,
  fieldComplete,
  fieldCondition,
  GROUPING_TYPES,
  holdsOnly,
  innerConditions,
  isFilled,
  isField,
  isGroup,
  isLanguageRow,
  isOnlineType,
  type ListChange,
  officialOffered,
  optionsOf,
  rowType,
  shownValue,
  TYPE_TEXTS,
  typeKey,
  withInner,
  withType,
} from "../../editor/conditions";
import type { LibraryList } from "../../ports";
import { AddIcon, CheckIcon, NegateIcon, OnlineIcon, TrashIcon, XIcon } from "../icons";
import { useReading, useScreen, useTexts } from "../screen";
import { ConditionFields, type Editing, EditingContext, useEditing } from "./condition-fields";
import { Hint, nameOf, pluginName, SavedFilterBar } from "./fields";
import { EditorPlace, type Levels, useLevels } from "./levels";

type Doc = Record<string, unknown>;
type Match = "all" | "any";

const NO_LISTS: readonly LibraryList[] = [];

/** The list's limits, passed down to the lists inside it. */
interface Gates {
  readonly allowOnlineFilters: boolean;
  readonly only?: readonly string[];
}

export function useEditingValue(): Editing {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const library = facade.ports.library;
  const subscribe = useCallback(
    (listener: () => void) => library?.subscribe(() => listener()) ?? (() => {}),
    [library],
  );
  const collections = useSyncExternalStore(subscribe, () => library?.collections() ?? NO_LISTS);
  // The registrations answer a new list each time: a change bumps a count to read them again.
  const [registered, setRegistered] = useState(0);
  useEffect(() => facade.registrations.subscribe(() => setRegistered((n) => n + 1)), [facade]);
  const language = facade.ports.environment?.locale?.current() ?? "en-US";
  const online = doc.onlineFeaturesEnabled === true;
  // A row on the client's language reads again when it changes.
  const spoken = useReading(facade.languages.client);
  return useMemo(() => {
    void registered;
    void spoken;
    // Where the place gives no languages of games, a condition on them reads nothing.
    const unread = (c: Condition) => !facade.languages.available && isLanguageRow(c);
    const fields = new Map(
      facade.choices
        .conditionFields()
        .map((f) => [f.id, { ...f, name: pluginName(t, { name: f.name }, f.id, f.provider) }]),
    );
    return {
      t,
      language,
      onlineFeaturesOn: online,
      collections,
      pluginFilters: facade.choices.pluginFilters(),
      fields,
      knows: (type: string) => facade.choices.knowsFilter(type),
      reads: (condition: Condition) =>
        !unread(condition) && facade.choices.rowFindings(condition).length === 0,
    };
  }, [facade, t, language, online, collections, registered, spoken]);
}

/** A filter area's tree as a condition list joined by all or any; a list emptied keeps the way. */
export function ConditionEditor(p: {
  tree: Condition | undefined;
  onChange: (tree: ConditionGroup) => void;
  allowOnlineFilters?: boolean;
  /** Offers only these types. */
  only?: readonly string[];
  /** The area's name, for a line that tells of it among others. */
  name?: string;
}) {
  const editing = useEditingValue();
  const list = asList(p.tree);
  return (
    <EditingContext.Provider value={editing}>
      <EditorPlace>
        <ConditionList
          conditions={list.conditions}
          match={list.match === "any" ? "any" : "all"}
          name={p.name}
          onChange={(conditions, _change, match) =>
            p.onChange({ match: match ?? (list.match === "any" ? "any" : "all"), conditions })
          }
          gates={{ allowOnlineFilters: p.allowOnlineFilters === true, only: p.only }}
        />
      </EditorPlace>
    </EditingContext.Provider>
  );
}

// Stored conditions carry no id: the keys live here, one per object, carried to its replacement.
function useConditionKeys() {
  const [keys] = useState(() => {
    const byCondition = new WeakMap<Condition, string>();
    let count = 0;
    const of = (c: Condition) => {
      let key = byCondition.get(c);
      if (!key) {
        key = `c${++count}`;
        byCondition.set(c, key);
      }
      return key;
    };
    const carry = (from: Condition, to: Condition) => byCondition.set(to, of(from));
    return { of, carry };
  });
  return keys;
}

const ADD = "add";

/** The way a list joins its conditions. */
function MatchRow({
  match,
  name,
  onChange,
}: {
  match: Match;
  name?: string;
  onChange: (match: Match) => void;
}) {
  const { t } = useEditing();
  return useLevels().row(
    "filter:match",
    () => <MatchChoice match={match} onChange={onChange} />,
    match === "any" && {
      label: [name, t("filter_group_mode_label")].filter(Boolean).join(": "),
      value: t("filter_group_mode_or"),
      back: () => onChange("all"),
      backLabel: t("binding_reset"),
    },
  );
}

function MatchChoice({ match, onChange }: { match: Match; onChange: (match: Match) => void }) {
  const { t } = useEditing();
  const choice = (value: Match, label: string) => (
    <ShButton
      icon={value === match ? <CheckIcon /> : undefined}
      onActivate={() => {
        if (value !== match) onChange(value);
      }}
    >
      {label}
    </ShButton>
  );
  return (
    <div className="ds-condition-match">
      <ShRow label={t("filter_group_mode_label")} line="none" />
      <ShFocusable flow="horizontal" className="ds-condition-match__ways">
        {choice("all", t("filter_group_mode_and"))}
        {choice("any", t("filter_group_mode_or"))}
      </ShFocusable>
    </div>
  );
}

/** One list of conditions: the way, when it has its own, each row, and the add button. */
function ConditionList(p: {
  conditions: readonly Condition[];
  match?: Match;
  name?: string;
  onChange: (next: Condition[], change?: ListChange, match?: Match) => void;
  gates: Gates;
}) {
  const { t } = useEditing();
  const { ui } = useSh();
  const keys = useConditionKeys();
  const [added, setAdded] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const addButton = useRef<HTMLDivElement>(null);
  const pending = useRef<{ conditions: readonly Condition[]; target: string } | null>(null);
  const rowKeys = p.conditions.map(keys.of);
  const addLabel = t("filter_condition_add");

  // A parent may pass a new array: compare the conditions themselves.
  useLayoutEffect(() => {
    const asked = pending.current;
    const same =
      asked &&
      asked.conditions.length === p.conditions.length &&
      asked.conditions.every((c, i) => c === p.conditions[i]);
    if (!asked || !same) return;
    pending.current = null;
    const target =
      asked.target === ADD
        ? addButton.current?.querySelector<HTMLElement>("button, [role='button']")
        : rows.current.get(asked.target)?.querySelector<HTMLElement>(".sh-collapsible__header");
    // The client's focus follows its own tree: focus a frame later, once the row is in it.
    target?.ownerDocument.defaultView?.requestAnimationFrame(() => focusElement(ui, target));
  });

  const send = (next: Condition[], change: ListChange, focus?: string) => {
    pending.current = focus ? { conditions: next, target: focus } : null;
    p.onChange(next, change);
  };
  const add = () => {
    const type = p.gates.only?.[0] ?? "installed";
    const condition = conditionOf(type);
    const key = keys.of(condition);
    setAdded(key);
    send([...p.conditions, condition], { kind: "add" }, key);
  };
  const replace = (index: number, next: Condition) => {
    keys.carry(p.conditions[index] as Condition, next);
    send(
      p.conditions.map((c, i) => (i === index ? next : c)),
      { kind: "replace", index },
    );
  };
  const remove = (index: number) =>
    send(
      p.conditions.filter((_, i) => i !== index),
      { kind: "remove", index },
      rowKeys[index - 1] ?? rowKeys[index + 1] ?? ADD,
    );
  const track = (key: string) => (node: HTMLDivElement | null) => {
    if (node) rows.current.set(key, node);
    else rows.current.delete(key);
  };

  return (
    <div className="ds-conditions">
      {p.match ? (
        <MatchRow
          match={p.match}
          name={p.name}
          onChange={(match) => p.onChange([...p.conditions], undefined, match)}
        />
      ) : null}
      {p.conditions.map((condition, index) => (
        <div key={rowKeys[index]} ref={track(rowKeys[index] as string)}>
          <ConditionRow
            condition={condition}
            startOpen={rowKeys[index] === added}
            onChange={(next) => replace(index, next)}
            onRemove={() => remove(index)}
            gates={p.gates}
          />
        </div>
      ))}
      <div ref={addButton} className="ds-conditions__add">
        <ShButton
          shape="square"
          icon={<AddIcon />}
          ariaLabel={addLabel}
          okLabel={addLabel}
          onActivate={add}
        />
      </div>
    </div>
  );
}

/** A type's name in the user's words; one nothing names reads as unavailable. */
export function typeName(editing: Editing, condition: Condition): string {
  const type = rowType(condition);
  if (type.kind === "field") return fieldName(editing, type.id);
  if (type.kind === "other") return editing.t("filter_type_unavailable", { type: "?" });
  return filterTypeName(editing, type.id);
}

function fieldName(editing: Editing, id: string): string {
  return editing.fields.get(id)?.name ?? editing.t("filter_type_unavailable", { type: id });
}

/** An official type by its text, a plugin's by the text it gave for its id, else by its alias's
 *  name or the id. */
function filterTypeName(editing: Editing, id: string): string {
  const { t } = editing;
  if (id !== "group" && !editing.knows(id)) return t("filter_type_unavailable", { type: id });
  const text = TYPE_TEXTS[id];
  if (text) return t(text);
  const plugin = editing.pluginFilters.find((c) => c.id === id);
  return nameOf(t, plugin?.label ?? { name: id }, id);
}

/** A closed row's title: the name, negated or not, and the value of the text and list types. */
export function describeCondition(editing: Editing, condition: Condition): string {
  const name = typeName(editing, condition);
  const title = condition.negate ? editing.t("filter_condition_negated", { type: name }) : name;
  const value = shownValue(condition, (id) => editing.collections.find((c) => c.id === id)?.name);
  return value ? `${title} · ${value}` : title;
}

function rowComplete(editing: Editing, condition: Condition): boolean {
  const filled = isField(condition)
    ? fieldComplete(condition, editing.fields.get(condition.field))
    : isFilled(condition);
  return filled && editing.reads(condition);
}

function CompleteMark({ complete }: { complete: boolean }) {
  const { t } = useEditing();
  const label = t(complete ? "filter_condition_complete" : "filter_condition_incomplete");
  return (
    <span className="ds-condition-mark" role="img" aria-label={label} title={label}>
      {complete ? <CheckIcon /> : <XIcon />}
    </span>
  );
}

interface TypeChoice {
  readonly key: string;
  readonly name: string;
  readonly online: boolean;
  readonly start: (from: Condition) => Condition;
}

const fieldChoice = (field: ConditionField): TypeChoice => ({
  key: `field:${field.id}`,
  name: field.name,
  online: false,
  start: (from: Condition) =>
    rowType(from).kind === "field" && (from as FieldCondition).field === field.id
      ? from
      : fieldCondition(field, from.negate === true),
});

/** The plugins' filter types and fields, named by the plugin; a type no longer listed, only on a
 *  condition that uses it. */
function pluginChoices(editing: Editing, current?: string): TypeChoice[] {
  const offered = editing.pluginFilters.filter((c) => c.listed !== false || c.id === current);
  const types = offered.map(({ id }) => ({
    key: `type:${id}`,
    name: typeName(editing, conditionOf(id)),
    online: false,
    start: (from: Condition) => withType(from, id),
  }));
  const fields = [...editing.fields.values()].filter((f) => f.provider).map(fieldChoice);
  return [...types, ...fields];
}

// The game fields no official type reads sit among the official types.
const catalogChoices = (editing: Editing) =>
  [...editing.fields.values()].filter((f) => !f.provider).map(fieldChoice);

/** The official types and the catalog's fields by name, then the plugins' by name; a saved type
 *  nothing offers last. */
function typeChoices(editing: Editing, condition: Condition, gates: Gates): TypeChoice[] {
  const current = rowType(condition);
  const currentId = current.kind === "type" ? current.id : undefined;
  const official = officialOffered(currentId, {
    allowOnlineFilters: gates.allowOnlineFilters,
    onlineFeaturesOn: editing.onlineFeaturesOn,
    only: gates.only,
  });
  const collator = new Intl.Collator(editing.language);
  const byName = (choices: TypeChoice[]) =>
    choices.sort((a, b) => collator.compare(a.name, b.name));
  const more = gates.only
    ? { catalog: [], plugins: [] }
    : { catalog: catalogChoices(editing), plugins: pluginChoices(editing, currentId) };
  const choices = [
    ...byName([
      ...official.map((id) => ({
        key: `type:${id}`,
        name: typeName(editing, conditionOf(id)),
        online: isOnlineType(id),
        start: (from: Condition) => withType(from, id),
      })),
      ...more.catalog,
    ]),
    ...byName(more.plugins),
  ];
  const key = typeKey(current);
  if (choices.some((c) => c.key === key)) return choices;
  return [
    ...choices,
    {
      key,
      name: typeName(editing, condition),
      online: currentId ? isOnlineType(currentId) : false,
      start: (from) => from,
    },
  ];
}

// An official type goes by its own level, a field and a plugin's type by the others'.
const offersType = (levels: Levels, key: string) => levels.offersFilter(key.replace(/^type:/, ""));

function TypePicker(p: {
  condition: Condition;
  onChange: (next: Condition) => void;
  gates: Gates;
}) {
  const editing = useEditing();
  const levels = useLevels();
  const key = typeKey(rowType(p.condition));
  const choices = typeChoices(editing, p.condition, p.gates).filter(
    (c) => c.key === key || offersType(levels, c.key),
  );
  const options: ShChoiceOption<string>[] = choices.map((c) => ({
    value: c.key,
    label: c.name,
    icon: c.online ? <OnlineIcon size={14} /> : undefined,
  }));
  const label = editing.t("filter_condition_type");
  return (
    <ShDropdownRow
      label={label}
      menuTitle={label}
      options={options}
      value={key}
      line="none"
      onChange={(next) => {
        if (next === key) return;
        const picked = choices.find((c) => c.key === next);
        if (picked) p.onChange(picked.start(p.condition));
      }}
    />
  );
}

function ConditionRow(p: {
  condition: Condition;
  startOpen: boolean;
  onChange: (next: Condition) => void;
  onRemove: () => void;
  gates: Gates;
}) {
  const editing = useEditing();
  const { t } = editing;
  const [open, setOpen] = useState(p.startOpen);
  const { condition } = p;
  // Another type would drop the conditions inside, so only the grouping types stay on offer.
  const holds = innerConditions(condition).length > 0;
  const negateLabel = t(condition.negate ? "filter_condition_unnegate" : "filter_condition_negate");
  const removeLabel = t("remove");
  const negated = (next: Condition): Condition => {
    if (next.negate) {
      const { negate: _drop, ...rest } = next;
      return rest as Condition;
    }
    return { ...next, negate: true };
  };
  return (
    <ShCollapsible
      className="ds-condition"
      title={describeCondition(editing, condition)}
      extra={<CompleteMark complete={rowComplete(editing, condition)} />}
      open={open}
      onToggle={setOpen}
    >
      <TypePicker
        condition={condition}
        onChange={p.onChange}
        gates={holds ? { ...p.gates, only: GROUPING_TYPES } : p.gates}
      />
      {holds ? <Hint>{t("filter_condition_type_locked")}</Hint> : null}
      <RowFields condition={condition} onChange={p.onChange} gates={p.gates} />
      <ShFocusable flow="horizontal" className="ds-condition-actions">
        <span className={condition.negate ? "ds-negated" : undefined}>
          <ShButton
            shape="square"
            icon={<NegateIcon />}
            ariaLabel={negateLabel}
            okLabel={negateLabel}
            onActivate={() => p.onChange(negated(condition))}
          />
        </span>
        <ShButton
          shape="square"
          icon={<TrashIcon size={18} />}
          ariaLabel={removeLabel}
          okLabel={removeLabel}
          onActivate={p.onRemove}
        />
      </ShFocusable>
    </ShCollapsible>
  );
}

function RowFields(p: { condition: Condition; onChange: (next: Condition) => void; gates: Gates }) {
  const { condition } = p;
  if (isGroup(condition) && !isBounded(condition))
    return <NestedGroup group={condition} onChange={p.onChange} gates={p.gates} />;
  const type = rowType(condition);
  if (type.kind === "type" && GROUPING_TYPES.includes(type.id))
    return <Composite condition={condition} onChange={p.onChange} gates={p.gates} />;
  return <ConditionFields condition={condition} onChange={p.onChange} />;
}

function NestedGroup(p: {
  group: ConditionGroup;
  onChange: (next: Condition) => void;
  gates: Gates;
}) {
  const { group } = p;
  const match: Match = group.match === "any" ? "any" : "all";
  const only = p.gates.only;
  return (
    <div className="ds-condition-inner">
      <SavedFilterBar
        list="savedFilters"
        current={() => ({ condition: { match, conditions: group.conditions } })}
        onApply={(found) => {
          const applied = asList(found.condition as Condition | undefined);
          p.onChange({ ...group, match: applied.match, conditions: [...applied.conditions] });
        }}
        accepts={only ? (found) => holdsOnly(found.condition, only) : undefined}
      />
      <ConditionList
        conditions={group.conditions}
        match={match}
        onChange={(conditions, _change, next) =>
          p.onChange({ ...group, match: next ?? match, conditions })
        }
        gates={p.gates}
      />
    </div>
  );
}

const COMPOSITE_HINTS: Readonly<Record<string, string>> = {
  weightedFilter: "filter_weighted_hint",
  priorityFilter: "filter_priority_hint",
  exclusionGroup: "filter_exclusion_hint",
};

function Composite(p: { condition: Condition; onChange: (next: Condition) => void; gates: Gates }) {
  const { t } = useEditing();
  const { condition } = p;
  const type = rowType(condition);
  const inner = innerConditions(condition);
  const options = optionsOf(condition);
  const weighted = type.kind === "type" && type.id === "weightedFilter";
  const most = Math.max(1, inner.length || 1);
  const threshold = Math.max(1, Number(options.threshold ?? 1));
  return (
    <div className="ds-condition-inner">
      <Hint>{t(COMPOSITE_HINTS[type.kind === "type" ? type.id : ""] ?? "")}</Hint>
      {weighted ? (
        <ShSliderRow
          label={t("filter_weighted_threshold")}
          value={Math.min(threshold, most)}
          min={1}
          max={most}
          step={1}
          line="none"
          onChange={(v) =>
            p.onChange({ ...condition, options: { ...options, threshold: v } } as Condition)
          }
        />
      ) : null}
      <ConditionList
        conditions={inner}
        onChange={(next, change) => p.onChange(withInner(condition, next, change))}
        gates={p.gates}
      />
    </div>
  );
}
