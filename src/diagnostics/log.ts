// The last entries the core logged, newest first, for the Developer tab. The debug ones are kept
// and passed on to the edition's logger only while asked for; the others always.
import type { EnvironmentPort, LogFields, Logger } from "../ports";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  readonly id: number;
  /** Milliseconds since the epoch. */
  readonly time: number;
  readonly level: LogLevel;
  readonly message: string;
  readonly context?: string;
}

const KEPT = 100;

function contextOf(fields: LogFields | undefined): string | undefined {
  if (!fields || Object.keys(fields).length === 0) return undefined;
  try {
    return JSON.stringify(fields);
  } catch {
    return String(fields);
  }
}

export function logBook(clock: EnvironmentPort["clock"]) {
  let entries: readonly LogEntry[] = [];
  let next = 0;
  let verbose = false;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  const keep = (level: LogLevel, message: string, fields?: LogFields) => {
    entries = [
      { id: next++, time: clock.now(), level, message, context: contextOf(fields) },
      ...entries,
    ].slice(0, KEPT);
    tell();
  };
  return {
    /** The edition's logger, with the entries kept here as well. */
    logger(into?: Logger): Logger {
      return {
        debug(message, fields) {
          if (!verbose) return;
          keep("debug", message, fields);
          into?.debug(message, fields);
        },
        info(message, fields) {
          keep("info", message, fields);
          into?.info(message, fields);
        },
        warn(message, fields) {
          keep("warn", message, fields);
          into?.warn(message, fields);
        },
        error(message, fields) {
          keep("error", message, fields);
          into?.error(message, fields);
        },
      };
    },
    /** Keeps and passes on the debug entries too while on. */
    setVerbose(on: boolean) {
      verbose = on;
    },
    current: () => entries,
    clear() {
      entries = [];
      tell();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type LogBook = ReturnType<typeof logBook>;
