// In-memory ports for the core's tests.
import {
  BackendError,
  type BackendPort,
  type EnvironmentPort,
  type LogFields,
  type Logger,
  type StoragePort,
} from "../../src/ports";

export interface MemoryStorage extends StoragePort {
  readonly entries: Map<string, unknown>;
  readonly calls: string[];
}

// Storage that keeps copies of its values, as a JSON store does.
export function memoryStorage(initial: Readonly<Record<string, unknown>> = {}): MemoryStorage {
  const entries = new Map(
    Object.entries(initial).map(([key, value]) => [key, structuredClone(value)]),
  );
  const calls: string[] = [];
  return {
    entries,
    calls,
    async read(key) {
      calls.push(`read ${key}`);
      return structuredClone(entries.get(key));
    },
    async write(key, value) {
      calls.push(`write ${key}`);
      entries.set(key, structuredClone(value));
    },
    async remove(key) {
      calls.push(`remove ${key}`);
      entries.delete(key);
    },
  };
}

export type BackendHandler = (args: Readonly<Record<string, unknown>>) => unknown;

export interface ScriptedBackend extends BackendPort {
  readonly calls: { readonly method: string; readonly args: Readonly<Record<string, unknown>> }[];
  on(event: string, listener: (payload: unknown) => void): () => void;
  // Holds every call from now on until the result is called.
  hold(): () => void;
  emit(event: string, payload: unknown): void;
}

export function scriptedBackend(handlers: Record<string, BackendHandler> = {}): ScriptedBackend {
  const calls: ScriptedBackend["calls"] = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let gate: Promise<void> | undefined;
  return {
    calls,
    async call(method, args = {}) {
      calls.push({ method, args: structuredClone(args) });
      await gate;
      const handler = handlers[method];
      if (!handler) throw new BackendError("failed", `no method ${method}`);
      return structuredClone(await handler(structuredClone(args)));
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
      return () => set.delete(listener);
    },
    hold() {
      let release = () => {};
      gate = new Promise((resolve) => {
        release = () => {
          gate = undefined;
          resolve();
        };
      });
      return release;
    },
    emit(event, payload) {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    },
  };
}

export interface ManualEnvironment extends EnvironmentPort {
  advance(ms: number): Promise<void>;
  readonly pending: number;
}

// Enough turns for a chain of awaits started by a timer to settle before the next one runs.
async function settle(): Promise<void> {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
}

export function manualEnvironment(start = 0): ManualEnvironment {
  let now = start;
  let next = 0;
  const timers = new Map<number, { due: number; run: () => void }>();
  return {
    clock: { now: () => now, offsetMinutes: () => 0 },
    timers: {
      set(ms, run) {
        const id = next++;
        timers.set(id, { due: now + Math.max(0, ms), run });
        return () => timers.delete(id);
      },
    },
    get pending() {
      return timers.size;
    },
    async advance(ms) {
      const until = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].sort(([, a], [, b]) => a.due - b.due)[0];
        if (!due || due[1].due > until) break;
        timers.delete(due[0]);
        now = due[1].due;
        due[1].run();
        await settle();
      }
      now = until;
    },
  };
}

export interface RecordingLog extends Logger {
  readonly entries: {
    readonly level: string;
    readonly message: string;
    readonly fields?: LogFields;
  }[];
}

export function recordingLog(): RecordingLog {
  const entries: RecordingLog["entries"] = [];
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      entries.push(fields ? { level, message, fields } : { level, message });
    };
  return { entries, debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}
