// The catalog's rules: which data providers may register, the Engine's type of each field, and
// whether a provider's value fits its field.
import type {
  DataProviderDescriptor,
  FieldDescriptor,
  FilterAlias,
  RuleAlias,
  SortAlias,
} from "@deck-shelves/api";
import {
  type Definition,
  type Diagnostic,
  dependencies,
  type FieldType,
  type FieldValue,
  type FilterDefinition,
  OPERATORS,
  type Request,
  type Schema,
  type SortDefinition,
  validateRequest,
} from "@santojon/resolver";
import { CORE, OFFICIAL_FILTERS, OFFICIAL_RULES, OFFICIAL_SORTS } from "../registry/official";
import type { Descriptor, Registry } from "../registry/registry";
import { parametersReason } from "../shelves/source-parameters";

const SCOPES = new Set(["game", "device"]);
const USES = new Set(["filter", "sort", "widget"]);
const UNITS = new Set(["seconds", "minutes", "hours"]);
const TYPES = new Set(Object.keys(OPERATORS));
const MAX_TEXT = 1024;
const MAX_MEMBERS = 256;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function fieldReason(
  field: FieldDescriptor,
  provider: string,
  seen: Set<string>,
): string | undefined {
  const id = typeof field?.id === "string" ? field.id : "";
  if (!id.startsWith(`${provider}.`) || id.length === provider.length + 1) return "field-id";
  if (seen.has(id)) return "field-repeated";
  seen.add(id);
  if (!SCOPES.has(field.scope)) return "field-scope";
  if (!TYPES.has(field.type)) return "field-type";
  if (field.type === "enum" && !(Array.isArray(field.values) && field.values.length > 0))
    return "field-enum-values";
  if (field.type === "duration" && !UNITS.has(field.unit)) return "field-duration-unit";
  // Without a use, only the provider's own aliases read the field.
  if (!Array.isArray(field.uses) || !field.uses.every((use) => USES.has(use))) return "field-uses";
  return undefined;
}

type Alias = FilterAlias | SortAlias | RuleAlias;
type AliasKind = "filter" | "sort" | "rule";

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

// The validation reads an object with none of a definition's marks as a choice that reads nothing.
const marked = (d: unknown) =>
  isObject(d) && ("field" in d || "clock" in d || "match" in d || typeof d.option === "string");

type Members = Record<string, unknown>;

// Each kind by the member that names it, and what else an alias of that kind needs.
const KINDS: readonly [AliasKind, string, (a: Members) => boolean][] = [
  ["filter", "filterType", (a) => marked(a.condition)],
  ["rule", "ruleKind", (a) => marked(a.condition) && (!("evidence" in a) || marked(a.evidence))],
  ["sort", "sortKey", (a) => Array.isArray(a.parts)],
];

function aliasOf(alias: unknown): { id: string; kind: AliasKind } {
  const a: Members = isObject(alias) ? alias : {};
  const found = KINDS.find(([, key, complete]) => typeof a[key] === "string" && complete(a));
  return found ? { id: a[found[1]] as string, kind: found[0] } : { id: "", kind: "filter" };
}

interface AliasDefinitions {
  readonly filters: Record<string, FilterDefinition>;
  readonly sorts: Record<string, SortDefinition>;
}

// A rule kind's condition and evidence are read as filter types of their own, under names no
// filter type takes.
function addAlias(alias: Alias, into: AliasDefinitions): void {
  if ("filterType" in alias) into.filters[alias.filterType] = alias as FilterDefinition;
  else if ("sortKey" in alias) into.sorts[alias.sortKey] = alias as SortDefinition;
  else {
    into.filters[`rule ${alias.ruleKind}`] = { condition: alias.condition as Definition };
    if ("evidence" in alias)
      into.filters[`evidence ${alias.ruleKind}`] = { condition: alias.evidence as Definition };
  }
}

// A request that names every alias of the provider: each filter type and rule in one group, the
// sort keys in one chain.
function aliasRequest(aliases: readonly Alias[]): Request {
  const definitions: AliasDefinitions = { filters: {}, sorts: {} };
  for (const alias of aliases) addAlias(alias, definitions);
  const keys = Object.keys(definitions.sorts);
  const conditions = Object.keys(definitions.filters).map((filter) => ({ filter }));
  return {
    source: { kind: "filter", condition: { match: "all", conditions } },
    ...(keys.length ? { sort: { keys } } : {}),
    limit: 1,
    viewId: "",
    seed: 0,
    clock: { now: 0, offsetMinutes: 0 },
    definitions,
  };
}

