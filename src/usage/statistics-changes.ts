// Hears every statistics provider that tells its entries changed, following the providers as they
// come and go.
import type { Descriptor, Registry } from "../registry/registry";

interface Subscribing extends Descriptor {
  subscribe?(onChange: () => void): unknown;
}

// A provider whose subscription throws or gives no cancel is only not heard.
function follow(d: Subscribing, heard: () => void): () => void {
  try {
    const stop = d.subscribe?.(heard);
    return typeof stop === "function" ? (stop as () => void) : () => {};
  } catch {
    return () => {};
  }
}

const quietly = (stop: () => void) => {
  try {
    stop();
  } catch {}
};

export function statisticsChanges(registry: Registry, heard: () => void): () => void {
  const followed = new Map<Subscribing, () => void>();
  const update = () => {
    const now = registry.list<Subscribing>("statisticsProvider");
    for (const [d, stop] of [...followed].filter(([d]) => !now.includes(d))) {
      quietly(stop);
      followed.delete(d);
    }
    for (const d of now.filter((p) => !followed.has(p))) followed.set(d, follow(d, heard));
  };
  update();
  const stopRegistry = registry.subscribe((entry) => {
    if (entry.kind === "statisticsProvider") update();
  });
  return () => {
    stopRegistry();
    for (const stop of followed.values()) quietly(stop);
    followed.clear();
  };
}
