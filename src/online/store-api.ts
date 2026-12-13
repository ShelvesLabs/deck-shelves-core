// The core's requests to the store, through the Network port: a JSON answer or why there is none.
// The details requests share one pause after the store refuses them or the network fails.
import { NETWORK_HOSTS, NetworkError, type NetworkPort, type NetworkResponse } from "../ports";

export const STORE = `https://${NETWORK_HOSTS[0]}`;

/** No network or no answer in time; anything else; a details request while paused; or any request
 *  while the online features are off. */
export type Failure = "offline" | "error" | "paused" | "off";

export type Fetched = { readonly json: unknown } | { readonly failure: Failure };

export interface StoreApi {
  /** A GET of `path` on the store; with `details`, under the shared pause. */
  get(path: string, timeoutMs: number, details?: boolean): Promise<Fetched>;
  paused(): boolean;
}

const HOUR = 3_600_000;
const REFUSED_PAUSE = HOUR;
const FAILURE_PAUSE = 15 * 60_000;

const isJson = (r: NetworkResponse) =>
  Object.entries(r.headers).some(
    ([name, value]) => name.toLowerCase() === "content-type" && value.includes("json"),
  );

function parsed(r: NetworkResponse): Fetched {
  if (r.status !== 200 || !isJson(r)) return { failure: "error" };
  try {
    return { json: JSON.parse(r.body) };
  } catch {
    return { failure: "error" };
  }
}

const networkFailure = (error: unknown) =>
  error instanceof NetworkError && (error.reason === "offline" || error.reason === "timed-out");
const timedOut = (error: unknown) => error instanceof NetworkError && error.reason === "timed-out";

// How long a details request's outcome pauses the next ones: a time-out not at all, a refusal an
// hour, any other failure to get an answer a while.
function pauseAfter(outcome: { status?: number; error?: unknown }): number {
  if ("error" in outcome) return timedOut(outcome.error) ? 0 : FAILURE_PAUSE;
  return outcome.status === 429 ? REFUSED_PAUSE : 0;
}

const failureOf = (error: unknown): Fetched => ({
  failure: networkFailure(error) ? "offline" : "error",
});

// Why a request is not sent: the feature off, no network, or a details request while paused.
function unsent(on: boolean, network: boolean, held: boolean): Failure | undefined {
  if (!on) return "off";
  if (!network) return "offline";
  return held ? "paused" : undefined;
}

export function storeApi(
  network: NetworkPort | undefined,
  now: () => number,
  on: () => boolean = () => true,
): StoreApi {
  let pausedUntil = 0;
  const paused = () => now() < pausedUntil;
  const pause = (details: boolean, outcome: { status?: number; error?: unknown }) => {
    const ms = details ? pauseAfter(outcome) : 0;
    if (ms) pausedUntil = now() + ms;
  };
  const send = (address: string, timeoutMs: number, details: boolean) =>
    (network as NetworkPort).request({ address, timeoutMs }).then(
      (r) => {
        pause(details, { status: r.status });
        return parsed(r);
      },
      (error: unknown) => {
        pause(details, { error });
        return failureOf(error);
      },
    );
  return {
    paused,
    async get(path, timeoutMs, details = false) {
      const failure = unsent(on(), network !== undefined, details && paused());
      if (failure) return { failure };
      return send(`${STORE}${path}`, timeoutMs, details);
    },
  };
}

/** The value at `path` in a parsed answer. */
/** The store country of the user's session in an address; without one, none, and the store answers
 *  for where the request comes from. */
export const countryParam = (country: string | undefined) => (country ? `&cc=${country}` : "");

export function at(json: unknown, ...path: (string | number)[]): unknown {
  let value = json;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const codeOf = (body: string) =>
  body[1] === "x" || body[1] === "X"
    ? Number.parseInt(body.slice(2), 16)
    : Number.parseInt(body.slice(1), 10);

function entity(whole: string, body: string): string {
  if (body[0] !== "#") return ENTITIES[body.toLowerCase()] ?? whole;
  const code = codeOf(body);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
}

/** A store text with its HTML entities decoded, in one pass. */
export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, entity);
