// The rules each kind of shelf source is read with: what a collection, a tab, a game list, another
// plugin's source, a smart shelf and an online store keep, drop, order and count. The Engine takes
// them as the families its sources name.
import type { SourcePolicy } from "@santojon/resolver";

// A collection or a tab leaves hidden games out unless the shelf asks for them, keeps only the
// library's games once a child filter narrows it, and does not read the shelf's own condition.
const HELD = {
  membership: "libraryIfFiltered",
  hidden: "leaveOutUnlessAsked",
  condition: "skip",
  dedupe: "added",
} as const;

/** Each kind of shelf source's rules, by the family its source names. */
export const SOURCE_FAMILIES = {
  collection: { ...HELD, total: "counted" },
  tab: HELD,
  list: { membership: "library" },
  external: { dedupe: "added" },
  smart: { order: "givenIfManual" },
  online: { slack: { ofLimit: 0.5, atLeast: 10 } },
} as const satisfies Readonly<Record<string, SourcePolicy>>;
