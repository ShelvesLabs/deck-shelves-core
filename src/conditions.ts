// The condition tree is the Engine's: one shape for the documents, the resolver and the editors.
export type {
  Condition,
  ConditionGroup,
  FieldCondition,
  FilterCondition,
} from "@santojon/resolver";

/** Whether a group answers by its bounds, as a weighted or a count group does, rather than by
 *  `all` or `any`. */
export const isBounded = (group: object): boolean =>
  "match" in group && (group.match === "weighted" || group.match === "count");
