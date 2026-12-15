// The card of the shelf the recap made for a year, right after its games: it plays that year's
// recap while the archive holds the edition. It is drawn like the refresh card, which that shelf
// never has.
import { createContext, useContext, useEffect, useState } from "react";
import { shelfYear } from "../../rewind/shelf";
import { RewindIcon } from "../icons";
import { useScreen } from "../screen";
import { type CardRow, EndCard } from "./cards";

/** Plays a year's recap, where the recap can be opened from a row. */
export const RewindPlayer = createContext<((year: number) => void) | undefined>(undefined);

/** The year the recap's card of a shelf plays: the year of a recap's shelf, while its edition is
 *  held and something plays it; none for any other shelf. */
export function useRewindYear(shelf: unknown): number | undefined {
  const { facade } = useScreen();
  const year = useContext(RewindPlayer) ? shelfYear(shelf) : undefined;
  const [held, setHeld] = useState<number>();
  useEffect(() => {
    if (year === undefined) return;
    let live = true;
    const has = (years: readonly { year: number }[]) => years.some((e) => e.year === year);
    const read = () =>
      void facade.rewind.editions().then((found) => live && setHeld(has(found) ? year : undefined));
    read();
    const stop = facade.rewind.subscribe(read);
    return () => {
      live = false;
      stop();
    };
  }, [facade, year]);
  return held === year ? held : undefined;
}

export function RewindShelfCard({ row, year }: { row: CardRow; year: number }) {
  const play = useContext(RewindPlayer);
  const label = row.t("rewind_shelf_card");
  return (
    <EndCard
      kind="rewind"
      label={row.t("rewind_title", { year })}
      onActivate={() => play?.(year)}
      row={row}
    >
      <span className="ds-end-card-icon">
        <RewindIcon size={44} />
      </span>
      <span className="ds-more-card-text">{label}</span>
    </EndCard>
  );
}
