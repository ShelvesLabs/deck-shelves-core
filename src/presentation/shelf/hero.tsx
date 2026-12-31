// The art behind a shelf, the chosen game's logo and description, and its label above the cards.
// The chosen card is the focused one, else the last chosen, else the first game; the art loads in
// the hidden of two art places and crossfades in once it has loaded.
import { cx } from "@shelveslabs/ui";
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { AppArt, LibraryApp } from "../../ports";
import type { ArtBook } from "../../shelves/art";
import { useShortDescription } from "../description";
import { useReading, useScreen } from "../screen";
import type { RowLook } from "./look";
import { useReach } from "./top-reach";

type Doc = Record<string, unknown>;
type Position = "left" | "center" | "right";

const LATER_CHANGE_MS = 30;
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
  const own = light
    ? first
    : on(doc.globalHeroEnabled, shelf.heroEnabled) || (first && doc.shelfHeroBackground === true);
  // One art behind the whole Home takes the place of every shelf's own.
  const art = own && doc.globalSingleHero !== true;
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
export function useArt(
  target: { key: string; appId?: number; decoration?: string } | undefined,
  book: ArtBook | undefined,
) {
  const [list, setList] = useState<Shown>();
  const [front, setFront] = useState<{ at: 0 | 1; src?: string }>({ at: 0 });
  const [loading, setLoading] = useState<{ src: string; tried: number }>();
  const [gone, setGone] = useState(false);
  const goneNow = useRef(false);
  const token = useRef(0);
  const shownOnce = useRef(false);
  const onShow = useRef<string>(undefined);

  // An image already shown for this choice stays until the art's first address is another one.
  const stays = (addresses: readonly string[]) =>
    shownOnce.current && !goneNow.current && addresses[0] === onShow.current;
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
    if (target.appId === undefined) return;
    let live = true;
    const appId = target.appId;
    let last: Promise<AppArt> | undefined;
    // The book drops an app's answer only when the Library tells a change for it.
    const ask = () => {
      const made = book?.ask(appId);
      if (!made || made === last) return;
      last = made;
      void made.then((art) => {
        const addresses = heroChain(book, art, appId);
        if (live && !stays(addresses)) begin({ key: target.key, appId, addresses });
      });
    };
    ask();
    const stop = book?.subscribe(ask);
    return () => {
      live = false;
      stop?.();
    };
  }, [target?.key, target?.appId, target?.decoration, book]);

  const loaded = (src: string, ok: boolean, mark: number) => {
    if (mark !== token.current || loading?.src !== src) return;
    tell(book, list?.appId, src, ok);
    if (ok) {
      shownOnce.current = true;
      onShow.current = src;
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

const heroChain = (book: ArtBook | undefined, art: AppArt, appId: number) =>
  book?.untried(art.hero, appId, "hero") ?? [];

// What became of an address of the app's art, for the book's memories.
function tell(book: ArtBook | undefined, appId: number | undefined, src: string, ok: boolean) {
  if (!book || appId === undefined) return;
  if (ok) book.loaded(appId, "hero", src);
  else book.missed(src);
}

// A new answer whose first address is the one on show changes nothing.
const leads = (addresses: readonly string[], shown: string | undefined) =>
  shown !== undefined && addresses[0] === shown;

function useLogo(
  appId: number | undefined,
  book: ArtBook | undefined,
  wanted: boolean,
  again: number,
) {
  const [addresses, setAddresses] = useState<readonly string[]>([]);
  const [tried, setTried] = useState(0);
  const onShow = useRef<string>(undefined);
  useEffect(() => {
    setTried(0);
    setAddresses([]);
    onShow.current = undefined;
    if (!wanted || appId === undefined || !book) return;
    let live = true;
    const ask = () =>
      void book.ask(appId)?.then((art) => {
        const next = book.untried(art.logo, appId, "logo");
        if (!live || leads(next, onShow.current)) return;
        setAddresses(next);
        setTried(0);
      });
    ask();
    const stop = book.subscribe(ask);
    return () => {
      live = false;
      stop();
    };
  }, [appId, book, wanted, again]);
  const src = addresses[tried];
  return {
    src,
    shown: () => {
      onShow.current = src;
      if (src && appId !== undefined) book?.loaded(appId, "logo", src);
    },
    failed: () => {
      if (src) book?.missed(src);
      setTried((n) => n + 1);
    },
  };
}

// Where to draw an address: the device's copy when in memory, else the address until the copy is
// read, so the swap shows the copy.
function useDrawn(address: string, book: ArtBook): string {
  const [drawn, setDrawn] = useState(() => book.drawn(address));
  useEffect(() => {
    let live = true;
    void book.ready(address).then((ready) => live && setDrawn(ready));
    return () => {
      live = false;
    };
  }, [address, book]);
  return drawn;
}

// One of the two art places: they crossfade, and the image inside shows on its own once loaded.
export function ArtPlace({
  address,
  book,
  front,
  loaded,
}: {
  address: string;
  book: ArtBook;
  front: boolean;
  loaded: (ok: boolean) => void;
}) {
  const src = useDrawn(address, book);
  const [shown, setShown] = useState(false);
  const landed = (img: HTMLImageElement) => {
    const ok = img.naturalWidth > 0 && img.naturalHeight > 0;
    if (ok) setShown(true);
    if (!front) loaded(ok);
  };
  return (
    <div className={cx("ds-hero-art", front && "ds-hero-art--front")}>
      <img
        className="ds-hero-img"
        data-ds-part="hero-art"
        data-ds-loaded={shown ? "true" : undefined}
        src={src}
        alt=""
        decoding="async"
        // An image the browser already holds is complete before its load event would come.
        ref={(img) => {
          if (img?.complete && img.naturalWidth > 0) landed(img);
        }}
        onLoad={(e) => landed(e.currentTarget)}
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
  const { environment } = facade.ports;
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

  const art = useArt(p.hero.art ? target : undefined, facade.art);
  const logoApp = lastGame.current?.appId;
  const logo = useLogo(logoApp, facade.art, p.hero.logo, rebuilt);
  const description = useShortDescription(
    p.hero.descriptionInColumn ? logoApp : undefined,
    facade.describe,
    environment?.timers,
  );

  const label = game && p.hero.label ? p.labelOf(game) : undefined;
  const labelRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const reach = useReach({
    shelf: p.outer,
    art: boxRef,
    first: p.place === "first",
    drawn: p.hero.art,
    again: rebuilt,
  });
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
  // Over a layer drawn behind the Home the first row's art rises to the top of the free room.
  const up = Math.max(rise(p.hero, p.place), reach);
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
          ref={boxRef}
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
                address={src}
                book={facade.art}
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
              {logo.src ? (
                <img
                  key={logo.src}
                  src={facade.art.drawn(logo.src)}
                  alt=""
                  onLoad={logo.shown}
                  onError={logo.failed}
                />
              ) : null}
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
