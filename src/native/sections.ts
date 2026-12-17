// The plugin's sections in the client's own Quick Access tabs: one per area while the area is
// wanted, added once its anchor is offered, and the status the panel shows under each switch.
import type {
  Logger,
  QamAnchorReason,
  QamSectionHandle,
  QamSectionStatus,
  TabSectionsPort,
} from "../ports";
import { AREA_PLACES, NATIVE_AREAS, type NativeArea, switchedOn } from "./areas";

type Doc = Record<string, unknown>;

export type NativeStatus =
  | "off"
  | "paused"
  | "standing-by"
  | "waiting"
  | "unsupported"
  | "unavailable"
  | "failed"
  | "live";

/** What decides whether a section is wanted, besides its switches. */
export interface NativeConditions {
  document(): Doc | undefined;
  safeMode(): boolean;
  /** Whether this copy holds the sections beside other copies. */
  holds(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface NativeSectionsOptions {
  readonly port: TabSectionsPort;
  readonly conditions: NativeConditions;
  /** The section's title in the user's language. */
  readonly label: (area: NativeArea) => string;
  /** The section's content, which the place calls only while it shows. */
  readonly content: (area: NativeArea) => () => unknown;
  readonly log?: Logger;
}

interface AreaState {
  handle?: QamSectionHandle;
  label?: string;
  ended?: "failed" | "unavailable";
}

const REASON_STATUS: Partial<Record<QamAnchorReason, NativeStatus>> = {
  pending: "waiting",
  unsupported: "unsupported",
};

/** The statuses whose section is not in the client's tab for a reason other than the switches. */
const MEANWHILE: ReadonlySet<NativeStatus> = new Set([
  "waiting",
  "unsupported",
  "unavailable",
  "failed",
]);

// Why the switches, the plugin, Safe Mode or another copy keep the area's section out.
function blockedBy(conditions: NativeConditions, area: NativeArea): NativeStatus | undefined {
  const doc = conditions.document();
  if (!switchedOn(doc, area)) return "off";
  if (doc?.enabled !== true || conditions.safeMode()) return "paused";
  if (!conditions.holds()) return "standing-by";
  return undefined;
}

function sectionStatus(state: AreaState, reason: () => QamAnchorReason | undefined): NativeStatus {
  if (state.ended === "failed") return "failed";
  if (state.handle) return "live";
  return REASON_STATUS[reason() ?? "failed"] ?? "unavailable";
}

export function nativeSections(o: NativeSectionsOptions) {
  const { port, conditions } = o;
  const states = Object.fromEntries(NATIVE_AREAS.map((area) => [area, {}])) as Record<
    NativeArea,
    AreaState
  >;
  const listeners = new Set<() => void>();
  let stopChanges: (() => void) | undefined;
  let told = "";
  let stopped = false;

  const reasonOf = (area: NativeArea) => {
    const { tab, anchor } = AREA_PLACES[area];
    return port.anchors(tab).reasons[anchor];
  };
  const offered = (area: NativeArea) => {
    const { tab, anchor } = AREA_PLACES[area];
    return port.anchors(tab).anchors.includes(anchor);
  };

  const status = (area: NativeArea): NativeStatus =>
    blockedBy(conditions, area) ?? sectionStatus(states[area], () => reasonOf(area));
  const wanted = (area: NativeArea) => !stopped && blockedBy(conditions, area) === undefined;

  function tell() {
    const now = NATIVE_AREAS.map(status).join();
    if (now === told) return;
    told = now;
    for (const listener of [...listeners]) listener();
  }

  function drop(state: AreaState) {
    const handle = state.handle;
    state.handle = undefined;
    state.label = undefined;
    handle?.remove();
  }

  function ended(area: NativeArea, handle: QamSectionHandle, end: QamSectionStatus) {
    const state = states[area];
    if (state.handle !== handle) return;
    state.handle = undefined;
    state.label = undefined;
    state.ended = end.kind === "failed" ? "failed" : "unavailable";
    o.log?.warn("a section left the client's tab", { area, status: end.kind });
    sync();
  }

  function add(area: NativeArea, label: string) {
    const state = states[area];
    const { tab, anchor } = AREA_PLACES[area];
    let handle: QamSectionHandle | undefined;
    const onStatus = (end: QamSectionStatus) => handle && ended(area, handle, end);
    try {
      handle = port.add({ id: area, tab, anchor, label, content: o.content(area), onStatus });
    } catch (error) {
      o.log?.warn("a section was not added to the client's tab", { area, error: String(error) });
      return;
    }
    Object.assign(state, { handle, label, ended: undefined });
    o.log?.debug("a section was added to the client's tab", { area, tab, anchor });
  }

  // Placed already, or failed and left out until the user asks again.
  const settled = (state: AreaState, label: string) =>
    state.ended === "failed" || (state.handle !== undefined && state.label === label);

  function place(area: NativeArea) {
    const label = o.label(area);
    if (settled(states[area], label)) return;
    if (offered(area)) add(area, label);
  }

  function syncArea(area: NativeArea) {
    // Turning the area off and on is one of the ways a failed section is tried again.
    if (!switchedOn(conditions.document(), area)) states[area].ended = undefined;
    if (wanted(area)) place(area);
    else drop(states[area]);
  }

  function unfollow() {
    stopChanges?.();
    stopChanges = undefined;
  }

  // One subscription to the anchors while any area is wanted.
  function follow() {
    if (NATIVE_AREAS.some(wanted)) stopChanges ??= port.onChange(sync);
    else unfollow();
  }

  function sync() {
    if (stopped) return;
    for (const area of NATIVE_AREAS) syncArea(area);
    follow();
    tell();
  }

  const unheard = conditions.subscribe(sync);
  sync();

  return {
    status,
    /** Whether the panel section the area stands in for shows while its section is away. */
    meanwhile: (area: NativeArea) => MEANWHILE.has(status(area)),
    /** Adds again a section that ended failed. */
    retry(area: NativeArea) {
      states[area].ended = undefined;
      sync();
    },
    /** Puts the sections again where their label changed, as after a change of language. */
    relabel: sync,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stop() {
      if (stopped) return;
      stopped = true;
      unheard();
      for (const area of NATIVE_AREAS) drop(states[area]);
      unfollow();
      listeners.clear();
    },
  };
}

export type NativeSections = ReturnType<typeof nativeSections>;
