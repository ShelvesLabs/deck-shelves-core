// A widget where the user put it: the context its provider is asked for data with, and whether it
// is drawn, keeps its place empty or leaves, by the same rule lists a shelf has and by what the
// provider says of its latest value.
import type {
  PublicRuleList,
  WidgetContext,
  WidgetPlace,
  WidgetProviderDescriptor,
  WidgetRules,
  WidgetShelf,
  WidgetSize,
} from "@deck-shelves/api";
import { ruleList } from "../editor/rules";
import type { Visibility } from "../visibility/visibility";

/** A widget as the user placed it, its rules stored as a shelf stores them. */
export interface WidgetPlacement {
  readonly provider: string;
  readonly place: WidgetPlace;
  readonly size: WidgetSize;
  readonly visibility?: unknown;
  readonly autoPin?: unknown;
  readonly autoCollapse?: unknown;
  /** `reserve` keeps the place of a widget with nothing to show; it leaves otherwise. */
  readonly whenEmpty?: "reserve" | "close";
}

/** Where the widget is drawn now. */
export interface WidgetSpot {
  readonly focusedAppid: number | null;
  readonly shelfId: string | null;
  /** The shelf the widget sits inside, for the `shelf` place. */
  readonly shelf?: WidgetShelf;
  readonly signal: AbortSignal;
}

export type WidgetState = "shown" | "reserved" | "gone";

type Rules = Pick<Visibility, "holds">;

const listOf = (value: unknown): PublicRuleList | undefined => {
  const list = ruleList(value);
  return list.rules.length > 0 ? list : undefined;
};

export function widgetRules(p: WidgetPlacement): WidgetRules {
  const lists = { visibility: p.visibility, pin: p.autoPin, collapse: p.autoCollapse };
  return Object.fromEntries(
    Object.entries(lists).flatMap(([name, value]) => {
      const list = listOf(value);
      return list ? [[name, list]] : [];
    }),
  );
}

export function widgetContext(p: WidgetPlacement, spot: WidgetSpot): WidgetContext {
  return {
    focusedAppid: spot.focusedAppid,
    shelfId: spot.shelfId,
    size: p.size,
    place: p.place,
    signal: spot.signal,
    shelf: p.place === "shelf" ? (spot.shelf ?? null) : null,
    rules: widgetRules(p),
  };
}

// A provider that throws has something to show: the widget stays as it was asked for.
function isEmpty(provider: WidgetProviderDescriptor, data: unknown): boolean {
  try {
    return provider.isEmpty?.(data) === true;
  } catch {
    return false;
  }
}

/** Off the screen while its visibility does not hold; with nothing to show, its place kept empty
 *  or left, as the user picked. */
export function widgetState(
  p: WidgetPlacement,
  rules: Rules,
  provider: WidgetProviderDescriptor,
  data: unknown,
): WidgetState {
  if (!rules.holds(p.visibility)) return "gone";
  if (!isEmpty(provider, data)) return "shown";
  return p.whenEmpty === "reserve" ? "reserved" : "gone";
}

/** Whether the widget's pin rule holds now; never without one. */
export const widgetPinned = (p: WidgetPlacement, rules: Rules): boolean =>
  !!listOf(p.autoPin) && rules.holds(p.autoPin);

/** Whether the widget's collapse rule holds now; never without one. */
export const widgetCollapsed = (p: WidgetPlacement, rules: Rules): boolean =>
  !!listOf(p.autoCollapse) && rules.holds(p.autoCollapse);

/** The widgets of one place in their order, the pinned ones first. */
export function widgetOrder<T extends WidgetPlacement>(
  placements: readonly T[],
  rules: Rules,
): T[] {
  const pinned = placements.filter((p) => widgetPinned(p, rules));
  return [...pinned, ...placements.filter((p) => !pinned.includes(p))];
}
