// The two shapes a document's filter trees come in: the earlier line's below version 3, and
// conditions from version 3 on.
import { readCondition, readFilter } from "./conditions";
import { readEarlierFlatFilter, readEarlierGroup } from "./earlier-trees";
import type { Doc, Issues, Read } from "./values";

export interface Trees {
  // A child filter, and the tree of a smart shelf, a saved filter and a saved smart filter.
  readonly tree: Read;
  // A filter source's filter.
  readonly filter: (value: unknown, at: string, issues: Issues) => Doc;
  readonly keys: {
    readonly smartShelf: string;
    readonly savedFilter: string;
    readonly savedSmartFilter: string;
  };
  // The earlier line dropped a saved filter without its group; a condition is optional.
  readonly savedFilterNeedsTree: boolean;
}

export const EARLIER_TREES: Trees = {
  tree: readEarlierGroup,
  filter: readEarlierFlatFilter,
  keys: { smartShelf: "filterGroup", savedFilter: "group", savedSmartFilter: "filterGroup" },
  savedFilterNeedsTree: true,
};

export const CONDITIONS: Trees = {
  tree: readCondition,
  filter: readFilter,
  keys: { smartShelf: "condition", savedFilter: "condition", savedSmartFilter: "condition" },
  savedFilterNeedsTree: false,
};
