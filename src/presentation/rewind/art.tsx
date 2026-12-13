// The pictures on the recap's cards, all from the Library port: a game's capsule or header with its
// initials on a plain tile until one of its addresses loads, its hero across a card, its games on
// drawn shelves, the tone a card takes from its game, and the drawn emblems.
import { ShArtBox } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { AppArt } from "../../ports";
import { useScreen } from "../screen";
import type { FigureEntry } from "./figures";
import type { Mark } from "./palette";
import { artTone, firstLoaded } from "./tone";

/** The first letters of a name's first two words. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? "")
    .join("");

/** The app's art, asked once and again after each change the Library tells; none for no app. */
export function useAppArt(appId: number | undefined): AppArt | undefined {
  const { facade } = useScreen();
  const [art, setArt] = useState(() => (appId === undefined ? undefined : facade.art.known(appId)));
  useEffect(() => {
    if (appId === undefined) return;
    let live = true;
    const read = () => void facade.art.ask(appId)?.then((found) => live && setArt(found));
    read();
    const stop = facade.art.subscribe(read);
    return () => {
      live = false;
      stop();
    };
  }, [facade, appId]);
  return art;
}

/** Which art each place takes, in the order its addresses are tried. */
export const ART_KINDS = {
  wide: ["header", "hero"],
  tall: ["portrait", "header"],
  hero: ["hero", "header"],
} as const satisfies Readonly<Record<string, readonly (keyof AppArt)[]>>;

export type Look = keyof typeof ART_KINDS;

export const addressesOf = (art: AppArt | undefined, look: Look) =>
  ART_KINDS[look].flatMap((kind) => art?.[kind] ?? []);

// Something that follows one address and is worked out from it, kept for the address it came from.
function useFrom<T>(key: string, work: (key: string) => Promise<T | undefined>): T | undefined {
  const [found, setFound] = useState<{ key: string; value?: T }>();
  useEffect(() => {
    if (!key) return;
    let live = true;
    void work(key).then((value) => live && setFound({ key, value }));
    return () => {
      live = false;
    };
  }, [key, work]);
  return found?.key === key ? found.value : undefined;
}

const firstOfKey = (key: string) => firstLoaded(key.split("\n"));

/** The address of the app's art for a place that loads; none until then or without one. */
export function useArtSource(appId: number | undefined, look: Look): string | undefined {
  return useFrom(addressesOf(useAppArt(appId), look).join("\n"), firstOfKey);
}

/** The tone of the app's capsule, to tint the card about it; none without readable art. */
export const useTone = (appId: number | undefined): string | undefined =>
  useFrom(useArtSource(appId, "tall") ?? "", artTone);

const RATIOS = { wide: "landscape", tall: "portrait", hero: "landscape" } as const;

/** A game's art at a ratio: the wide header or the tall capsule. */
export function GameArt(p: { appId?: number; name: string; look: "wide" | "tall" }) {
  const src = useArtSource(p.appId, p.look);
  return (
    <span className="ds-rewind-art" data-rw-look={p.look}>
      <ShArtBox src={src} title={initialsOf(p.name)} ratio={RATIOS[p.look]} />
    </span>
  );
}

/** The game's hero across the card, under a veil of the card's ground; nothing without it. */
export function Backdrop({ appId, full }: { appId?: number; full: boolean }) {
  const src = useArtSource(appId, "hero");
  if (!src) return null;
  return (
    <span
      className="ds-rewind-backdrop"
      data-rw-full={full ? "true" : undefined}
      aria-hidden="true"
    >
      <img src={src} alt="" />
    </span>
  );
}

const SHELF = 4;

/** Games standing on drawn shelves, four to a shelf, two shelves at most. */
export function Shelved({ games }: { games: readonly FigureEntry[] }) {
  const shelves = [games.slice(0, SHELF), games.slice(SHELF, 2 * SHELF)].filter((s) => s.length);
  return (
    <div className="ds-rewind-shelves" aria-hidden="true">
      {shelves.map((shelf) => (
        <div key={shelf[0]?.key} className="ds-rewind-shelves__shelf">
          {shelf.map((e) => (
            <GameArt key={e.key} appId={e.appId} name={e.name} look="tall" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A drawn emblem; it says nothing a screen reader needs. */
export function Emblem({ marks, className }: { marks: readonly Mark[]; className: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      {marks.map((mark) => (
        <path key={mark.d} d={mark.d} data-rw-paint={mark.paint} />
      ))}
    </svg>
  );
}
