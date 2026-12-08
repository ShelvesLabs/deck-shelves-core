// The registry every copy of the plugin in one renderer shares: one entry per binding, in an array
// under a registered symbol on the global object, so copies of two editions and of two core
// versions see each other. The array's shape stays the same across versions.
import type { CoexistencePort, CopyState } from "../ports";

const REGISTRY = Symbol.for("deck-shelves/copies");

interface Entry {
  state: CopyState;
  /** Called by another binding after it changed the array. */
  tell(): void;
}

type Holder = { [REGISTRY]?: unknown };

function entries(host: Holder): Entry[] {
  const found = host[REGISTRY];
  if (Array.isArray(found)) return found as Entry[];
  const made: Entry[] = [];
  host[REGISTRY] = made;
  return made;
}

// An entry another version left in a shape this one cannot read is skipped.
function readable(entry: unknown): entry is Entry {
  const state = (entry as Partial<Entry> | undefined)?.state as Partial<CopyState> | undefined;
  return (
    typeof state?.edition === "string" &&
    typeof state.version === "string" &&
    typeof state.acts === "boolean"
  );
}

function told(entry: unknown): void {
  try {
    (entry as Partial<Entry>).tell?.();
  } catch {
    // A copy whose listener throws stops only its own hearing.
  }
}

/** The Coexistence port over the renderer's global object; each call makes one copy's binding. */
export function sharedCoexistence(host: object): CoexistencePort {
  const listeners = new Set<() => void>();
  const own: Entry = {
    state: { edition: "", version: "", acts: false },
    tell() {
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
          // A listener that throws stops only itself.
        }
      }
    },
  };
  const list = () => entries(host as Holder);
  const tellOthers = () => {
    for (const entry of [...list()]) if (entry !== own) told(entry);
  };
  return {
    publish(state) {
      own.state = state;
      if (!list().includes(own)) list().push(own);
      tellOthers();
      return () => {
        const at = list().indexOf(own);
        if (own.state !== state || at < 0) return;
        list().splice(at, 1);
        tellOthers();
      };
    },
    others: () =>
      list()
        .filter((entry) => entry !== own && readable(entry))
        .map((entry) => entry.state),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
