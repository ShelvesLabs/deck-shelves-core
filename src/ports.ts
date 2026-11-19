// What an edition passes the core for the place it runs in.

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export type BackendFailure = "not-ready" | "timed-out" | "failed";

export class BackendError extends Error {
  constructor(
    readonly reason: BackendFailure,
    message: string = reason,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

export interface BackendPort {
  /** Calls a method with named arguments; rejects with a `BackendError`. */
  call(method: string, args?: Readonly<Record<string, unknown>>): Promise<unknown>;
  /** Listens to a backend event; the result stops listening. */
  on(event: string, listener: (payload: unknown) => void): () => void;
}

/** Key-value storage private to the plugin, holding JSON values. */
export interface StoragePort {
  /** The value under `key`, or undefined when there is none. */
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface EnvironmentPort {
  readonly clock: { now(): number };
  /** Runs `run` once after `ms`; the result cancels it. */
  readonly timers: { set(ms: number, run: () => void): () => void };
}
