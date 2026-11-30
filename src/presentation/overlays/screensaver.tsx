// The screensaver's slides: a game's hero art or a screenshot over the whole screen, with the
// game's logo and description where the fields put them.
import { type CSSProperties, useEffect, useState } from "react";
import type { Slide } from "../../home/screensaver";
import type { AppArt, EnvironmentPort, LibraryPort } from "../../ports";
import { useShortDescription } from "../description";
import type { Reading } from "../facade";
import { useReading } from "../screen";

type Doc = Record<string, unknown>;

const LOGO_WIDTH_PCT = 38;
const LOGO_HEIGHT_PCT = 22;

export interface ScreensaverView {
  /** It shows, on an overlay of its own or over the search or the shelf nav in theirs. */
  readonly shown: boolean;
  readonly slides: readonly Slide[];
  readonly index: number;
  /** One of the client's menus is over it: nothing draws until it closes. */
  readonly covered: boolean;
}

type Position = "left" | "center" | "right";

function placement(position: Position, atTop: boolean, offset: number): CSSProperties {
  const edge = `${offset}%`;
  return {
    left: position === "left" ? edge : position === "right" ? "auto" : "50%",
    right: position === "right" ? edge : "auto",
    transform: position === "center" ? "translateX(-50%)" : undefined,
    top: atTop ? edge : "auto",
    bottom: atTop ? "auto" : edge,
    alignItems: position === "left" ? "flex-start" : position === "right" ? "flex-end" : "center",
  };
}

function useArt(library: LibraryPort | undefined, appId: number): AppArt | undefined {
  const [art, setArt] = useState<AppArt>();
  useEffect(() => {
    let alive = true;
    setArt(undefined);
    void library
      ?.art?.(appId)
      .then((got) => {
        if (alive) setArt(got);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [library, appId]);
  return art;
}

/** An image that tries each address in turn and says when none loads; a new chain needs a new
 *  key. */
function Chain({
  addresses,
  className,
  style,
  exhausted,
}: {
  addresses: readonly string[];
  className: string;
  style?: CSSProperties;
  exhausted?: () => void;
}) {
  const [tried, setTried] = useState(0);
  useEffect(() => {
    if (tried >= addresses.length) exhausted?.();
  }, [tried, addresses.length, exhausted]);
  const src = addresses[tried];
  if (!src) return null;
  return (
    <img
      className={className}
      src={src}
      alt=""
      draggable={false}
      style={style}
      onError={() => setTried((n) => n + 1)}
    />
  );
}

function Description({
  library,
  environment,
  appId,
  gap,
  above,
}: {
  library: LibraryPort | undefined;
  environment: EnvironmentPort | undefined;
  appId: number;
  gap: number;
  above: boolean;
}) {
  const text = useShortDescription(appId, library, environment?.timers);
  if (!text) return null;
  return (
    <div
      className="ds-screensaver__description"
      style={above ? { marginBottom: gap } : { marginTop: gap }}
    >
      {text}
    </div>
  );
}

function SlideView({
  slide,
  doc,
  library,
  environment,
  exhausted,
}: {
  slide: Slide;
  doc: Doc;
  library: LibraryPort | undefined;
  environment: EnvironmentPort | undefined;
  exhausted: () => void;
}) {
  const art = useArt(library, slide.appId);
  const backgrounds = slide.kind === "screenshot" ? [slide.address] : art?.hero;
  const showLogo =
    doc.screensaverLogoEnabled !== false &&
    (slide.kind !== "screenshot" || doc.screensaverLogoOnScreenshots !== false);
  const scale = (typeof doc.screensaverLogoSize === "number" ? doc.screensaverLogoSize : 100) / 100;
  const position = (doc.screensaverLogoPosition ?? "left") as Position;
  const offset = typeof doc.screensaverLogoOffset === "number" ? doc.screensaverLogoOffset : 8;
  const describe = doc.screensaverDescriptionEnabled === true;
  const above = doc.screensaverDescriptionAboveLogo === true;
  const gap =
    typeof doc.screensaverDescriptionLogoGap === "number" ? doc.screensaverDescriptionLogoGap : 10;
  const description = (
    <Description
      library={library}
      environment={environment}
      appId={slide.appId}
      gap={gap}
      above={above}
    />
  );
  return (
    <div className="ds-screensaver__slide">
      {backgrounds ? (
        <Chain
          key={backgrounds.join(" ")}
          addresses={backgrounds}
          className="ds-screensaver__art"
          exhausted={exhausted}
        />
      ) : null}
      {showLogo ? (
        <div
          className="ds-screensaver__logo"
          style={placement(position, doc.screensaverLogoAtTop === true, offset)}
        >
          {describe && above ? description : null}
          {art ? (
            <Chain
              key={art.logo.join(" ")}
              addresses={art.logo}
              className="ds-screensaver__logo-img"
              style={{
                maxWidth: `${LOGO_WIDTH_PCT * scale}%`,
                maxHeight: `${LOGO_HEIGHT_PCT * scale}%`,
              }}
            />
          ) : null}
          {describe && !above ? description : null}
        </div>
      ) : null}
    </div>
  );
}

export function Screensaver({
  view,
  document,
  library,
  environment,
  exhausted,
}: {
  view: Reading<ScreensaverView>;
  document: Reading<Doc | undefined>;
  library: LibraryPort | undefined;
  environment: EnvironmentPort | undefined;
  exhausted: () => void;
}) {
  const { shown, slides, index, covered } = useReading(view);
  const doc = useReading(document) ?? {};
  const slide = slides[index];
  if (!shown || covered || !slide) return null;
  return (
    <div className="ds-screensaver">
      <SlideView
        key={`${slide.kind}-${index}`}
        slide={slide}
        doc={doc}
        library={library}
        environment={environment}
        exhausted={exhausted}
      />
    </div>
  );
}
