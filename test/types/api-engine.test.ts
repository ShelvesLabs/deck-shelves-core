// The contract's shapes and the Engine's agree: what a plugin or a document holds reaches the
// Engine unchanged, and both name the same field types and operators.
import type {
  AliasCondition,
  AliasSortPart,
  DataCell,
  FieldDescriptor,
  FieldOperator as ApiFieldOperator,
  FieldOperators,
  FieldType as ApiFieldType,
  FilterAlias,
  OrderProviderDescriptor,
  PublicCondition,
  PublicFieldCondition,
  PublicShelf,
  PublicShelfSource,
  SortAlias,
} from "@deck-shelves/api";
import type {
  ItemId,
  CompositeChild,
  Condition,
  Definition,
  FilterDefinition,
  SortDefinition,
  SortPart,
  FieldCondition,
  FieldOperator,
  FieldType,
  FieldValue,
  Operators,
  Request,
  Sort,
} from "@santojon/resolver";
import type { FILTERS, GameField, SORTS } from "@open-gaming-tools/game-criteria";
import { describe, expectTypeOf, it } from "vitest";
import { engineType } from "../../src/broker/catalog";

type Entry = Extract<PublicShelfSource, { type: "composite" }>["sources"][number];

describe("the contract and the Engine", () => {
  it("share the condition tree", () => {
    expectTypeOf<PublicCondition>().toExtend<Condition>();
    expectTypeOf<PublicFieldCondition>().toExtend<FieldCondition>();
  });

  it("read a plugin's aliases and the official ones as the Engine's definitions", () => {
    expectTypeOf<AliasCondition>().toExtend<Definition>();
    expectTypeOf<FilterAlias>().toExtend<FilterDefinition>();
    expectTypeOf<AliasSortPart>().toExtend<SortPart>();
    expectTypeOf<SortAlias>().toExtend<SortDefinition>();
  });

  it("write the Engine's definitions as the contract's aliases", () => {
    expectTypeOf<FieldOperator>().toEqualTypeOf<ApiFieldOperator>();
    expectTypeOf<Definition>().toExtend<AliasCondition>();
    expectTypeOf<SortPart>().toExtend<AliasSortPart>();
  });

  it("take the game criteria's definitions and fields as the contract's shapes", () => {
    expectTypeOf<(typeof FILTERS)[string]["condition"]>().toExtend<AliasCondition>();
    expectTypeOf<(typeof SORTS)[string]["parts"][number]>().toExtend<AliasSortPart>();
    expectTypeOf<GameField["type"]>().toEqualTypeOf<FieldType>();
    expectTypeOf<GameField["uses"][number]>().toExtend<FieldDescriptor["uses"][number]>();
  });

  it("name the same field types, with the same operators for each", () => {
    expectTypeOf<ApiFieldType>().toEqualTypeOf<FieldType["kind"]>();
    expectTypeOf<keyof Operators>().toEqualTypeOf<ApiFieldType>();
    type Same<T extends ApiFieldType> = [keyof FieldOperators[T]] extends [Operators[T][number]]
      ? [Operators[T][number]] extends [keyof FieldOperators[T]]
        ? true
        : false
      : false;
    expectTypeOf<{ [T in ApiFieldType]: Same<T> }>().toEqualTypeOf<{ [T in ApiFieldType]: true }>();
  });

  it("carry a known cell's value, a field's type and a provider's order as the Engine reads them", () => {
    expectTypeOf<NonNullable<Extract<DataCell, { known: true }>["value"]>>().toExtend<FieldValue>();
    expectTypeOf(engineType).parameter(0).toEqualTypeOf<FieldDescriptor>();
    expectTypeOf(engineType).returns.toEqualTypeOf<FieldType>();
    expectTypeOf<Awaited<ReturnType<OrderProviderDescriptor["order"]>>>().toExtend<
      readonly ItemId[]
    >();
    expectTypeOf<NonNullable<Request["orders"]>[string]>().toEqualTypeOf<readonly ItemId[]>();
  });

  it("hold a shelf's sort and a composite entry's own pick in the Engine's shapes", () => {
    expectTypeOf<NonNullable<PublicShelf["sort"]>>().toExtend<Sort["keys"]>();
    expectTypeOf<NonNullable<PublicShelf["sortReverse"]>>().toExtend<
      NonNullable<Sort["reverse"]>
    >();
    expectTypeOf<NonNullable<Entry["limit"]>>().toExtend<NonNullable<CompositeChild["limit"]>>();
    expectTypeOf<NonNullable<Entry["manualOrder"]>>().toExtend<
      NonNullable<CompositeChild["placed"]>
    >();
    expectTypeOf<
      NonNullable<Extract<PublicShelfSource, { type: "composite" }>["postFilter"]>
    >().toExtend<Condition>();
  });
});
