// One art behind the whole Home: the hero of the game whose card has the focus, kept when the focus
// leaves the shelves, crossfading as a shelf's own does.
import { type RefObject, useEffect, useState } from "react";
import { useScreen } from "../screen";
import { ArtPlace, useArt } from "../shelf/hero";

// The game of a focused card; none for a card that is not a game's.
function gameOf(target: EventTarget | null): number | undefined {
  const card = (target as Element | null)?.closest?.(".ds-card[data-appid]");
  const appId = Number(card?.getAttribute("data-appid"));
  return appId > 0 ? appId : undefined;
}

function useFocusedGame(root: RefObject<HTMLElement | null>): number | undefined {
  const [appId, setAppId] = useState<number>();
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const into = (e: Event) => {
      const game = gameOf(e.target);
      if (game !== undefined) setAppId(game);
    };
    el.addEventListener("focusin", into);
    return () => el.removeEventListener("focusin", into);
  }, [root]);
  return appId;
}

interface BackdropProps {
  readonly root: RefObject<HTMLElement | null>;
}

function Backdrop({ root }: BackdropProps) {
  const { facade } = useScreen();
  const appId = useFocusedGame(root);
  const art = useArt(appId === undefined ? undefined : { key: String(appId), appId }, facade.art);
  const shown = art.front.src !== undefined && !art.gone;
  return (
    <div className="ds-backdrop" data-ds-shown={shown ? "true" : undefined} aria-hidden="true">
      {([0, 1] as const).map((at) => {
        const front = art.front.at === at;
        const src = front ? art.front.src : art.loading?.src;
        if (!src) return null;
        const mark = art.token;
        return (
          <ArtPlace
            key={`${at}:${src}`}
            address={src}
            book={facade.art}
            front={front}
            loaded={(ok) => art.loaded(src, ok, mark)}
          />
        );
      })}
    </div>
  );
}

// The Home's one art, while the user has it on.
export function SingleHero({ on, ...props }: BackdropProps & { readonly on: boolean }) {
  return on ? <Backdrop {...props} /> : null;
}
