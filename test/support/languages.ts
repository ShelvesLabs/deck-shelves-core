// The Library port's languages over plain records: each app's summary, and a store that gives its
// lists in groups a while apart, ending a call at a group that fails.
import type { AppLanguages, LanguageLists } from "../../src/ports";
import type { ManualEnvironment } from "./fakes";

export type Lists = Omit<LanguageLists, "at">;

/** Complete lists: the interface's, the audio's and the subtitles'. */
export const listed = (inInterface: string[], audio: string[] = [], subtitles: string[] = []) => ({
  complete: true,
  interface: inInterface,
  audio,
  subtitles,
});

// What the store gives of an app it lists nothing of.
const NOTHING: Lists = { complete: false, interface: [], audio: [], subtitles: [] };

export interface LanguageWorld {
  readonly summaries?: Readonly<Record<number, readonly string[]>>;
  readonly store?: Readonly<Record<number, Lists & { readonly at?: number }>>;
  /** How many apps a group holds; 30 without it. */
  readonly groupSize?: number;
  /** The time between two groups, in milliseconds; a second without it. */
  readonly every?: number;
}

export interface FakeLanguages {
  readonly port: AppLanguages;
  /** The apps of each call to the store. */
  readonly asked: number[][];
  /** The apps whose group fails. */
  readonly failing: Set<number>;
  /** Whether each call was ended. */
  ended(): boolean[];
}

export function fakeLanguages(env: ManualEnvironment, world: LanguageWorld = {}): FakeLanguages {
  const { summaries = {}, store = {}, groupSize = 30, every = 1_000 } = world;
  const asked: number[][] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const failing = new Set<number>();
  const later = () => new Promise<void>((done) => env.timers.set(every, done));
  const given = (group: readonly number[]) =>
    new Map(group.map((id) => [id, { at: env.clock.now(), ...(store[id] ?? NOTHING) }] as const));
  const ended = (group: readonly number[], signal?: AbortSignal) =>
    signal?.aborted === true || group.some((id) => failing.has(id));
  return {
    asked,
    failing,
    ended: () => signals.map((signal) => signal?.aborted === true),
    port: {
      of: (appId) => summaries[appId],
      async lists(appIds, { arrived, signal }) {
        asked.push([...appIds]);
        signals.push(signal);
        for (let at = 0; at < appIds.length; at += groupSize) {
          await later();
          const group = appIds.slice(at, at + groupSize);
          if (ended(group, signal)) return;
          arrived(given(group));
        }
      },
    },
  };
}
