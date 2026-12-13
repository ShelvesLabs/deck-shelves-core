// A game an online shelf holds that the library does not list: its store art and name, the
// discount badge, and A opening its store page. It has no status, install or compatibility mark.
import { cx, ShFocusable, type ShPress, type ShPressButton } from "@shelveslabs/ui";
import { useRef, useState } from "react";
import { DiscountBadge, type Discounted } from "./badge";
import { type CardRow, footer, useArtChain, verticalSteps } from "./cards";

const PRESS_GAP_MS = 400;

export interface OutsideCardProps {
  readonly appId: number;
  readonly name: string | undefined;
  readonly discount: Discounted | undefined;
  readonly row: CardRow;
  readonly featured: boolean;
  readonly index: number;
}

interface ArtProps {
  readonly row: CardRow;
  readonly appId: number;
  readonly featured: boolean;
  readonly title: string;
}

function Img(p: {
  src: string;
  title: string;
  featured: boolean;
  row: CardRow;
  loaded: boolean;
  onLoad: () => void;
  onError: () => void;
}) {
  return (
    <img
      className={cx("ds-card-img", p.row.classes?.image)}
      src={p.src}
      alt={p.title}
      decoding="async"
      loading={p.featured ? "eager" : "lazy"}
      data-ds-loaded={p.loaded ? "true" : undefined}
      onLoad={p.onLoad}
      onError={p.onError}
    />
  );
}

function Art({ row, appId, featured, title }: ArtProps) {
  const chain = useArtChain(row.art, appId, featured);
  const [tried, setTried] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = chain?.[tried];
  const box = cx("ds-card-art", row.classes?.art);
  if (chain !== undefined && tried >= chain.length)
    return (
      <div className={box} data-ds-part="card-art">
        <span className="ds-card-text" data-ds-part="card-text">
          {title}
        </span>
      </div>
    );
  const img = { title, featured, row, loaded, onLoad: () => setLoaded(true) };
  return (
    <div className={box} data-ds-part="card-art">
      {src && <Img key={src} src={src} {...img} onError={() => setTried((n) => n + 1)} />}
      {!loaded && <div className="ds-card-shimmer" aria-hidden="true" />}
    </div>
  );
}

// X and Y hide and highlight the card as on any game card.
function act(row: CardRow, button: ShPressButton, appId: number): boolean {
  if (button === row.buttons.hide) row.toggleHidden(appId);
  else if (button === row.buttons.highlight) row.toggleHighlight(appId);
  else return false;
  return true;
}

function labelsOf(row: CardRow, appId: number) {
  const labels: Partial<Record<ShPressButton, string>> = {};
  if (row.preview) return labels;
  if (row.buttons.hide)
    labels[row.buttons.hide] = row.t(row.hidden.has(appId) ? "card_show" : "card_hide");
  if (row.buttons.highlight) labels[row.buttons.highlight] = row.t("card_highlight_toggle");
  return labels;
}

interface Presses {
  readonly open: () => void;
  readonly menu: () => void;
}

function pressed(row: CardRow, p: ShPress, appId: number, on: Presses): boolean {
  row.heard?.(p.button);
  if (p.button === "OK") on.open();
  else if (p.button === "START") on.menu();
  else return !row.preview && act(row, p.button, appId);
  return true;
}

function usePresses(row: CardRow, appId: number, index: number) {
  const lastPress = useRef(0);
  const open = () => {
    const now = Date.now();
    if (row.preview || now - lastPress.current < PRESS_GAP_MS) return;
    lastPress.current = now;
    row.library?.openStore?.(appId);
  };
  const menu = () => {
    if (!row.preview) row.openMenu?.(appId, index);
  };
  return { open, menu, press: (p: ShPress) => pressed(row, p, appId, { open, menu }) };
}

const menuLabelOf = (row: CardRow) =>
  row.openMenu && !row.preview ? row.t("card_options") : undefined;

export function OutsideCard({ appId, name, discount, row, featured, index }: OutsideCardProps) {
  const title = name ?? `#${appId}`;
  const { open, menu, press } = usePresses(row, appId, index);
  return (
    <ShFocusable
      className={cx("ds-card", featured && "ds-card--featured", row.classes?.card)}
      role="listitem"
      aria-label={title}
      data-appid={appId}
      data-ds-card-index={index}
      data-ds-card="game"
      data-ds-outside="true"
      onActivate={open}
      onPress={press}
      onDirection={verticalSteps(row, appId)}
      onContextMenu={(e) => {
        e.preventDefault();
        menu();
      }}
      menuLabel={menuLabelOf(row)}
      {...footer(labelsOf(row, appId))}
    >
      {discount && !row.look.hideDiscountBadge && (
        <DiscountBadge game={discount} modes={row.badgeModes} t={row.t} language={row.language} />
      )}
      <div className="ds-card-frame">
        <Art row={row} appId={appId} featured={featured} title={title} />
      </div>
      <div className="ds-card-label ds-card-label--compact" data-ds-part="card-label">
        <div className="ds-card-label-text">
          {!row.look.hideGameNames && (
            <div className="ds-card-label-name" data-ds-position={row.look.gameNamePosition}>
              {title}
            </div>
          )}
        </div>
      </div>
    </ShFocusable>
  );
}