// Validation reads each definition with no stored options, so a definition that needs an
// option stops there; every branch of one must still name only the provider's fields.
const needsOption = (d: Diagnostic) => d.code === "filter.unreadable" && d.path.includes("options");

// A filter type's options are declared as a source's parameters are.
const optionsReason = (provider: DataProviderDescriptor) =>
  (provider.aliases ?? [])
    .flatMap((a) =>
      "options" in a && a.options !== undefined ? [parametersReason(a.options)] : [],
    )
    .find(Boolean);

function aliasesReason(provider: DataProviderDescriptor): string | undefined {
  if (!provider.aliases?.length) return undefined;
  return optionsReason(provider) ?? definitionsReason(provider);
}

// Every definition reads only the provider's own fields, and reads as the engine takes it.
function definitionsReason(provider: DataProviderDescriptor): string | undefined {
  const request = aliasRequest(provider.aliases ?? []);
  const schema: Schema = {
    fields: Object.fromEntries(provider.fields.map((f) => [f.id, engineType(f)])),
  };
  const errors = validateRequest(request, schema).filter(
    (d) => d.severity === "error" && !needsOption(d),
  );
  const read = dependencies(request, schema).fields;
  if (errors.some((d) => d.code === "field.undeclared")) return "alias-field";
  if (errors.length > 0) return "alias-invalid";
  return read.every((f) => Object.hasOwn(schema.fields, f)) ? undefined : "alias-field";
}

const aliasKey = (a: { id: string; kind: string }) => `${a.kind} ${a.id}`;

function fieldsReason(provider: DataProviderDescriptor): string | undefined {
  const seen = new Set<string>();
  for (const field of provider.fields) {
    const reason = fieldReason(field, provider.id, seen);
    if (reason) return reason;
  }
  return undefined;
}

const OFFICIAL = { filter: OFFICIAL_FILTERS, sort: OFFICIAL_SORTS, rule: OFFICIAL_RULES };

function nameReason(alias: unknown, owner: string, taken: ReadonlySet<string>) {
  const read = aliasOf(alias);
  if (!read.id) return "alias-invalid";
  if (owner !== CORE && OFFICIAL[read.kind].has(read.id)) return "alias-official";
  return taken.has(aliasKey(read)) ? "alias-taken" : undefined;
}

// Each alias's id: one of a kind it names, official for another owner, or taken by another
// provider.
function namesReason(provider: DataProviderDescriptor, owner: string, registry: Registry) {
  const aliases: unknown = provider.aliases ?? [];
  if (!Array.isArray(aliases)) return "alias-invalid";
  const taken = new Set(
    registry
      .list<DataProviderDescriptor>("dataProvider")
      .filter((p) => p.id !== provider.id)
      .flatMap((p) => (p.aliases ?? []).map((a: Alias) => aliasKey(aliasOf(a)))),
  );
  return aliases.map((alias) => nameReason(alias, owner, taken)).find(Boolean);
}

/** Why a data provider is refused whole, or nothing. */
export function dataProviderReason(
  d: Descriptor,
  owner: string,
  registry: Registry,
): string | undefined {
  const provider = d as DataProviderDescriptor;
  if (provider.id.includes(".")) return "provider-id";
  if (typeof provider.resolve !== "function" || !Array.isArray(provider.fields)) return "invalid";
  return (
    fieldsReason(provider) ?? namesReason(provider, owner, registry) ?? aliasesReason(provider)
  );
}

/** The Engine's type of a declared field. */
export function engineType(field: FieldDescriptor): FieldType {
  if (field.type === "enum") return { kind: "enum", values: field.values };
  if (field.type === "set")
    return field.values ? { kind: "set", values: field.values } : { kind: "set" };
  return { kind: field.type };
}

/** The value as the field's type holds it, or undefined when it does not fit. */
export function fitValue(field: FieldDescriptor, value: unknown): FieldValue | undefined {
  switch (field.type) {
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "number":
    case "duration":
    case "datetime":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "percentage":
      return typeof value === "number" && value >= 0 && value <= 100 ? value : undefined;
    case "enum":
      return typeof value === "string" && field.values.includes(value) ? value : undefined;
    case "string":
      return typeof value === "string" && value.length <= MAX_TEXT ? value : undefined;
    case "date":
      return typeof value === "string" && DAY.test(value) ? value : undefined;
    case "set": {
      if (!Array.isArray(value) || value.length > MAX_MEMBERS) return undefined;
      if (!value.every((v) => typeof v === "string" && v.length <= MAX_TEXT)) return undefined;
      if (new Set(value).size !== value.length) return undefined;
      if (field.values && !value.every((v) => field.values?.includes(v))) return undefined;
      return [...value];
    }
  }
  return undefined;
}
