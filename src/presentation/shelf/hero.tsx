// The art behind a shelf, the chosen game's logo and description, and its label above the cards.
// The chosen card is the focused one, else the last chosen, else the first game; the art loads in
// the hidden of two art places and crossfades in once it has loaded.
import { cx } from "@shelveslabs/ui";
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { LibraryApp, LibraryPort } from "../../ports";
import { useShortDescription } from "../description";
import { useReading, useScreen } from "../screen";
import type { RowLook } from "./look";

type Doc = Record<string, unknown>;
type Position = "left" | "center" | "right";

const LATER_CHANGE_MS = 30;
const ASK_AGAIN_MS = 500;
const LOGO_HEIGHT = 130;
const LABEL_ROOM = 50;
const FIRST_BAND = 128;
const DECORATION_ART = /^(https?:|blob:|file:|data:image\/)/i;

/** What a shelf's hero chooses from: its items in order. */
export type HeroItem =
  | { readonly kind: "game"; readonly key: string; readonly app: LibraryApp }
  | { readonly kind: "decoration"; readonly key: string; readonly card: Doc }
  | { readonly kind: "other"; readonly key: string };

/** Where the shelf sits for its art's box. */
export type HeroPlace = "plain" | "after-first" | "first";

export interface HeroLook {
  readonly art: boolean;
  readonly label: boolean;
  readonly logo: boolean;
  readonly descriptionInColumn: boolean;
  readonly logoPosition: Position;
  readonly logoSize: number;
  readonly logoTopOffset: number;
  readonly logoBelowShelf: boolean;
  readonly descriptionPosition: Position;
  readonly descriptionLines: number;
  readonly descriptionGap: number;
  readonly descriptionScale: number;
  readonly fullPage: boolean;
}

const POSITIONS: readonly unknown[] = ["left", "center", "right"];
const on = (global: unknown, own: unknown) => global === true || own === true;
const pick = (global: unknown, own: unknown): Position =>
  (POSITIONS.includes(global) ? global : POSITIONS.includes(own) ? own : "left") as Position;
function number(global: unknown, own: unknown, low: number, high: number, fallback: number) {
  const value = typeof global === "number" ? global : typeof own === "number" ? own : fallback;
  return Math.max(low, Math.min(high, value));
}

/** The hero's look fields; `first` is the first visible row under plain hiding. */
export function heroLook(shelf: Doc, doc: Doc, look: RowLook, first: boolean): HeroLook {
  const light = doc.lightModeEnabled === true;
  const art = light
    ? first
    : on(doc.globalHeroEnabled, shelf.heroEnabled) || (first && doc.shelfHeroBackground === true);
  return {
    art,
    label: look.infoAbove,
    logo: look.enableLogo,
    descriptionInColumn: look.enableDescription && look.descriptionBelowLogo,
    logoPosition: pick(doc.globalLogoPosition, shelf.logoPosition),
    logoSize: number(doc.globalLogoSize, shelf.logoSize, 50, 200, 100) / 100,
    logoTopOffset: number(doc.globalLogoTopOffset, shelf.logoTopOffset, -50, 100, 20),
    logoBelowShelf: on(doc.globalLogoBelowShelf, shelf.logoBelowShelf),
    descriptionPosition: look.descriptionPosition,
    descriptionLines: number(doc.globalDescriptionHeight, shelf.descriptionHeight, 1, 3, 2),
    descriptionGap: number(doc.globalDescriptionLogoGap, shelf.descriptionLogoGap, -40, 80, 10),
    descriptionScale: look.descriptionScale,
    fullPage: on(doc.globalFullPageShelf, shelf.fullPageShelf),
  };
}

export const heroShows = (h: HeroLook) => h.art || h.label || h.logo || h.descriptionInColumn;

/** The room a row makes for its hero: under plain hiding the first row with art opens a band above
 *  its cards, where its art shows as the Home's top art; a label's or a logo's room takes its place. */
export function rowRoom(
  h: HeroLook,
  first: boolean,
): { readonly top: number; readonly bottom: number } {
  const room = heroRoom(h);
  return first && h.art && room.top === 0 ? { ...room, top: FIRST_BAND } : room;
}

