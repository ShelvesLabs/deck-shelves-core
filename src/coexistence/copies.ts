// Which effects this copy holds while other copies of the plugin run in the renderer. The copy that
// acts first keeps acting, one that arrives stands by and only reads, and the switch waits for the
// acting copy's teardown. A copy of the earlier line keeps the client effects: it cannot stand by.
import type { CoexistencePort, CopyState, EnvironmentPort, Logger, StandByReason } from "../ports";

export const EFFECTS = [
  "home",
  "recents",
  "ownTab",
  "appMenu",
  "publicApi",
  "nativeSections",
  "settings",
  "sync",
  "alerts",
  "history",
] as const;

export type Effect = (typeof EFFECTS)[number];

/** The effects on the client, which a copy of the earlier line keeps while it runs. */
export const CLIENT_EFFECTS: ReadonlySet<Effect> = new Set([
  "home",
  "recents",
  "ownTab",
  "appMenu",
  "publicApi",
  "nativeSections",
]);

/** How long a copy waits on a releasing one before it says the teardown went unconfirmed. */
export const TEARDOWN_WAIT_MS = 10_000;

export interface CopiesRead {
  /** Whether this copy holds the effect now. */
  holds(effect: Effect): boolean;
  /** This copy's state as the others read it. */
  self(): CopyState;
  others(): readonly CopyState[];
  /** Hears this copy's state and the others' change. */
  subscribe(listener: () => void): () => void;
}

export interface Copies extends CopiesRead {
  /** Publishes this copy under the version the edition refined. */
  refined(version: string): void;
  /** Says this copy is releasing, before its teardown stops any effect. */
  release(): void;
  /** Withdraws this copy's state once every effect has stopped. */
  withdraw(): void;
}

export interface CopiesOptions {
  readonly port?: CoexistencePort;
  /** The edition's name, empty when the edition gives none. */
  readonly edition?: string;
  readonly version: string;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  readonly log?: Logger;
}

const isCore = (s: CopyState) => (s.line ?? "core") === "core";
const blocking = (s: CopyState) => isCore(s) && (s.acts || s.state === "releasing");
const keyOf = (s: CopyState) => `${s.edition} ${s.version}`;

// Whether `other`, acting too, began first; on equal times the edition and version decide.
function before(other: CopyState, me: CopyState): boolean {
  const a = other.since ?? 0;
  const b = me.since ?? 0;
  return a < b || (a === b && keyOf(other) < keyOf(me));
}

function readOthers(port: CoexistencePort | undefined): readonly CopyState[] {
  try {
    return port?.others() ?? [];
  } catch {
    return [];
  }
}

export function copiesOf(o: CopiesOptions): Copies {
  const { port, environment } = o;
  const listeners = new Set<() => void>();
  let own = { edition: o.edition ?? "", version: o.version, line: "core" } as const;
  let me: CopyState = { ...own, acts: true, state: "active", since: environment.clock.now() };
  // What this copy holds; a releasing copy keeps it until its teardown has stopped each effect.
  let acting = true;
  let withdrawOwn: (() => void) | undefined;
  let stopHearing: (() => void) | undefined;
  let cancelWait: (() => void) | undefined;
  let done = false;

  const others = () => readOthers(port);
  const earlierRuns = () => others().some((s) => s.line === "earlier");
  const tell = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A listener that throws stops only itself.
      }
    }
  };
  const stopWaiting = () => {
    cancelWait?.();
    cancelWait = undefined;
  };

  function publish(next: CopyState) {
    me = next;
    acting = next.acts;
    if (port) withdrawOwn = port.publish(next);
  }

  function act() {
    stopWaiting();
    if (!acting) o.log?.info("copies: this copy acts");
    publish({ ...own, acts: true, state: "active", since: environment.clock.now() });
  }

  function standBy(reason: StandByReason) {
    if (reason !== "teardown-pending") stopWaiting();
    if (me.state === "standing-by" && me.reason === reason) return;
    o.log?.info("copies: this copy stands by", { reason });
    publish({ ...own, acts: false, state: "standing-by", reason });
  }

  function unconfirmed() {
    cancelWait = undefined;
    if (done || me.reason !== "teardown-pending") return;
    o.log?.warn("another copy did not confirm its teardown", { waitedMs: TEARDOWN_WAIT_MS });
    standBy("teardown-unconfirmed");
    tell();
  }

  function awaitTeardown() {
    if (me.reason === "teardown-unconfirmed") return;
    standBy("teardown-pending");
    cancelWait ??= environment.timers.set(TEARDOWN_WAIT_MS, unconfirmed);
  }

  function lookForTurn(all: readonly CopyState[]) {
    const blockers = all.filter(blocking);
    if (blockers.length === 0) act();
    else if (blockers.some((s) => s.acts)) standBy("another-acts");
    else awaitTeardown();
  }

  function keepActing(all: readonly CopyState[]) {
    if (all.some((s) => isCore(s) && s.acts && before(s, me))) standBy("another-acts");
  }

  function decide() {
    if (done) return;
    if (me.acts) keepActing(others());
    else lookForTurn(others());
    tell();
  }

  if (port) {
    lookForTurn(others());
    stopHearing = port.subscribe(decide);
  }

  return {
    holds: (effect) => acting && !(CLIENT_EFFECTS.has(effect) && earlierRuns()),
    self: () => me,
    others,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refined(version) {
      if (done || version === own.version) return;
      own = { ...own, version };
      publish({ ...me, version });
      tell();
    },
    release() {
      if (done) return;
      done = true;
      stopWaiting();
      if (!me.acts || !port) return;
      // Only the state others read: the effects stop as the teardown reaches them.
      me = { ...me, acts: false, state: "releasing" };
      withdrawOwn = port.publish(me);
    },
    withdraw() {
      done = true;
      acting = false;
      stopWaiting();
      stopHearing?.();
      stopHearing = undefined;
      withdrawOwn?.();
      withdrawOwn = undefined;
    },
  };
}

/** Runs `start` while this copy holds the effect; what it answers stops it when the copy no
 *  longer does, and at the end. */
export function whileHeld(copies: CopiesRead, effect: Effect, start: () => () => void): () => void {
  let stop: (() => void) | undefined;
  const follow = () => {
    const held = copies.holds(effect);
    if (held === (stop !== undefined)) return;
    if (held) stop = start();
    else {
      const end = stop;
      stop = undefined;
      end?.();
    }
  };
  follow();
  const unsubscribe = copies.subscribe(follow);
  return () => {
    unsubscribe();
    const end = stop;
    stop = undefined;
    end?.();
  };
}

/** Calls `run` each time this copy comes to hold the effect. */
export function onGain(copies: CopiesRead, effect: Effect, run: () => void): () => void {
  let held = copies.holds(effect);
  return copies.subscribe(() => {
    const now = copies.holds(effect);
    if (now && !held) run();
    held = now;
  });
}
