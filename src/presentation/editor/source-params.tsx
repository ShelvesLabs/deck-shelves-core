// A row for each parameter of a plugin's source or option of its filter type, in the order the
// plugin declares them.
import type { ShelfSourceParameter, ShelfSourceParameterValue } from "@deck-shelves/api";
import { ShDropdownRow, ShSliderRow, ShTextField, ShTickRow, ShToggleRow } from "@shelveslabs/ui";
import { type ReactNode, useId } from "react";
import type { SourceChoice } from "../../editor/choices";
import { TABLE } from "../../settings/table";
import { cut } from "../../settings/values";
import { valuesInUse } from "../../shelves/source-parameters";
import { useTexts } from "../screen";
import { Hint, nameOf } from "./fields";

type Type = ShelfSourceParameter["type"];
type Of<T extends Type> = Extract<ShelfSourceParameter, { type: T }>;

interface RowProps<T extends Type> {
  readonly parameter: Of<T>;
  readonly label: string;
  readonly line: "thick" | "none";
  readonly value: Of<T>["default"];
  readonly set: (value: ShelfSourceParameterValue) => void;
  /** A declared value in the user's language. */
  readonly named: (value: string) => string;
}

function TextRow(p: RowProps<"string">) {
  const id = useId();
  const { maxLength = TABLE.limits.sourceParams.textLength } = p.parameter;
  return (
    <ShTextField
      id={id}
      label={p.label}
      value={p.value}
      onChange={(text) => p.set(cut(text, maxLength))}
    />
  );
}

const ROWS: { readonly [T in Type]: (p: RowProps<T>) => ReactNode } = {
  boolean: (p) => <ShToggleRow label={p.label} line={p.line} checked={p.value} onChange={p.set} />,
  number: ({ parameter: { min, max, step, unit }, ...p }) => (
    <ShSliderRow
      label={p.label}
      value={p.value}
      min={min}
      max={max}
      step={step}
      line={p.line}
      formatValue={(v) => (unit ? `${v} ${unit}` : String(v))}
      onChange={p.set}
    />
  ),
  enum: (p) => (
    <ShDropdownRow
      label={p.label}
      menuTitle={p.label}
      line={p.line}
      options={p.parameter.values.map((value) => ({ value, label: p.named(value) }))}
      value={p.value}
      onChange={p.set}
    />
  ),
  string: (p) => <TextRow {...p} />,
  set: (p) => (
    <>
      <Hint strong>{p.label}</Hint>
      {p.parameter.values.map((value) => (
        <ShTickRow
          key={value}
          label={p.named(value)}
          line={p.line}
          checked={p.value.includes(value)}
          onChange={(on) =>
            p.set(p.parameter.values.filter((v) => (v === value ? on : p.value.includes(v))))
          }
        />
      ))}
    </>
  ),
};

/** The parameters the source of `id` declares; none while its plugin is away. */
export const parametersIn = (sources: readonly SourceChoice[], id: string) =>
  sources.find((source) => source.id === id)?.parameters;

/** Each row starts at the value in use: the stored one it takes, else the default. Labels and
 *  values translate under `integration_<id>.<name>`. */
export function ParameterRows(p: {
  id: string;
  parameters: readonly ShelfSourceParameter[];
  stored: unknown;
  line: "thick" | "none";
  onChange: (name: string, value: ShelfSourceParameterValue) => void;
}) {
  const t = useTexts();
  const values = valuesInUse(p.parameters, p.stored);
  return p.parameters.map((parameter) => {
    const { name, label } = parameter;
    const key = `${p.id}.${name}`;
    const Row = ROWS[parameter.type] as (row: RowProps<Type>) => ReactNode;
    return (
      <Row
        key={key}
        parameter={parameter}
        label={nameOf(t, { name: String(label || name) }, key)}
        line={p.line}
        value={values[name] as RowProps<Type>["value"]}
        set={(value) => p.onChange(name, value)}
        named={(value) => nameOf(t, { name: value }, `${key}.${value}`)}
      />
    );
  });
}

/** The rows of a source's parameters; none while its plugin is away. */
export function SourceParams(p: {
  id: string;
  sources: readonly SourceChoice[];
  stored: unknown;
  line: "thick" | "none";
  onChange: (name: string, value: ShelfSourceParameterValue) => void;
}) {
  return <ParameterRows {...p} parameters={parametersIn(p.sources, p.id) ?? []} />;
}
