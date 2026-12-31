// The parameters a plugin's source declares: why a declaration is refused, and the value in use of
// each one for a shelf, which the resolver hands to the source and the editor shows.
import type {
  ExternalShelfSourceDescriptor,
  ShelfSourceParameter,
  ShelfSourceParameterValue,
} from "@deck-shelves/api";
import type { Descriptor, Refusal, Registry } from "../registry/registry";
import { isParamName, isTextUpTo } from "../settings/source-params";
import { TABLE } from "../settings/table";
import { isFiniteNumber, isRecord } from "../settings/values";

const { maxParams, textLength, maxTexts, itemLength } = TABLE.limits.sourceParams;

type Type = ShelfSourceParameter["type"];
type Of<T extends Type> = Extract<ShelfSourceParameter, { type: T }>;

interface TypeRules<T extends Type> {
  /** Why what the type declares is refused, its default apart. */
  readonly reason: (p: Of<T>) => string | undefined;
  /** The value as the parameter takes it, a copy of a list; undefined when it does not. */
  readonly taken: (p: Of<T>, value: unknown) => ShelfSourceParameterValue | undefined;
}

function rangeReason(p: Of<"number">): string | undefined {
  const bounded = isFiniteNumber(p.min) && isFiniteNumber(p.max) && p.min < p.max;
  if (!bounded) return "parameter-range";
  return isFiniteNumber(p.step) && p.step > 0 ? undefined : "parameter-step";
}

const isDistinct = (values: readonly unknown[]) => new Set(values).size === values.length;

function valuesReason({ values }: Of<"enum" | "set">): string | undefined {
  if (!Array.isArray(values) || values.length === 0) return "parameter-values";
  const fit = values.length <= maxTexts && values.every((text) => isTextUpTo(text, itemLength));
  return fit && isDistinct(values) ? undefined : "parameter-values";
}

function lengthReason({ maxLength = textLength }: Of<"string">): string | undefined {
  const fits = isFiniteNumber(maxLength) && maxLength >= 1 && maxLength <= textLength;
  return fits ? undefined : "parameter-length";
}

const RULES: { readonly [T in Type]: TypeRules<T> } = {
  boolean: {
    reason: () => undefined,
    taken: (_, value) => (typeof value === "boolean" ? value : undefined),
  },
  number: {
    reason: rangeReason,
    taken: (p, value) =>
      isFiniteNumber(value) && value >= p.min && value <= p.max ? value : undefined,
  },
  enum: {
    reason: valuesReason,
    taken: (p, value) => p.values.find((text) => text === value),
  },
  string: {
    reason: lengthReason,
    taken: (p, value) => (isTextUpTo(value, p.maxLength ?? textLength) ? value : undefined),
  },
  set: {
    reason: valuesReason,
    taken: (p, value) =>
      Array.isArray(value)
        ? [...new Set<string>(value.filter((text) => p.values.includes(text)))]
        : undefined,
  },
};

const rulesOf = (p: ShelfSourceParameter) => RULES[p.type] as TypeRules<Type>;

/** The value as the parameter takes it; undefined when it does not. */
export const takenBy = (p: ShelfSourceParameter, value: unknown) => rulesOf(p).taken(p, value);

// A set's default holds declared values alone, each once.
function takesDefault(p: ShelfSourceParameter): boolean {
  const taken = rulesOf(p).taken(p, p.default);
  if (Array.isArray(taken)) return taken.length === (p.default as readonly string[]).length;
  return taken !== undefined;
}

function nameReason(name: unknown, seen: Set<unknown>): string | undefined {
  if (!isParamName(name)) return "parameter-name";
  if (seen.has(name)) return "parameter-repeated";
  seen.add(name);
  return undefined;
}

function parameterReason(given: unknown, seen: Set<unknown>): string | undefined {
  if (!isRecord(given)) return "parameter-invalid";
  const named = nameReason(given.name, seen);
  if (named) return named;
  if (!Object.hasOwn(RULES, String(given.type))) return "parameter-type";
  const p = given as ShelfSourceParameter;
  return rulesOf(p).reason(p) ?? (takesDefault(p) ? undefined : "parameter-default");
}

/** Why a list of parameters, or of a filter type's options, is refused, or nothing. */
export function parametersReason(given: unknown): string | undefined {
  if (!Array.isArray(given)) return "parameter-list";
  if (given.length > maxParams) return "parameter-count";
  const seen = new Set<unknown>();
  for (const parameter of given) {
    const reason = parameterReason(parameter, seen);
    if (reason) return reason;
  }
  return undefined;
}

/** Why a shelf source is refused whole for the parameters it declares, or nothing. */
export function sourceReason(d: Descriptor): string | undefined {
  const { parameters } = d as Partial<ExternalShelfSourceDescriptor>;
  return parameters === undefined ? undefined : parametersReason(parameters);
}

/** A plugin's source refused for the parameters it declares. */
export interface RefusedSource {
  readonly id: string;
  readonly reason: string;
}

/** The sources refused for their parameters, each by its last reason, also while an earlier one of
 *  the id goes on in its place; one registered since is left out. */
export function refusedSources(registry: Pick<Registry, "refusals" | "find">): RefusedSource[] {
  const refused = registry.refusals().filter(({ reason }) => reason.startsWith("parameter-"));
  const registeredSince = ({ id, standing }: Refusal) => {
    const found = registry.find("source", id);
    return found !== undefined && found !== standing;
  };
  return [...new Map(refused.map((refusal) => [refusal.id, refusal])).values()]
    .filter((refusal) => !registeredSince(refusal))
    .map(({ id, reason }) => ({ id, reason }));
}

/** The value in use of each declared parameter, by name: the stored one when the parameter takes
 *  it, else its default. A new record each time, with nothing of the stored one in it. */
export function valuesInUse(
  parameters: readonly ShelfSourceParameter[],
  stored: unknown,
): Record<string, ShelfSourceParameterValue> {
  const kept = isRecord(stored) ? stored : {};
  return Object.fromEntries(
    parameters.map((p) => {
      const { taken } = rulesOf(p);
      return [p.name, taken(p, kept[p.name]) ?? (taken(p, p.default) as typeof p.default)];
    }),
  );
}
