// The values set for the parameters of a plugin's source, as the editor changes them and as a save
// writes them.
import type { ShelfSourceParameter, ShelfSourceParameterValue } from "@deck-shelves/api";
import { TABLE } from "../settings/table";
import { isRecord } from "../settings/values";
import { valuesInUse } from "../shelves/source-parameters";

type Doc = Record<string, unknown>;

/** The parameters the source of an id declares; none while no plugin gives it. */
export type ParametersOf = (id: string) => readonly ShelfSourceParameter[] | undefined;

export function withParams(source: Doc, params: Doc | undefined): Doc {
  const { params: _, ...rest } = source;
  return params ? { ...rest, params } : rest;
}

/** The source with one parameter's value set. */
export const withParam = (source: Doc, name: string, value: ShelfSourceParameterValue): Doc =>
  withParams(source, { ...(source.params as Doc | undefined), [name]: value });

// A set is the same in any order.
const textOf = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);

/** The values that differ from their defaults, then the stored ones the source does not declare;
 *  unset without any. Past the most a shelf keeps, the declared ones stay. */
export function changedParams(
  parameters: readonly ShelfSourceParameter[],
  stored: unknown,
): Doc | undefined {
  const inUse = valuesInUse(parameters, stored);
  const defaults = valuesInUse(parameters, undefined);
  const changed = Object.entries(inUse).filter(([k, v]) => textOf(v) !== textOf(defaults[k]));
  const others = Object.entries(isRecord(stored) ? stored : {}).filter(
    ([name]) => !Object.hasOwn(inUse, name),
  );
  const kept = [...changed, ...others].slice(0, TABLE.limits.sourceParams.maxParams);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** The source a save writes, itself and the sources it combines each with the values that differ
 *  from its defaults; one whose plugin is away stays as it is. */
export function withChangedParams(source: Doc, parametersOf: ParametersOf = () => undefined): Doc {
  const changed = (own: Doc): Doc => {
    const parameters = own.type === "external" ? parametersOf(String(own.sourceId)) : undefined;
    return parameters?.length ? withParams(own, changedParams(parameters, own.params)) : own;
  };
  return Array.isArray(source.sources)
    ? { ...source, sources: source.sources.map(changed) }
    : changed(source);
}
