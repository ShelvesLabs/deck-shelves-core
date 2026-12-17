// The activation's sections in the client's tabs, for the panel and the diagnostics to read.
import { useMemo } from "react";
import { AREA_PLACES, NATIVE_AREAS, type NativeArea } from "../../native/areas";
import type { NativeSections, NativeStatus } from "../../native/sections";
import type { Presentation, Reading } from "../facade";
import { useReading } from "../screen-context";

const kept = new WeakMap<Presentation, NativeSections>();
const heard = new WeakMap<Presentation, Set<() => void>>();

function listenersOf(facade: Presentation): Set<() => void> {
  const listeners = heard.get(facade) ?? new Set<() => void>();
  heard.set(facade, listeners);
  return listeners;
}

function tell(facade: Presentation) {
  for (const listener of Array.from(listenersOf(facade))) listener();
}

export function keepNative(facade: Presentation, sections: NativeSections): () => void {
  kept.set(facade, sections);
  const unheard = sections.subscribe(() => tell(facade));
  tell(facade);
  return () => {
    unheard();
    if (kept.get(facade) === sections) kept.delete(facade);
    tell(facade);
  };
}

export const nativeOf = (facade: Presentation): NativeSections | undefined => kept.get(facade);

/** Each area's status, for the configuration summary; none without the Tab sections port. */
export function nativeStatuses(facade: Presentation): Record<NativeArea, NativeStatus> | undefined {
  const sections = nativeOf(facade);
  if (!sections) return undefined;
  return Object.fromEntries(NATIVE_AREAS.map((area) => [area, sections.status(area)])) as Record<
    NativeArea,
    NativeStatus
  >;
}

/** The areas' statuses as one value that changes whenever one of them does. */
export function nativeReading(facade: Presentation): Reading<string> {
  return {
    current: () => Object.values(nativeStatuses(facade) ?? {}).join(" "),
    subscribe(listener) {
      const listeners = listenersOf(facade);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const NOTHING: ReadonlySet<string> = new Set();

/** The panel sections drawn whole while hidden, as their area's section is away. */
export function shownMeanwhile(facade: Presentation): ReadonlySet<string> {
  const sections = nativeOf(facade);
  const areas = sections ? NATIVE_AREAS.filter((area) => sections.meanwhile(area)) : [];
  return areas.length === 0 ? NOTHING : new Set(areas.map((area) => AREA_PLACES[area].section));
}

/** The statuses, drawn again whenever one changes. */
export function useNativeStatuses(facade: Presentation): string {
  const reading = useMemo(() => nativeReading(facade), [facade]);
  return useReading(reading);
}

export function useMeanwhile(facade: Presentation): ReadonlySet<string> {
  useNativeStatuses(facade);
  return shownMeanwhile(facade);
}
