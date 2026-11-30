// The catalog's rules: which data providers may register, the Engine's type of each field, and
// whether a provider's value fits its field.
import type {
  AliasCondition,
  DataProviderDescriptor,
  FieldDescriptor,
  FilterAlias,
  RuleAlias,
  SortAlias,
} from "@deck-shelves/api";
import { type FieldType, type FieldValue, OPERATORS } from "@shelveslabs/resolver";
import { CORE, OFFICIAL_FILTERS, OFFICIAL_RULES, OFFICIAL_SORTS } from "../registry/official";
import type { Descriptor, Registry } from "../registry/registry";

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
  if (!Array.isArray(field.uses) || field.uses.length === 0) return "field-uses";
  if (!field.uses.every((use) => USES.has(use))) return "field-uses";
  return undefined;
}

type Alias = FilterAlias | SortAlias | RuleAlias;
type AliasKind = "filter" | "sort" | "rule";

const CLOCKS = new Set(["hour", "weekday", "month", "day"]);

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

// Every field an alias names, at any depth; `undefined` when a node is neither shape.
function fieldsOf(c: unknown, out: string[], depth = 0): string[] | undefined {
  if (!isObject(c) || depth > 32) return undefined;
  if (typeof c.field === "string") {
    out.push(c.field);
    return out;
  }
  if (typeof c.clock === "string") return CLOCKS.has(c.clock) ? out : undefined;
  const nested: unknown[] = [];
  if (Array.isArray(c.conditions)) nested.push(...c.conditions);
  else if (isObject(c.conditions) && isObject(c.conditions.each)) nested.push(c.conditions.each);
  else if (!isObject(c.conditions) && typeof c.option !== "string") return undefined;
  if (isObject(c.cases)) nested.push(...Object.values(c.cases));
  for (const key of ["ifMissing", "ifEmpty", "otherwise"]) if (key in c) nested.push(c[key]);
  for (const x of nested) if (!fieldsOf(x, out, depth + 1)) return undefined;
  return out;
}

function aliasOf(alias: unknown): { id: string; kind: AliasKind; fields?: string[] } {
  if (isObject(alias) && typeof alias.filterType === "string")
    return { id: alias.filterType, kind: "filter", fields: fieldsOf(alias.condition, []) };
  if (isObject(alias) && typeof alias.ruleKind === "string") {
    const fields = fieldsOf(alias.condition, []);
    const evidence = "evidence" in alias ? fieldsOf(alias.evidence, []) : [];
    return {
      id: alias.ruleKind,
      kind: "rule",
      fields: fields && evidence ? [...fields, ...evidence] : undefined,
    };
  }
  if (isObject(alias) && typeof alias.sortKey === "string" && Array.isArray(alias.parts)) {
    const fields: string[] = [];
    for (const part of alias.parts as unknown[]) {
      if (!isObject(part)) return { id: alias.sortKey, kind: "sort" };
      if (typeof part.field === "string") fields.push(part.field);
      else if (!fieldsOf(part.condition as AliasCondition, fields))
        return { id: alias.sortKey, kind: "sort" };
    }
    return { id: alias.sortKey, kind: "sort", fields };
  }
  return { id: "", kind: "filter" };
}

const aliasKey = (a: { id: string; kind: string }) => `${a.kind} ${a.id}`;

/** Why a data provider is refused whole, or nothing. */
export function dataProviderReason(
  d: Descriptor,
  owner: string,
  registry: Registry,
): string | undefined {
  const provider = d as DataProviderDescriptor;
  if (provider.id.includes(".")) return "provider-id";
  if (typeof provider.resolve !== "function" || !Array.isArray(provider.fields)) return "invalid";
  const seen = new Set<string>();
  for (const field of provider.fields) {
    const reason = fieldReason(field, provider.id, seen);
    if (reason) return reason;
  }
  const taken = new Set(
    registry
      .list<DataProviderDescriptor>("dataProvider")
      .filter((p) => p.id !== provider.id)
      .flatMap((p) => (p.aliases ?? []).map((a: Alias) => aliasKey(aliasOf(a)))),
  );
  for (const alias of provider.aliases ?? []) {
    const read = aliasOf(alias);
    if (!read.id || !read.fields) return "alias-invalid";
    const official = { filter: OFFICIAL_FILTERS, sort: OFFICIAL_SORTS, rule: OFFICIAL_RULES }[
      read.kind
    ];
    if (owner !== CORE && official.has(read.id)) return "alias-official";
    if (!read.fields.every((f) => seen.has(f))) return "alias-field";
    if (taken.has(aliasKey(read))) return "alias-taken";
  }
  return undefined;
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
