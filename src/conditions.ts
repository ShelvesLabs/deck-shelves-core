// The condition tree that filter sources, smart shelves, saved filters and child filters keep to
// choose apps. Kept apart from the settings code and free of any client, storage or DOM import, as
// the resolver that runs it will be.

/** Passes the apps a filter type passes with these options, or exactly the others when negated. */
export interface FilterCondition {
  readonly filter: string;
  readonly options?: Readonly<Record<string, unknown>>;
  readonly negate?: true;
}

/** Passes an app when all of its conditions pass it, or any one; without conditions, every app. */
export interface ConditionGroup {
  readonly match: "all" | "any";
  readonly conditions: readonly Condition[];
  readonly negate?: true;
}

export type Condition = FilterCondition | ConditionGroup;
