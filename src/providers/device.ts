// The `device` data provider, for the one entity `local`: the Environment port's readings, the
// screen's ratio, the settings' offline mode and the last game the session started, with the
// visibility and trigger rule kinds as its aliases.
import type { DataCell, DataProviderDescriptor, FieldDescriptor } from "@deck-shelves/api";
import type { AppEventsPort, DeviceReadings, EnvironmentPort, LibraryPort } from "../ports";
import { RULE_ALIASES } from "./rules";

type Kind = "string" | "number" | "percentage" | "boolean" | "set";
type Value = boolean | number | string | readonly string[];

const field = (name: string, type: Kind, displayName: string): FieldDescriptor => ({
  id: `device.${name}`,
  scope: "device",
  type,
  displayName,
  uses: ["filter"],
  dependsOnAccount: false,
});

export const DEVICE_FIELDS: readonly FieldDescriptor[] = [
  field("family", "string", "Device family"),
  field("kind", "string", "Device"),
  field("batteryLevel", "percentage", "Battery level"),
  field("charging", "boolean", "Charging"),
  field("discharging", "boolean", "On battery"),
  field("externalDisplay", "boolean", "External display"),
  field("screenWidth", "number", "Screen width"),
  field("screenHeight", "number", "Screen height"),
  field("aspectRatio", "number", "Screen ratio"),
  field("externalController", "boolean", "Controller connected"),
  field("inputMode", "string", "Input mode"),
  field("mountedLibraries", "set", "Mounted library folders"),
  field("mountedLibraryCategories", "set", "Mounted library kinds"),
  field("gameRunning", "boolean", "Game running"),
  field("lastGameNonSteam", "boolean", "Last game outside Steam"),
  field("offlineMode", "boolean", "Offline mode"),
  field("performanceRead", "boolean", "Performance read"),
  field("cpuPercent", "percentage", "CPU use"),
  field("memoryAvailablePercent", "percentage", "Free memory"),
  field("framesPerSecond", "number", "Frame rate"),
  field("bluetoothConnected", "set", "Bluetooth devices connected"),
  field("headphones", "boolean", "Headphones"),
  field("storageFreePercent", "percentage", "Free storage"),
];

/** What the device provider reads besides the Environment port. */
export interface DeviceSession {
  /** Whether the settings' offline mode is on. */
  offlineMode(): boolean;
  /** Whether the last game started in this session is outside Steam; undefined before one. */
  lastGameNonSteam(): boolean | undefined;
  /** The readings a developer simulates over the real ones. */
  simulated?(): Partial<DeviceReadings>;
  subscribe(listener: () => void): () => void;
}

const distinct = (list: readonly string[] | undefined) => (list ? [...new Set(list)] : undefined);

function valuesOf(real: DeviceReadings, session?: DeviceSession): Record<string, unknown> {
  const readings = { ...real, ...session?.simulated?.() };
  const { screenWidth: width, screenHeight: height } = readings;
  return {
    ...readings,
    aspectRatio: width && height ? width / height : undefined,
    mountedLibraries: distinct(readings.mountedLibraries),
    mountedLibraryCategories: distinct(readings.mountedLibraryCategories),
    bluetoothConnected: distinct(readings.bluetoothConnected),
    lastGameNonSteam: session?.lastGameNonSteam(),
    offlineMode: session ? session.offlineMode() : undefined,
  };
}

export function deviceProvider(
  environment: EnvironmentPort,
  session?: DeviceSession,
): DataProviderDescriptor {
  return {
    id: "device",
    displayName: "Device",
    fields: DEVICE_FIELDS,
    aliases: RULE_ALIASES,
    async resolve(query) {
      const values = valuesOf(environment.device?.read() ?? {}, session);
      const row: Record<string, DataCell> = {};
      for (const id of query.fields) {
        const value = values[id.slice("device.".length)] as Value | undefined;
        row[id] = value === undefined ? { known: false } : { known: true, value };
      }
      const cells = Object.fromEntries(
        query.entities.map((entity) => [entity, entity === "local" ? row : {}]),
      );
      return { cells, complete: query.entities.every((e) => e === "local") };
    },
    subscribe(onChange) {
      const stops = [
        environment.device?.subscribe(() => onChange({})),
        session?.subscribe(() => onChange({})),
      ];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
  };
}

const SHORTCUT_IDS = 0x7fffffff;

/** The settings' offline mode and the last game the session started, from the document, the app
 *  events and the library. */
export function deviceSession(o: {
  readonly offlineMode: () => boolean;
  readonly onDocument?: (listener: () => void) => () => void;
  readonly appEvents?: AppEventsPort;
  readonly library: LibraryPort;
}): DeviceSession & {
  simulated(): Partial<DeviceReadings>;
  simulate(readings: Partial<DeviceReadings>): void;
  teardown(): void;
} {
  const listeners = new Set<() => void>();
  let last: boolean | undefined;
  let simulated: Partial<DeviceReadings> = {};
  let offline = o.offlineMode();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  // A shortcut the library does not list yet is known by its id range.
  const nonSteam = (appId: number) => {
    const app = o.library.apps().find((a) => a.appId === appId);
    return app ? app.kind === "shortcut" : appId > SHORTCUT_IDS;
  };
  const stops = [
    o.appEvents?.subscribe((event) => {
      if (event.kind !== "start" || !event.appId) return;
      last = nonSteam(event.appId);
      notify();
    }),
    o.onDocument?.(() => {
      if (o.offlineMode() === offline) return;
      offline = !offline;
      notify();
    }),
  ];
  return {
    offlineMode: () => offline,
    lastGameNonSteam: () => last,
    simulated: () => simulated,
    /** Held for this activation only; an empty one gives the real readings back. */
    simulate(readings) {
      simulated = readings;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    teardown() {
      for (const stop of stops) stop?.();
      listeners.clear();
    },
  };
}
