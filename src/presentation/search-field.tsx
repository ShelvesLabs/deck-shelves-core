// The search field the panel and the pages draw, and the marks that let a pick open the way to its
// target and focus it once the target is drawn.
import { focusElement, ShFocusable, ShNavRow, ShSearchField, useSh } from "@shelveslabs/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ENGLISH } from "../languages";
import { type Hit, type SearchIndex, typedSearch } from "../search/search";
import { useScreen } from "./screen";
import { translator } from "./texts";

/** The English texts every index matches beside the user's. */
export const englishTexts = translator(ENGLISH);

/** Where a pick lands: what to open on the way, then the target. */
export interface Landing {
  readonly path: readonly string[];
  readonly target: string;
}

/** A pick on its way to its target: the parts of its path still opening and those drawn. */
export interface Seek extends Landing {
  readonly opening: Set<string>;
  readonly drawn: Map<string, HTMLElement>;
  over: boolean;
  /** The pick ended, on its target or short of it. */
  done(): void;
}

export function seekTo(landing: Landing, clear: () => void): Seek {
  const seek: Seek = {
    ...landing,
    opening: new Set(),
    drawn: new Map(),
    over: false,
    done: () => {
      seek.over = true;
      clear();
    },
  };
  return seek;
}

export const SeekContext = createContext<Seek | undefined>(undefined);

export const STOP = ".sh-focusable, [tabindex]";

// A row's own stop is inside its mark; a list entry's label sits inside its stop. When that stop
// opens a choice of a few options, the chosen one takes the focus.
type Ui = ReturnType<typeof useSh>["ui"];

function chosenIn(stop: HTMLElement | null | undefined): HTMLElement | null | undefined {
  if (stop?.getAttribute("role") !== "radio") return stop;
  const group = stop.closest('[role="radiogroup"]');
  return group?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? stop;
}

function focusStop(ui: Ui, mark: HTMLElement | null | undefined) {
  const stop = chosenIn(mark?.querySelector<HTMLElement>(STOP) ?? mark?.closest<HTMLElement>(STOP));
  stop?.scrollIntoView?.({ block: "nearest" });
  focusElement(ui, stop);
}

// A part of a pick's path is kept for where the pick may end; the target takes the focus.
function reached(seek: Seek, id: string, mark: HTMLElement, ui: Ui) {
  if (seek.path.includes(id)) seek.drawn.set(id, mark);
  if (seek.target !== id) return;
  focusStop(ui, mark);
  seek.done();
}

/** Marks a drawn target with its search id, and takes the focus once a pick lands on it. */
export function Target({ id, children }: { id: string; children: ReactNode }) {
  const seek = useContext(SeekContext);
  const { ui } = useSh();
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seek && !seek.over && mark.current) reached(seek, id, mark.current, ui);
  }, [seek, id, ui]);
  return (
    <div ref={mark} className="ds-target" data-ds-target={id}>
      {children}
    </div>
  );
}

/** Opens what holds a target when a pick's path goes through it. */
export function useOpenedBySeek(id: string, open: boolean, show: () => void) {
  const seek = useContext(SeekContext);
  const wanted = seek?.path.includes(id) === true && !seek.over;
  useEffect(() => {
    if (!wanted) return;
    if (open) seek?.opening.delete(id);
    else {
      seek?.opening.add(id);
      show();
    }
  }, [wanted, open]);
}

/** Ends a pick the committed render did not take to its target, with the focus on the nearest
 *  drawn part of its path. The screen that holds the pick calls it, so it runs after the marks. */
export function useSeekEnd(seek: Seek | undefined) {
  const { ui } = useSh();
  useEffect(() => {
    if (!seek || seek.over || seek.opening.size > 0) return;
    const nearest = [...seek.path].reverse().find((id) => seek.drawn.has(id));
    if (nearest) focusStop(ui, seek.drawn.get(nearest));
    seek.done();
  });
}

/** A hit as a screen shows it: a mark that says why a pick goes elsewhere or nowhere, and where
 *  it lands. */
export interface Found {
  readonly hit: Hit;
  readonly mark?: string;
  /** Where a pick lands; none when it lands nowhere. */
  readonly seek?: Landing;
  /** Picked even without a landing, for what the screen does on its own. */
  readonly reachable?: boolean;
  /** What a pick changes before it lands, as the level that draws the target, and its name for
   *  the press. */
  readonly before?: () => Promise<unknown>;
  readonly action?: string;
}

function Result(p: { found: Found; onPick: (found: Found) => void; onCancel: () => void }) {
  const { hit, mark, seek, reachable } = p.found;
  return (
    <ShNavRow
      label={hit.label}
      description={hit.path.join(" › ") || undefined}
      meta={mark}
      okLabel={p.found.action}
      disabled={!(reachable ?? seek !== undefined)}
      onActivate={() => p.onPick(p.found)}
      onCancel={p.onCancel}
    />
  );
}

function useTypedHits(index: SearchIndex) {
  const { facade } = useScreen();
  // Undefined until the query's first results; older ones stay shown until newer ones come.
  const [hits, setHits] = useState<readonly Hit[]>();
  const timers = facade.ports.environment?.timers;
  const typed = useMemo(
    () => timers && typedSearch(timers, index.search, (found) => setHits(found)),
    [timers, index],
  );
  useEffect(() => () => typed?.stop(), [typed]);
  const ask = (query: string) => {
    if (!query) setHits(undefined);
    if (typed) typed.ask(query);
    else setHits(index.search(query));
  };
  return [hits, ask] as const;
}

export function SearchField(p: {
  index: SearchIndex;
  placeholder: string;
  t: (key: string) => string;
  found: (hit: Hit) => Found;
  onPick: (found: Found) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, ask] = useTypedHits(p.index);
  const change = (next: string) => {
    setQuery(next);
    ask(next);
  };
  const pick = (found: Found) => {
    change("");
    if (found.before) void found.before().then(() => p.onPick(found));
    else p.onPick(found);
  };
  // B with text in the field clears it; the place's B (back, close) waits for an empty field.
  return (
    <ShFocusable className="ds-search" onCancel={query ? () => change("") : undefined}>
      <ShSearchField
        value={query}
        onChange={change}
        label={p.placeholder}
        placeholder={p.placeholder}
        clearLabel={p.t("search_clear")}
      />
      {query ? (
        <div className="ds-search-results">
          {hits?.length === 0 ? <div className="ds-note">{p.t("search_no_results")}</div> : null}
          {hits?.map((hit) => (
            <Result
              key={hit.target.id}
              found={p.found(hit)}
              onPick={pick}
              onCancel={() => change("")}
            />
          ))}
        </div>
      ) : null}
    </ShFocusable>
  );
}
