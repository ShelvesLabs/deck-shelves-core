// The activation's sections in the client's tabs, for the panel and the diagnostics to read.
import { useMemo } from "react";
import { AREA_PLACES, NATIVE_AREAS, type NativeArea, sectionOf } from "../../native/areas";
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

export interface Meanwhile {
  readonly keys: ReadonlySet<string>;
  /** The sections drawn while hidden: those holding a mirrored row, and the whole ones. */
  readonly sections: ReadonlySet<string>;
  /** The sections drawn whole while hidden. */
  readonly whole: ReadonlySet<string>;
}

const NOTHING: Meanwhile = { keys: new Set(), sections: new Set(), whole: new Set() };

/** The hide keys and section ids the panel draws while their area's section is away. */
export function shownMeanwhile(facade: Presentation): Meanwhile {
  const sections = nativeOf(facade);
  const areas = sections ? NATIVE_AREAS.filter((area) => sections.meanwhile(area)) : [];
  if (areas.length === 0) return NOTHING;
  const keys = areas.flatMap((area) => AREA_PLACES[area].mirrored);
  const whole = areas.flatMap((area) => AREA_PLACES[area].section ?? []);
  const holding = keys.map((key) => sectionOf(key) ?? "");
  return { keys: new Set(keys), sections: new Set([...holding, ...whole]), whole: new Set(whole) };
}

/** The statuses, drawn again whenever one changes. */
export function useNativeStatuses(facade: Presentation): string {
  const reading = useMemo(() => nativeReading(facade), [facade]);
  return useReading(reading);
}

export function useMeanwhile(facade: Presentation): Meanwhile {
  useNativeStatuses(facade);
  return shownMeanwhile(facade);
}
