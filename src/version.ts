// The version the plugin shows. It starts as the bundle's and the edition may refine it once its
// package says another: a test build is stamped in the package, not in the bundle.

export interface Version {
  current(): string;
  subscribe(listener: () => void): () => void;
  /** Shows `next` from now on; an empty one changes nothing. */
  refine(next: string): void;
}

export function versionOf(first: string): Version {
  let current = first;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A listener that throws stops only itself.
      }
    }
  };
  return {
    current: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refine(next) {
      if (!next || next === current) return;
      current = next;
      tell();
    },
  };
}
