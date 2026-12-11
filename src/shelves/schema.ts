// The schema the shelves' requests are read against: the game criteria's fields, then every
// registered provider's, with the official fields behind the Engine's own rules.
import type { DataProviderDescriptor } from "@deck-shelves/api";
import type { FieldType, Schema } from "@santojon/resolver";
import { engineType } from "../broker/catalog";
import { CRITERIA_SCHEMA } from "../providers/definitions";
import type { Registry } from "../registry/registry";
import { ROLES } from "./gather";

export function schemaOf(registry: Pick<Registry, "list">): Schema {
  const fields: Record<string, FieldType> = { ...CRITERIA_SCHEMA.fields };
  for (const provider of registry.list<DataProviderDescriptor>("dataProvider"))
    for (const field of provider.fields) fields[field.id] = engineType(field);
  return { fields, roles: ROLES };
}
