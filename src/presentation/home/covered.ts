// Whether something lies over the Home: one of the plugin's own overlays, a game in play, or what
// the place reports of the client's own.
import type { DeviceReadings } from "../../ports";
import type { Reading } from "../facade";

type Device = { read(): DeviceReadings; subscribe(listener: () => void): () => void };

/** A yes or no the plugin sets itself. */
export function flag(): Reading<boolean> & { set(next: boolean): void } {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    current: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** A game in play, from the device's readings. */
export const inGame = (device: Device | undefined): Reading<boolean> | undefined =>
  device && {
    current: () => device.read().gameRunning === true,
    subscribe: (listener) => device.subscribe(listener),
  };

/** Yes while any of them says yes; the missing ones say no. */
export function anyOf(readings: readonly (Reading<boolean> | undefined)[]): Reading<boolean> {
  const present = readings.filter((r): r is Reading<boolean> => r !== undefined);
  return {
    current: () => present.some((r) => r.current()),
    subscribe(listener) {
      const stops = present.map((r) => r.subscribe(listener));
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
