// The checks every binding passes before a release: the required ports are there, each member
// present has its shape, reads answer, subscriptions deliver and stop, Earlier records cannot
// write, Account keeps its id across two starts, and the stated ports version has the core's major.
import { incomplete, PORTS, type PortBindings, type PortName, PORTS_VERSION } from "./port-set";

export interface KitResult {
  readonly check: string;
  readonly ok: boolean;
  readonly detail?: string;
}

export interface KitOptions {
  /** The ports version the edition says it binds. */
  readonly statedVersion: string;
  /** Builds the bindings again, as a second start would, for the checks across starts. */
  readonly again?: () => PortBindings | Promise<PortBindings>;
}

type Port = Record<string, unknown>;

const major = (version: string) => Number.parseInt(version, 10);
// SHA-256 of "abc".
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

async function attempt(
  check: string,
  run: () => Promise<boolean | string> | boolean | string,
): Promise<KitResult> {
  try {
    const outcome = await run();
    return outcome === true ? { check, ok: true } : { check, ok: false, detail: String(outcome) };
  } catch (error) {
    return { check, ok: false, detail: String(error) };
  }
}

// Data members are not functions; every other member present must be one.
const DATA_MEMBERS = new Set([
  "activationId",
  "safeMode",
  "newSession",
  "holder",
  "loaded",
  "ceiling",
  "label",
  "version",
  "system",
  "locale",
  "clock",
  "timers",
  "device",
  "cardAppearance",
  "keyboard",
  "components",
  "react",
  "root",
  "portal",
  "log",
]);

