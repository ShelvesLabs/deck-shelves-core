// The editor's controls by interface level: each draws from its own up, and below it a line tells it
// while the draft uses it.
import { type ReactNode, useState } from "react";
import { CONTROLS } from "../../settings/control-list";
import { levelDraws } from "../../settings/controls";
import { InUse, type InUseProps, LevelPlaceProvider } from "../in-use";
import { useReading, useScreen } from "../screen";
import { type Landing, type Seek, SeekContext, seekTo, Target, useSeekEnd } from "../search-field";

type Doc = Record<string, unknown>;

/** What a line says of a control the draft uses. */
export type Told = Omit<InUseProps, "id">;

export interface Levels {
  shows(id: string): boolean;
  /** The control's rows from its level up; below it its lines, one unless several; null without
   *  any. */
  row(id: string, rows: () => ReactNode, told?: Told | false | readonly Told[]): ReactNode;
  /** Whether a condition type is on offer. */
  offersFilter(type: string): boolean;
}

const landingOf = (id: string): Landing => ({ path: [], target: `edit:${id}` });

const linesOf = (id: string, told: readonly Told[]) =>
  told.map((line, i) => <InUse key={`${id} ${i}`} id={id} {...line} />);

export function levelsOf(doc: Doc): Levels {
  const shows = (id: string) => levelDraws(doc, "editor", id);
  return {
    shows,
    row(id, rows, told = []) {
      if (shows(id))
        return (
          <Target key={id} id={landingOf(id).target}>
            {rows()}
          </Target>
        );
      const lines = [told || []].flat();
      return lines.length > 0 ? linesOf(id, lines) : null;
    },
    offersFilter(type) {
      const id = `filter:${type}`;
      return shows(id in CONTROLS ? id : "filter:other");
    },
  };
}

/** The levels of the shown document. */
export function useLevels(): Levels {
  const { facade } = useScreen();
  return levelsOf((useReading(facade.document) ?? {}) as Doc);
}

/** Where the lines of an editor are drawn: a press on one goes to its control's level and leaves
 *  the draft as it is. */
export function EditorPlace({ children }: { children: ReactNode }) {
  const { facade } = useScreen();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const [seek, setSeek] = useState<Seek>();
  useSeekEnd(seek);
  const land = (landing: Landing) => setSeek(seekTo(landing, () => setSeek(undefined)));
  return (
    <LevelPlaceProvider value={{ surface: "editor", doc, landing: landingOf, land }}>
      <SeekContext.Provider value={seek}>{children}</SeekContext.Provider>
    </LevelPlaceProvider>
  );
}