/** The room a shelf makes above and under its cards for its hero. */
export function heroRoom(h: HeroLook): { readonly top: number; readonly bottom: number } {
  if (h.fullPage) return { top: 0, bottom: 0 };
  const logo =
    h.logo || h.descriptionInColumn
      ? LOGO_HEIGHT * h.logoSize +
        Math.max(0, h.logoTopOffset * 0.32) +
        (h.descriptionInColumn ? 26 : 0) +
        2
      : 0;
  return {
    top: (h.label ? LABEL_ROOM : 0) + (h.logoBelowShelf ? 0 : logo),
    bottom: h.logoBelowShelf ? logo : 0,
  };
}

/** Where the label starts: aligned with the card, inside the shelf, at 0 when wider than it. */
export function labelOffset(
  align: Position,
  card: { readonly left: number; readonly width: number },
  label: number,
  shelf: number,
): number {
  if (label >= shelf) return 0;
  const at =
    align === "center"
      ? card.left + (card.width - label) / 2
      : align === "right"
        ? card.left + card.width - label
        : card.left;
  return Math.round(Math.max(0, Math.min(at, shelf - label)));
}

const decorationArt = (card: Doc): string | undefined => {
  const raw = card.heroImage as unknown;
  const value = typeof raw === "string" ? raw : (raw as Doc | undefined)?.value;
  return typeof value === "string" && DECORATION_ART.test(value) ? value : undefined;
};

/** The card the hero shows: the focused one, else the last chosen still there, else the first game. */
export function chosenItem(
  items: readonly HeroItem[],
  focused: string | undefined,
  last: string | undefined,
): HeroItem | undefined {
  const byKey = (key: string | undefined) => items.find((i) => i.key === key);
  return byKey(focused) ?? byKey(last) ?? items.find((i) => i.kind === "game");
}

interface Shown {
  readonly key: string;
  readonly appId?: number;
  readonly addresses: readonly string[];
}

// The art of one choice, over two art places: the hidden one loads, then takes the front.
function useArt(
  target: { key: string; appId?: number; decoration?: string } | undefined,
  library: LibraryPort | undefined,
  now: () => number,
) {
  const [list, setList] = useState<Shown>();
  const [front, setFront] = useState<{ at: 0 | 1; src?: string }>({ at: 0 });
  const [loading, setLoading] = useState<{ src: string; tried: number }>();
  const [gone, setGone] = useState(false);
  const asked = useRef(Number.NEGATIVE_INFINITY);
  const goneNow = useRef(false);
  const token = useRef(0);
  const shownOnce = useRef(false);

  const begin = (next: Shown) => {
    token.current++;
    setList(next);
    goneNow.current = next.addresses.length === 0;
    setGone(goneNow.current);
    setLoading(next.addresses[0] ? { src: next.addresses[0], tried: 0 } : undefined);
  };

  useEffect(() => {
    if (!target) return;
    shownOnce.current = false;
    if (target.decoration !== undefined) {
      begin({ key: target.key, addresses: [target.decoration] });
      return;
    }
    if (target.appId === undefined || !library?.art) return;
    let live = true;
    const appId = target.appId;
    const ask = () => {
      asked.current = now();
      void library.art?.(appId).then(
        (art) => {
          if (!live) return;
          // An image already shown for this choice stays.
          if (shownOnce.current && !goneNow.current) return;
          begin({ key: target.key, appId, addresses: art.hero });
        },
        () => {},
      );
    };
    ask();
    const stop = library.subscribe((change) => {
      if (change.apps && !change.apps.includes(appId)) return;
      if (now() - asked.current < ASK_AGAIN_MS) return;
      ask();
    });
    return () => {
      live = false;
      stop();
    };
  }, [target?.key, target?.appId, target?.decoration, library]);

  const loaded = (src: string, ok: boolean, mark: number) => {
    if (mark !== token.current || loading?.src !== src) return;
    if (ok) {
      shownOnce.current = true;
      setFront((f) => ({ at: f.at === 0 ? 1 : 0, src }));
      setLoading(undefined);
      return;
    }
    const tried = (loading?.tried ?? 0) + 1;
    const nextSrc = list?.addresses[tried];
    if (nextSrc) setLoading({ src: nextSrc, tried });
    else {
      setLoading(undefined);
      if (!shownOnce.current) {
        goneNow.current = true;
        setGone(true);
      }
    }
  };
  return { front, loading, gone, loaded, token: token.current };
}

