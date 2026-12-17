// What the Home's card of a new edition is drawn with: the plugin's shelf holding the recap's
// symbol in place of its games, over the covers of the games the edition ranks for its year.
import { useEffect, useState } from "react";
import { useScreen } from "../screen";
import { useArtSource } from "./art";
import { yearGames } from "./views";

const COVERS = 8;

/** The apps of the year's games, the most launched first; none until the edition is read. */
export function useCoverApps(year: number): readonly number[] {
  const screen = useScreen();
  const { facade } = screen;
  const [apps, setApps] = useState<readonly number[]>([]);
  useEffect(() => {
    let live = true;
    const wording = (edition: NonNullable<Awaited<ReturnType<typeof facade.rewind.read>>>) => ({
      t: screen.texts.current(),
      locale: facade.ports.environment?.locale?.current() || "en-US",
      edition,
    });
    void facade.rewind.read(year, "newest").then((edition) => {
      if (!live || !edition) return;
      const games = yearGames(wording(edition)).flatMap((e) => e.appId ?? []);
      setApps(games.slice(0, COVERS));
    });
    return () => {
      live = false;
    };
  }, [screen, facade, year]);
  return apps;
}

function Cover({ appId }: { appId: number }) {
  const src = useArtSource(appId, "tall");
  return src ? <img src={src} alt="" /> : <span />;
}

/** The covers along the card, faded under its text; the card's plain ground without any. */
export function NoticeCovers({ apps }: { apps: readonly number[] }) {
  if (apps.length === 0) return null;
  return (
    <span className="ds-rewind-notice__covers" aria-hidden="true">
      {apps.map((appId) => (
        <Cover key={appId} appId={appId} />
      ))}
    </span>
  );
}

// The two arrows of the recap's symbol in the coordinates of the plugin's mark: centered on its
// shelf, narrower and lower than its games, and a little higher above the shelf than they stand.
const LEADING = "590.5,612 790.5,499.5 790.5,724.5";
const TRAILING = "779.5,612 979.5,499.5 979.5,724.5";

/** One arrow drawn as the mark's games are: one color, a black edge and rounded corners. */
function Arrow({ points, fill }: { points: string; fill: string }) {
  return (
    <>
      <polygon points={points} fill="#000000" stroke="#000000" strokeWidth="19" />
      <polygon points={points} fill={fill} stroke={fill} strokeWidth="15" />
    </>
  );
}

/** The plugin's mark with the recap's symbol standing on its shelf. */
export function RewindShelfArt() {
  return (
    <svg
      className="ds-rewind-notice__art"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="30 139 452 258"
      aria-hidden="true"
    >
      <g transform="translate(-340.6,-224.7) scale(0.76)" strokeLinejoin="round">
        <Arrow points={LEADING} fill="#0080FF" />
        <Arrow points={TRAILING} fill="#FFFFFF" />
        <g stroke="#000000" strokeWidth="2" fill="#FFFFFF">
          <rect x="500" y="750" width="570" height="25" rx="8" ry="8" />
          <rect x="530" y="780" width="25" height="25" rx="8" ry="8" />
          <rect x="1020" y="780" width="25" height="25" rx="8" ry="8" />
        </g>
      </g>
    </svg>
  );
}
