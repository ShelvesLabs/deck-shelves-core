// The entities an alert can follow, by the list each lives in, and what deleting one of them does to
// the alerts that follow it.
type Doc = Record<string, unknown>;

export type TargetKind = "shelf" | "smartShelf" | "savedFilter" | "savedSmartFilter";

/** The list each target kind lives in, in the order the dialog lists them. */
export const TARGET_LISTS: Readonly<Record<TargetKind, string>> = {
  shelf: "shelves",
  smartShelf: "smartShelves",
  savedFilter: "savedFilters",
  savedSmartFilter: "savedSmartFilters",
};

export const TARGET_KINDS = Object.keys(TARGET_LISTS) as TargetKind[];

const KIND_OF_LIST = new Map(TARGET_KINDS.map((kind) => [TARGET_LISTS[kind], kind]));

/** The target kind of an entity of a list; none for a list no alert follows. */
export const kindOfList = (list: string): TargetKind | undefined => KIND_OF_LIST.get(list);

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const follows = (alert: unknown, kind: TargetKind, id: string) =>
  isRecord(alert) && isRecord(alert.target) && alert.target.kind === kind && alert.target.id === id;

const alertList = (doc: Doc): unknown[] => (Array.isArray(doc.alerts) ? doc.alerts : []);

/** How many alerts follow an entity. */
export const alertsOn = (doc: Doc | undefined, kind: TargetKind, id: string): number =>
  doc ? alertList(doc).filter((a) => follows(a, kind, id)).length : 0;

/** The document without the alerts that follow an entity; the same document when none does. */
export function withoutAlertsOn<T extends Doc>(
  doc: T,
  kind: TargetKind | undefined,
  id: string,
): T {
  if (!kind || alertsOn(doc, kind, id) === 0) return doc;
  return { ...doc, alerts: alertList(doc).filter((a) => !follows(a, kind, id)) };
}

/** Whether an enabled alert follows an entity. */
export const alertedOn = (doc: Doc | undefined, kind: TargetKind, id: string): boolean =>
  !!doc && alertList(doc).some((a) => follows(a, kind, id) && (a as Doc).enabled !== false);

/** Every entity an alert can follow, the kinds in their order. */
export function targetEntities(doc: Doc | undefined): { kind: TargetKind; entity: Doc }[] {
  const listed = (kind: TargetKind) => {
    const list = doc?.[TARGET_LISTS[kind]];
    return Array.isArray(list) ? list.filter(isRecord) : [];
  };
  return TARGET_KINDS.flatMap((kind) => listed(kind).map((entity) => ({ kind, entity })));
}
