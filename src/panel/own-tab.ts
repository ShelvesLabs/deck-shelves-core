// The panel in a tab of the edition's own: whether the user's option asks for that tab and this
// copy holds it among the copies, and whether the option is known yet. The option counts once the
// settings came from the backend; when they do not come, the local copy counts some time after
// the start.
import type { CopiesRead } from "../coexistence/copies";
import type { EnvironmentPort } from "../ports";
import type { SettingsStore } from "../settings/store";

/** How long after the start the local copy counts when the backend's settings have not come. */
export const OWN_TAB_LATE_MS = 10_000;

/** Whether an edition's own tab is asked for. */
export interface OwnTab {
  /** Whether the user's option is on and this copy holds the tab; never while it is not known. */
  asked(): boolean;
  /** Whether the option is known: read from the backend, or from the local copy by then. */
  known(): boolean;
  /** Hears each change of what the two answer. */
  subscribe(listener: () => void): () => void;
}

/** The answer of a start without the user's state: never known, never asked. */
export const NO_OWN_TAB: OwnTab = {
  asked: () => false,
  known: () => false,
  subscribe: () => () => {},
};

export interface OwnTabParts {
  readonly store: Pick<SettingsStore, "current" | "subscribe" | "fileRead" | "onFileRead">;
  readonly copies: Pick<CopiesRead, "holds" | "subscribe">;
  readonly timers: EnvironmentPort["timers"];
}

function tell(listeners: ReadonlySet<() => void>): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A listener that throws stops only itself.
    }
  }
}

/** The answer over the settings and the copies, and what stops it following them. */
export function ownTab({ store, copies, timers }: OwnTabParts): { tab: OwnTab; stop(): void } {
  const listeners = new Set<() => void>();
  let late = false;
  const known = () => late || store.fileRead();
  const wanted = () => store.current()?.ownQamTabEnabled === true && copies.holds("ownTab");
  const asked = () => known() && wanted();
  const answer = () => `${known()} ${asked()}`;
  let told = answer();
  const follow = () => {
    const now = answer();
    if (now === told) return;
    told = now;
    tell(listeners);
  };
  const stops = [
    store.subscribe(follow),
    store.onFileRead(follow),
    copies.subscribe(follow),
    timers.set(OWN_TAB_LATE_MS, () => {
      late = true;
      follow();
    }),
  ];
  return {
    tab: {
      asked,
      known,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
      listeners.clear();
    },
  };
}
