// The definitions of every filter type, sort key and rule kind, from the aliases the registered
// data providers declare: the core's `game` and `device` providers and a plugin's alike.
import type { DataProviderDescriptor, FilterAlias, RuleAlias, SortAlias } from "@deck-shelves/api";
import type { Definitions } from "@santojon/resolver";
import type { Registry } from "../registry/registry";

export type RuleDefinition = Pick<RuleAlias, "condition" | "evidence">;

// The resolver reads an alias as its definition; the members it does not know are read in
// `prepared`.
export interface AllDefinitions extends Definitions {
  readonly filters: Readonly<Record<string, FilterAlias>>;
  readonly sorts: Readonly<Record<string, SortAlias>>;
  readonly rules: Readonly<Record<string, RuleDefinition>>;
}

interface Collected {
  filters: Record<string, FilterAlias>;
  sorts: Record<string, SortAlias>;
  rules: Record<string, RuleDefinition>;
}

function collect(alias: FilterAlias | SortAlias | RuleAlias, into: Collected): void {
  if ("filterType" in alias) into.filters[alias.filterType] = alias;
  else if ("ruleKind" in alias) into.rules[alias.ruleKind] = alias;
  else into.sorts[alias.sortKey] = alias;
}

export function definitionsOf(registry: Pick<Registry, "list">): AllDefinitions {
  const into: Collected = { filters: {}, sorts: {}, rules: {} };
  for (const provider of registry.list<DataProviderDescriptor>("dataProvider"))
    for (const alias of provider.aliases ?? []) collect(alias, into);
  return into;
}
