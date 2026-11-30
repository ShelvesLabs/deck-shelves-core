// Runs the manual environment's due timers until a promise settles.
import type { ManualEnvironment } from "./fakes";

export async function settled<T>(env: ManualEnvironment, promise: Promise<T>, ms = 0): Promise<T> {
  let done = false;
  let value: T | undefined;
  let error: unknown;
  promise.then(
    (v) => {
      done = true;
      value = v;
    },
    (e) => {
      done = true;
      error = e;
    },
  );
  for (let turn = 0; turn < 200 && !done; turn++) await env.advance(ms);
  if (!done) throw new Error("the promise did not settle");
  if (error) throw error;
  return value as T;
}