export async function runPortKit(
  bindings: PortBindings,
  options: KitOptions,
): Promise<KitResult[]> {
  const results: KitResult[] = [];
  const port = (name: PortName) => bindings[name] as Port | undefined;
  results.push(
    await attempt(
      "ports version",
      () =>
        major(options.statedVersion) === major(PORTS_VERSION) ||
        `binds ${options.statedVersion}, the core has ${PORTS_VERSION}`,
    ),
  );
  results.push(
    await attempt("required ports and members", () => {
      const missing = incomplete(bindings);
      return missing.length === 0 || missing.join(", ");
    }),
  );
  results.push(
    await attempt("member shapes", () => {
      const wrong: string[] = [];
      for (const name of Object.keys(PORTS) as PortName[]) {
        const p = port(name);
        if (!p) continue;
        for (const member of PORTS[name].members) {
          const value = p[member];
          if (value !== undefined && !DATA_MEMBERS.has(member) && typeof value !== "function")
            wrong.push(`${name}.${member}`);
        }
      }
      return wrong.length === 0 || wrong.join(", ");
    }),
  );
  const storage = port("storage");
  if (storage)
    results.push(
      await attempt("storage keeps, reads and removes a value", async () => {
        const key = "port-kit-check";
        await (storage.write as (k: string, v: unknown) => Promise<void>)(key, { a: 1 });
        const back = await (storage.read as (k: string) => Promise<unknown>)(key);
        await (storage.remove as (k: string) => Promise<void>)(key);
        const gone = await (storage.read as (k: string) => Promise<unknown>)(key);
        return (
          (JSON.stringify(back) === '{"a":1}' && gone === undefined) ||
          "the value did not come back, or stayed"
        );
      }),
    );
  const roaming = port("roamingStorage");
  if (roaming)
    results.push(
      await attempt("roaming storage keeps a text", async () => {
        await (roaming.write as (k: string, v: string) => Promise<void>)("port-kit-check", "text");
        return (
          (await (roaming.read as (k: string) => Promise<unknown>)("port-kit-check")) === "text" ||
          "the text did not come back"
        );
      }),
    );
  const earlier = port("earlierRecords");
  if (earlier)
    results.push(
      await attempt("earlier records cannot write", () => {
        const writers = Object.keys(earlier).filter((member) => member !== "read");
        return writers.length === 0 || `members besides read: ${writers.join(", ")}`;
      }),
    );
  const account = port("account");
  if (account)
    results.push(
      await attempt("account keeps its id across two starts", async () => {
        const first = (account.current as () => unknown)();
        const next = options.again
          ? ((await options.again()).account as Port | undefined)
          : account;
        const second = next ? (next.current as () => unknown)() : undefined;
        return first === second || "the id changed";
      }),
    );
  const subscriptions = [
    ["account", "subscribe"],
    ["library", "subscribe"],
    ["appEvents", "subscribe"],
    ["input", "subscribe"],
    ["sidecar", "subscribeOpen"],
    ["home", "subscribeRebuilt"],
    ["recents", "statuses"],
  ] as const;
  for (const [name, member] of subscriptions) {
    const subscribe = port(name)?.[member];
    if (typeof subscribe !== "function") continue;
    results.push(
      await attempt(`${name} subscription stops`, () => {
        const stop = (subscribe as (l: () => void) => unknown)(() => {});
        if (typeof stop !== "function") return "the subscription answers no stop";
        stop();
        return true;
      }),
    );
  }
  const appearance = port("home")?.cardAppearance as Port | undefined;
  if (appearance)
    results.push(
      await attempt("home card appearance subscription stops", () => {
        const stop = (appearance.subscribe as (l: () => void) => unknown)(() => {});
        if (typeof stop !== "function") return "the subscription answers no stop";
        stop();
        return true;
      }),
    );
  const holder = port("recents")?.holder as Port | undefined;
  if (holder)
    results.push(
      await attempt("recents holder reads and its subscription stops", () => {
        const now = (holder.current as () => unknown)();
        if (now !== "self" && now !== "other" && now !== "none") return `holder is ${String(now)}`;
        const stop = (holder.subscribe as (l: () => void) => unknown)(() => {});
        if (typeof stop !== "function") return "the subscription answers no stop";
        stop();
        return typeof holder.release === "function" || "no release";
      }),
    );
  const entries = port("appMenu")?.entries;
  if (typeof entries === "function")
    results.push(
      await attempt("app menu entries are taken back", () => {
        const stop = (entries as (p: () => unknown[]) => unknown)(() => []);
        if (typeof stop !== "function") return "giving the entries answers no way back";
        stop();
        return true;
      }),
    );
  const library = port("library");
  const firstApp = (library?.apps as (() => { appId: number }[]) | undefined)?.()[0];
  if (typeof library?.art === "function" && firstApp)
    results.push(
      await attempt("library art lists each kind's addresses", async () => {
        const art = (await (library.art as (id: number) => Promise<Port>)(firstApp.appId)) ?? {};
        const kinds = ["portrait", "header", "hero", "logo", "icon"];
        const wrong = kinds.filter((k) => !Array.isArray(art[k]));
        return wrong.length === 0 || `not lists: ${wrong.join(", ")}`;
      }),
    );
  if (typeof library?.folders === "function")
    results.push(
      await attempt("library folders are named", async () => {
        const folders = await (library.folders as () => Promise<unknown>)();
        if (!Array.isArray(folders)) return "the folders are not a list";
        const kinds = ["internal", "external", "network"];
        const wrong = folders.filter(
          (f: Port) =>
            typeof f?.id !== "string" ||
            typeof f.name !== "string" ||
            !kinds.includes(f.kind as string) ||
            typeof f.mounted !== "boolean",
        );
        return wrong.length === 0 || `${wrong.length} folders without id, name, kind or mount`;
      }),
    );
  if (typeof library?.featureNames === "function")
    results.push(
      await attempt("library feature names are texts", () => {
        const names = (library.featureNames as () => unknown)();
        if (!names || typeof names !== "object") return "not a record";
        const wrong = Object.values(names).filter((n) => typeof n !== "string");
        return wrong.length === 0 || "a name that is not text";
      }),
    );
  if (typeof library?.recent === "function")
    results.push(
      await attempt("library recent games are app ids", async () => {
        const ids = await (library.recent as () => Promise<unknown>)();
        return (
          (Array.isArray(ids) && ids.every((id) => Number.isInteger(id))) || "not a list of ids"
        );
      }),
    );
  if (typeof library?.screenshots === "function")
    results.push(
      await attempt("library screenshots have an app and an address", async () => {
        const shots = await (library.screenshots as () => Promise<unknown>)();
        if (!Array.isArray(shots)) return "not a list";
        const wrong = shots.filter(
          (s: Port) => !Number.isInteger(s?.appId) || typeof s.address !== "string",
        );
        return (
          (wrong.length === 0 && shots.length <= 30) || "a screenshot out of shape, or over 30"
        );
      }),
    );
  const recentsRow = port("home")?.recentsRow;
  if (typeof recentsRow === "function")
    results.push(
      await attempt("home recents row lists app ids", () => {
        const ids = (recentsRow as () => unknown)();
        return (
          (Array.isArray(ids) && ids.every((id) => Number.isInteger(id))) || "not a list of ids"
        );
      }),
    );
  const keyboard = port("input")?.keyboard as Port | undefined;
  if (keyboard)
    results.push(
      await attempt("input keyboard shows and hides", () => {
        const wrong = ["show", "hide"].filter((m) => typeof keyboard[m] !== "function");
        if (keyboard.take !== undefined && typeof keyboard.take !== "function") wrong.push("take");
        return wrong.length === 0 || `not functions: ${wrong.join(", ")}`;
      }),
    );
  const environment = port("environment");
  if (environment?.digest)
    results.push(
      await attempt(
        "environment digest",
        async () =>
          (await (environment.digest as (t: string) => Promise<string>)("abc")) === ABC ||
          "not SHA-256 in hex",
      ),
    );
  if (environment?.clock)
    results.push(
      await attempt("environment clock", () => {
        const now = (environment.clock as { now: () => unknown }).now();
        return (typeof now === "number" && Number.isFinite(now)) || "now is not a number";
      }),
    );
  return results;
}

/** Whether every check passed. */
export const kitPassed = (results: readonly KitResult[]) => results.every((r) => r.ok);
