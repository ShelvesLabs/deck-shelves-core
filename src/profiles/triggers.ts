// Profile triggers: while a profile's rule tree holds, its settings are on; when none holds, the
// settings from before come back with the edits the user made meanwhile.
import type { EnvironmentPort, StoragePort } from "../ports";
import type { Profile, SettingsDocument } from "../settings/model";
import {
  appliedDocument,
  FACTORY_PROFILE_ID,
  FACTORY_PROFILE_NAME,
  factoryDocument,
  SYNC_BOOKKEEPING,
} from "./profiles";

export const BASELINE_KEY = "trigger-baseline-v1";
const NOT_EDITS = new Set(["preferencesUpdatedAt", "syncTombstones"]);
const SHORTEST_WAIT_MS = 1_000;

export interface TriggerRule {
  readonly kind?: unknown;
  readonly [key: string]: unknown;
}

export interface Trigger {
  readonly mode?: unknown;
  readonly rules?: readonly TriggerRule[];
}

/** The visibility rules the triggers judge with, and the readings they depend on. */
export interface TriggerRules {
  /** Whether the trigger holds now, only on evidence: a rule without its reading or of a kind
   *  nobody defines never matches. */
  matches(trigger: Trigger, now: number): boolean;
  /** The next time a trigger can change, in milliseconds since the epoch. */
  nextFlip(trigger: Trigger, now: number): number | undefined;
  /** Hears the device, session, performance and peripheral readings change. */
  subscribe(listener: () => void): () => void;
}

export type TriggerNotice =
  | { readonly kind: "switched"; readonly name: string }
  | { readonly kind: "deactivated"; readonly name: string };

export interface TriggersStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
  requestSnapshot(kind: string): void;
  subscribe(listener: (doc: SettingsDocument) => void): () => void;
}

export interface TriggersOptions {
  readonly store: TriggersStore;
  readonly rules: TriggerRules;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  readonly storage?: StoragePort;
  readonly notify?: (notice: TriggerNotice) => void;
  /** A development build on fixture data: the stored copy is left alone. */
  readonly fixtureBuild?: boolean;
  /** The tag a fixture build puts on what it stores. */
  readonly fixtureTag: string;
}

type Doc = Record<string, unknown>;
type Candidate = { readonly name: string; readonly trigger?: unknown; readonly id?: string };

function hasRules(trigger: unknown): trigger is Trigger & { rules: readonly TriggerRule[] } {
  const rules = (trigger as Trigger | undefined)?.rules;
  return Array.isArray(rules) && rules.length > 0;
}

/** Whether a trigger holds now; one without rules never does. */
export function triggerMatches(trigger: unknown, rules: TriggerRules, now: number): boolean {
  return hasRules(trigger) && rules.matches(trigger, now);
}

/** The first candidate whose trigger holds, in list order. */
export function resolveTriggered(
  candidates: readonly Candidate[],
  rules: TriggerRules,
  now: number,
): string | undefined {
  return candidates.find((c) => triggerMatches(c.trigger, rules, now))?.name;
}

// Key order aside, and the entity clocks too when asked.
function stable(value: unknown, skipClocks = false): string {
  return JSON.stringify(value, (key, v) => {
    if (skipClocks && key === "updatedAt") return undefined;
    if (v && typeof v === "object" && !Array.isArray(v))
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, (v as Doc)[k]]),
      );
    return v;
  });
}

const copy = <T>(value: T): T | undefined => {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return undefined;
  }
};

interface Stored {
  readonly name: string;
  readonly settings: Doc;
  readonly applied?: Doc | null;
  /** The fields whose changes the last start laid over the profile. */
  readonly edited?: readonly string[];
}