function useLogo(
  appId: number | undefined,
  library: LibraryPort | undefined,
  wanted: boolean,
  again: number,
) {
  const [addresses, setAddresses] = useState<readonly string[]>([]);
  const [tried, setTried] = useState(0);
  useEffect(() => {
    setTried(0);
    setAddresses([]);
    if (!wanted || appId === undefined || !library?.art) return;
    let live = true;
    void library.art(appId).then(
      (art) => live && setAddresses(art.logo),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [appId, library, wanted, again]);
  return { src: addresses[tried], failed: () => setTried((n) => n + 1) };
}

// One of the two art places: they crossfade, and the image inside shows on its own once loaded.
function ArtPlace({
  src,
  front,
  loaded,
}: {
  src: string;
  front: boolean;
  loaded: (ok: boolean) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className={cx("ds-hero-art", front && "ds-hero-art--front")}>
      <img
        className="ds-hero-img"
        data-ds-part="hero-art"
        data-ds-loaded={shown ? "true" : undefined}
        src={src}
        alt=""
        decoding="async"
        onLoad={(e) => {
          const img = e.currentTarget;
          const ok = img.naturalWidth > 0 && img.naturalHeight > 0;
          if (ok) setShown(true);
          if (!front) loaded(ok);
        }}
        onError={() => {
          if (!front) loaded(false);
        }}
      />
    </div>
  );
}

export interface HeroProps {
  readonly items: readonly HeroItem[];
  readonly focused?: string;
  readonly hero: HeroLook;
  readonly place: HeroPlace;
  /** The chosen game's label texts, drawn from its data. */
  readonly labelOf: (app: LibraryApp) => { readonly name: string; readonly status?: string };
  readonly labelAlign: Position;
  readonly descriptionWidth: number;
  readonly outer: RefObject<HTMLDivElement | null>;
  readonly scroller: RefObject<HTMLDivElement | null>;
}

const rise = (h: HeroLook, place: HeroPlace) =>
  place === "first" ? 56 : place === "after-first" ? 170 : h.fullPage ? 80 : 140;

export function Hero(p: HeroProps) {
  const { facade } = useScreen();
  const { library, environment } = facade.ports;
  const device = environment?.device;
  const running = useReading({
    current: () => device?.read().gameRunning === true,
    subscribe: (l) => device?.subscribe(l) ?? (() => {}),
  });
  const [rebuilt, setRebuilt] = useState(0);
  useEffect(() => facade.ports.home?.subscribeRebuilt?.(() => setRebuilt((n) => n + 1)), [facade]);

  const last = useRef<string | undefined>(undefined);
  const live = chosenItem(p.items, p.focused, last.current);
  const held = useRef(live);
  if (!running) held.current = live;
  const chosen = held.current;
  if (chosen) last.current = chosen.key;
  const game = chosen?.kind === "game" ? chosen.app : undefined;
  const lastGame = useRef<LibraryApp | undefined>(undefined);
  if (game) lastGame.current = game;
  const decoration = chosen?.kind === "decoration" ? decorationArt(chosen.card) : undefined;

  // The first change goes at once; later ones join within 30 ms.
  const wanted = useMemo(
    () =>
      chosen && (game || decoration)
        ? { key: `${chosen.key}:${rebuilt}`, appId: game?.appId, decoration }
        : undefined,
    [chosen, game, decoration, rebuilt],
  );
  const [target, setTarget] = useState(wanted);
  const first = useRef(true);
  useEffect(() => {
    if (!wanted || wanted.key === target?.key) return;
    if (first.current) {
      first.current = false;
      setTarget(wanted);
      return;
    }
    const stop = environment?.timers.set(LATER_CHANGE_MS, () => setTarget(wanted));
    return () => stop?.();
  }, [wanted, target?.key, environment]);

  const now = () => environment?.clock.now() ?? 0;
  const art = useArt(p.hero.art ? target : undefined, library, now);
  const logoApp = lastGame.current?.appId;
  const logo = useLogo(logoApp, library, p.hero.logo, rebuilt);
  const description = useShortDescription(
    p.hero.descriptionInColumn ? logoApp : undefined,
    facade.describe,
    environment?.timers,
  );

  const label = game && p.hero.label ? p.labelOf(game) : undefined;
  const labelRef = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number>();
  useEffect(() => {
    const shelf = p.outer.current;
    const scroller = p.scroller.current;
    const el = labelRef.current;
    const at = chosen ? p.items.indexOf(chosen) : -1;
    if (!shelf || !scroller || !el || at < 0) return;
    const measure = () => {
      // The row draws one child per item, in order.
      const card = scroller.children[at] as HTMLElement | undefined;
      if (!card) return;
      const next = labelOffset(
        p.labelAlign,
        { left: card.offsetLeft - scroller.scrollLeft, width: card.offsetWidth },
        el.offsetWidth,
        shelf.clientWidth,
      );
      setLeft((now) => (now === next ? now : next));
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    return () => scroller.removeEventListener("scroll", measure);
  }, [chosen?.key, label?.name, label?.status, p.labelAlign]);

  const gone = p.hero.art && art.gone;
  const column =
    (p.hero.logo && !!lastGame.current) || (p.hero.descriptionInColumn && !!description);
  const up = rise(p.hero, p.place);
  const box = {
    "--ds-hero-rise": `${up}px`,
    "--ds-hero-fade": `${p.hero.fullPage ? 80 : 140}px`,
  } as CSSProperties;
  const offset = p.hero.fullPage
    ? `${p.hero.logoTopOffset * 0.08}vh`
    : `${p.hero.logoTopOffset * 0.32}px`;
  const logoHeight = p.hero.fullPage
    ? `${28 * p.hero.logoSize}vh`
    : `${LOGO_HEIGHT * p.hero.logoSize}px`;
  const artPlaces = [0, 1] as const;
  return (
    <>
      {p.hero.art ? (
        <div
          className={cx("ds-hero-box", p.place === "first" && "ds-hero-box--first")}
          data-ds-part="hero"
          data-ds-hero-shown={art.front.src && !gone ? "true" : undefined}
          style={box}
          aria-hidden="true"
        >
          <div className="ds-hero-fill" />
          {artPlaces.map((at) => {
            const isFront = art.front.at === at;
            const src = isFront ? art.front.src : art.loading?.src;
            if (!src) return null;
            const mark = art.token;
            return (
              <ArtPlace
                key={`${at}:${src}`}
                src={src}
                front={isFront}
                loaded={(ok) => art.loaded(src, ok, mark)}
              />
            );
          })}
        </div>
      ) : null}
      {p.hero.label ? (
        <div
          ref={labelRef}
          className="ds-hero-label"
          data-ds-part="hero-label"
          data-ds-shown={label && !gone ? "true" : undefined}
          data-ds-placed={left === undefined ? undefined : "true"}
          style={left === undefined ? undefined : { left }}
          aria-hidden="true"
        >
          <div className="ds-hero-label__name">{label?.name ?? ""}</div>
          {label?.status ? <div className="ds-hero-label__status">{label.status}</div> : null}
        </div>
      ) : null}
      {p.hero.logo || p.hero.descriptionInColumn ? (
        <div
          className="ds-hero-column"
          data-ds-shown={column && !gone ? "true" : undefined}
          data-ds-side={p.hero.logoPosition}
          data-ds-below={p.hero.logoBelowShelf ? "true" : undefined}
          style={{ [p.hero.logoBelowShelf ? "bottom" : "top"]: offset } as CSSProperties}
          aria-hidden="true"
        >
          {p.hero.logo ? (
            <div className="ds-hero-logo" data-ds-part="hero-logo" style={{ height: logoHeight }}>
              {logo.src ? <img key={logo.src} src={logo.src} alt="" onError={logo.failed} /> : null}
            </div>
          ) : null}
          {p.hero.descriptionInColumn && description ? (
            <div
              className="ds-hero-description"
              data-ds-position={p.hero.descriptionPosition}
              style={
                {
                  marginTop: p.hero.logo ? p.hero.descriptionGap : 0,
                  maxWidth: `min(${p.descriptionWidth}px, 72vw)`,
                  fontSize: `${0.74 * p.hero.descriptionScale}em`,
                  WebkitLineClamp: p.hero.descriptionLines,
                } as CSSProperties
              }
            >
              {description}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
