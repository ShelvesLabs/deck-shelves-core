// The definitions of every filter type, sort key and rule kind, from the aliases the registered
// data providers declare: the core's `game` and `device` providers and a plugin's alike.
import type { DataProviderDescriptor, FilterAlias, RuleAlias, SortAlias } from "@deck-shelves/api";
import type {
  Definition,
  Definitions,
  FilterDefinition,
  SortDefinition,
} from "@shelveslabs/resolver";
import type { Registry } from "../registry/registry";

export interface RuleDefinition {
  readonly condition: Definition;
  readonly evidence?: Definition;
}

export interface AllDefinitions extends Definitions {
  readonly rules: Readonly<Record<string, RuleDefinition>>;
}

export function definitionsOf(registry: Registry): AllDefinitions {
  const filters: Record<string, FilterDefinition> = {};
  const sorts: Record<string, SortDefinition> = {};
  const rules: Record<string, RuleDefinition> = {};
  for (const provider of registry.list<DataProviderDescriptor>("dataProvider")) {
    for (const alias of provider.aliases ?? []) {
      if ("filterType" in alias) filters[alias.filterType] = alias as FilterAlias;
      else if ("ruleKind" in alias) rules[alias.ruleKind] = alias as RuleAlias as RuleDefinition;
      else sorts[(alias as SortAlias).sortKey] = alias;
    }
  }
  return { filters, sorts, rules };
}
