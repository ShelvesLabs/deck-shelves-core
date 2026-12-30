// The badges plugins put on game cards: asked for the cards on show, a few games at a time, kept
// until a provider says they changed, and read only from integrations the user left on.
import type { BadgeProviderDescriptor, GameBadge } from "@deck-shelves/api";
import type { EnvironmentPort } from "../ports";
import type { Entry, Registry } from "../registry/registry";

/** At most this many badges on one card, the first providers' first. */
export const BADGES_PER_CARD = 2;
// Cards drawn within this many milliseconds are asked for together.
const JOIN_MS = 40;

export interface CardBadges {
  /** The badges of a game, from the providers left on; none before they answer. */
  of(appId: number): readonly GameBadge[];
  /** Asks the providers for a card's game, once until they say it changed. */
  ask(appId: number): void;
  /** Hears new answers; returns its cancel. */
  subscribe(listener: () => void): () => void;
  end(): void;
}

export interface CardBadgesOptions {
  readonly registry: Registry;
  readonly timers: EnvironmentPort["timers"];
  /** Whether the user left on the integration behind an owner. */
  readonly on: (owner: string) => boolean;
}

interface Held {
  readonly entry: Entry<BadgeProviderDescriptor>;
  readonly answers: Map<number, GameBadge | null>;
  readonly stop?: () => void;
}

const fits = (b: GameBadge, appId: number): boolean =>
  !!b && b.appid === appId && typeof b.label === "string" && b.label !== "";

const pick = (found: readonly GameBadge[], appId: number) =>
  found.find((b) => fits(b, appId)) ?? null;

async function badgesOf(
  entry: Entry<BadgeProviderDescriptor>,
  ids: readonly number[],
  signal: AbortSignal,
): Promise<readonly GameBadge[]> {
  try {
    const found = await entry.descriptor.resolve(ids, signal);
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

export function cardBadges(o: CardBadgesOptions): CardBadges {
  const held = new Map<string, Held>();
  const asked = new Set<number>();
  const pending = new Set<number>();
  const listeners = new Set<() => void>();
  const control = new AbortController();
  let flush: (() => void) | undefined;
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };

  // A provider dropped or replaced while it answered.
  const gone = (h: Held) => control.signal.aborted || held.get(h.entry.descriptor.id) !== h;

  async function answer(h: Held, ids: readonly number[]) {
    const found = await badgesOf(h.entry, ids, control.signal);
    if (gone(h)) return;
    for (const id of ids) h.answers.set(id, pick(found, id));
    tell();
  }

  function askPending() {
    flush = undefined;
    const ids = [...pending];
    pending.clear();
    for (const h of held.values()) {
      const missing = ids.filter((id) => !h.answers.has(id));
      if (missing.length > 0) void answer(h, missing);
    }
  }

  function enqueue(ids: Iterable<number>) {
    for (const id of ids) pending.add(id);
    flush ??= o.timers.set(JOIN_MS, askPending);
  }

  function changed(h: Held, appIds?: readonly number[]) {
    for (const id of appIds ?? [...h.answers.keys()]) h.answers.delete(id);
    enqueue(appIds ?? asked);
  }

  function add(entry: Entry<BadgeProviderDescriptor>) {
    const answers = new Map<number, GameBadge | null>();
    const h: Held = { entry, answers };
    let stop: (() => void) | undefined;
    try {
      stop = entry.descriptor.subscribe?.((ids) => changed(h, ids));
    } catch {}
    held.set(entry.descriptor.id, { ...h, stop });
    enqueue(asked);
  }

  function drop(id: string) {
    held.get(id)?.stop?.();
    held.delete(id);
    tell();
  }

  for (const entry of o.registry.list<BadgeProviderDescriptor>("badgeProvider")) {
    const found = o.registry.find<BadgeProviderDescriptor>("badgeProvider", entry.id);
    if (found) add(found);
  }
  const stopRegistry = o.registry.subscribe((entry, present) => {
    if (entry.kind !== "badgeProvider") return;
    if (present) add(entry as Entry<BadgeProviderDescriptor>);
    else drop(entry.descriptor.id);
  });

  return {
    of(appId) {
      return [...held.values()]
        .filter((h) => o.on(h.entry.owner))
        .flatMap((h) => h.answers.get(appId) ?? [])
        .slice(0, BADGES_PER_CARD);
    },
    ask(appId) {
      if (asked.has(appId)) return;
      asked.add(appId);
      enqueue([appId]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    end() {
      control.abort();
      stopRegistry();
      flush?.();
      for (const id of [...held.keys()]) drop(id);
    },
  };
}