export function profileTriggers(options: TriggersOptions) {
  const { store, rules, environment, storage } = options;
  const fixture = options.fixtureBuild === true;
  let last: string | null | undefined;
  let baseline: Doc | undefined;
  let applied: Doc | undefined;
  let carried: Doc = {};
  let stored: Stored | undefined;
  let cancelFlip: (() => void) | undefined;
  let stops: (() => void)[] = [];
  let running = false;

  function keepState(name: string): void {
    if (fixture) return;
    if (!baseline) void storage?.remove(BASELINE_KEY).catch(() => {});
    else {
      stored = {
        name,
        settings: baseline,
        applied: applied ?? null,
        edited: Object.keys(carried),
      };
      void storage?.write(BASELINE_KEY, stored).catch(() => {});
    }
  }

  function clearState(): void {
    baseline = undefined;
    applied = undefined;
    stored = undefined;
    if (!fixture) void storage?.remove(BASELINE_KEY).catch(() => {});
  }

  function isFixtureLeftover(value: Stored | undefined): boolean {
    const tag = options.fixtureTag;
    return !fixture && (value?.settings?.[tag] === true || value?.applied?.[tag] === true);
  }

  function storedFor(name: string): Stored | undefined {
    if (isFixtureLeftover(stored)) return undefined;
    return stored?.name === name && stored.settings ? stored : undefined;
  }

  function candidates(): Candidate[] | undefined {
    const doc = store.current();
    if (doc?.profileTriggersEnabled !== true) return undefined;
    const list: Candidate[] = Array.isArray(doc.profiles) ? [...doc.profiles] : [];
    // The Default profile goes last, so a saved profile's trigger wins a tie.
    if (hasRules(doc.factoryProfileTrigger))
      list.push({
        id: FACTORY_PROFILE_ID,
        name: FACTORY_PROFILE_NAME,
        trigger: doc.factoryProfileTrigger,
      });
    return list.length > 0 ? list : undefined;
  }

  function saveIfChanged(next: Doc, onChanged: () => void, snapshot = false): void {
    if (stable(next) === stable(store.current())) return;
    if (snapshot) store.requestSnapshot("profile");
    void store.save(next);
    onChanged();
  }

  function keepTriggerFields(next: Doc, from: SettingsDocument): void {
    next.profileTriggersEnabled = from.profileTriggersEnabled;
    next.factoryProfileTrigger = from.factoryProfileTrigger;
  }

  function remember(name: string, next: Doc): void {
    applied = copy(next);
    keepState(name);
  }

  function editsSince(since: Doc | null | undefined): Doc {
    const live = store.current() as Doc | undefined;
    const edits: Doc = {};
    if (!since || !live) return edits;
    // A field the user cleared is gone from the document, and that is a change too.
    for (const key of Object.keys({ ...since, ...live })) {
      if (!NOT_EDITS.has(key) && stable(live[key], true) !== stable(since[key], true))
        edits[key] = live[key];
    }
    return edits;
  }

  // What the user changed since the profile took over. The edits an earlier start laid over it are
  // already in what it wrote, so they are known by name.
  function editsOver(kept: Stored): Doc {
    const live = store.current() as Doc;
    const earlier = Array.isArray(kept.edited) ? kept.edited : [];
    return {
      ...editsSince(kept.applied),
      ...Object.fromEntries(earlier.map((key: string) => [key, live[key]])),
    };
  }

  function applyFactory(): void {
    const live = store.current();
    if (!live) return;
    const next = factoryDocument(live, FACTORY_PROFILE_NAME, true, carried);
    keepTriggerFields(next, live);
    saveIfChanged(
      next,
      () => options.notify?.({ kind: "switched", name: FACTORY_PROFILE_NAME }),
      true,
    );
    remember(FACTORY_PROFILE_NAME, next);
  }

  function applyByName(name: string): void {
    if (name === FACTORY_PROFILE_NAME) {
      applyFactory();
      return;
    }
    const live = store.current();
    const list: readonly Profile[] = Array.isArray(live?.profiles) ? (live?.profiles ?? []) : [];
    const target = list.find((p) => p?.name === name);
    if (!live || !target?.id || !target.snapshot) return;
    const next = appliedDocument(live, target, carried);
    keepTriggerFields(next, live);
    // Applying the profile already active, as at every start, is no switch worth telling.
    const switched = live.activeProfileName !== target.name;
    saveIfChanged(
      next,
      () => {
        if (switched) options.notify?.({ kind: "switched", name });
      },
      true,
    );
    remember(name, next);
  }

  function foldEdits(): void {
    if (baseline) baseline = { ...baseline, ...editsSince(applied) };
  }

  function captureBaseline(name: string): void {
    const live = store.current();
    const kept = live?.activeProfileName === name ? storedFor(name) : undefined;
    carried = {};
    if (kept) {
      carried = editsOver(kept);
      baseline = { ...kept.settings, ...carried };
    } else baseline = copy(live as Doc);
    keepState(name);
  }

  function giveBack(deactivated: string): void {
    foldEdits();
    const before = baseline;
    clearState();
    if (!before) return;
    const live = store.current() as Doc | undefined;
    const keep: Doc = {
      profiles: live?.profiles ?? before.profiles,
      profileTriggersEnabled: live?.profileTriggersEnabled,
      factoryProfileTrigger: live?.factoryProfileTrigger,
    };
    for (const field of SYNC_BOOKKEEPING) keep[field] = live?.[field];
    saveIfChanged({ ...before, ...keep }, () =>
      options.notify?.({ kind: "deactivated", name: deactivated }),
    );
  }

  function transition(resolved: string | null, previous: string | null | undefined): void {
    if (resolved) {
      if (previous == null) captureBaseline(resolved);
      else {
        foldEdits();
        carried = {};
        keepState(resolved);
      }
      // Always applied: a name synced from another device can arrive without its values.
      applyByName(resolved);
    } else if (typeof previous === "string") giveBack(previous);
  }

  function end(): void {
    const was = last;
    last = undefined;
    if (typeof was === "string") {
      giveBack(was);
      return;
    }
    baseline = undefined;
    applied = undefined;
  }

  function scheduleFlip(list: readonly Candidate[]): void {
    cancelFlip?.();
    cancelFlip = undefined;
    const now = environment.clock.now();
    let next: number | undefined;
    try {
      for (const c of list) {
        if (!hasRules(c.trigger)) continue;
        const at = rules.nextFlip(c.trigger, now);
        if (at !== undefined && (next === undefined || at < next)) next = at;
      }
    } catch {
      next = undefined;
    }
    if (next === undefined) return;
    cancelFlip = environment.timers.set(Math.max(SHORTEST_WAIT_MS, next - now), () => {
      cancelFlip = undefined;
      evaluate();
    });
  }

  function evaluate(): void {
    if (!running) return;
    const list = candidates();
    if (!list) {
      end();
      return;
    }
    let resolved: string | null;
    try {
      resolved = resolveTriggered(list, rules, environment.clock.now()) ?? null;
    } catch {
      return;
    }
    scheduleFlip(list);
    if (resolved === last) return;
    const previous = last;
    last = resolved;
    transition(resolved, previous);
  }

  return {
    async start(): Promise<void> {
      if (running) return;
      running = true;
      try {
        stored = (await storage?.read(BASELINE_KEY)) as Stored | undefined;
      } catch {
        stored = undefined;
      }
      if (!running) return;
      stops = [store.subscribe(() => evaluate()), rules.subscribe(() => evaluate())];
      evaluate();
    },
    /** The name of the profile a trigger holds now. */
    held: (): string | undefined => (running && last ? last : undefined),
    /** Drops every subscription and the timer and forgets the last profile, giving nothing back. */
    stop(): void {
      running = false;
      last = undefined;
      baseline = undefined;
      for (const stop of stops) stop();
      stops = [];
      cancelFlip?.();
      cancelFlip = undefined;
    },
  };
}

export type ProfileTriggers = ReturnType<typeof profileTriggers>;
