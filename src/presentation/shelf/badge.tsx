// The badge over a card's art: the discount of a game the store sells, else the new badge.
import { ShNewBadge } from "@shelveslabs/ui/game";
import type { Doc } from "../../settings/values";
import type { Translate } from "../texts";

export const BADGE_MODES = ["percent", "price", "both", "percent_price"] as const;
export type BadgeMode = (typeof BADGE_MODES)[number];

export interface BadgeModes {
  readonly normal: BadgeMode;
  readonly focused: BadgeMode;
}

export interface Discounted {
  readonly discount: number;
  readonly formatted?: string;
}

const modeOf = (value: unknown): BadgeMode | undefined =>
  (BADGE_MODES as readonly unknown[]).includes(value) ? (value as BadgeMode) : undefined;

/** A global mode wins, then the shelf's; the focused card follows the normal one unless set. */
export function badgeModes(doc: Doc, shelf: Doc): BadgeModes {
  const normal = modeOf(doc.discountBadgeMode) ?? modeOf(shelf.discountBadgeMode) ?? "percent";
  const focused =
    modeOf(doc.discountBadgeFocusMode) ?? modeOf(shelf.discountBadgeFocusMode) ?? normal;
  return { normal, focused };
}

const cuts = new Map<string, Intl.NumberFormat>();

/** "-40%" in the language's own percent format. */
export function cutText(discount: number, language: string): string {
  try {
    let format = cuts.get(language);
    if (!format) {
      format = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 0 });
      cuts.set(language, format);
    }
    return format.format(-discount / 100);
  } catch {
    return `-${discount}%`;
  }
}

// The store writes a price of nothing as a word in its own language, so that one is ours.
const priceOf = (game: Discounted, t: Translate) =>
  game.formatted && game.discount >= 100 ? t("badge_free") : game.formatted;

function Pill(p: { mode: BadgeMode; game: Discounted; t: Translate; language: string }) {
  const { mode, game } = p;
  const percent = p.t("badge_discount", { count: game.discount });
  const text = priceOf(game, p.t);
  if (!text || mode === "percent")
    return <div className="ds-new-badge ds-discount-badge">{percent}</div>;
  if (mode === "price") return <div className="ds-new-badge ds-discount-badge">{text}</div>;
  const cut = <span key="cut">{cutText(game.discount, p.language)}</span>;
  const price = (
    <span key="price" className="ds-new-badge__price">
      {text}
    </span>
  );
  return (
    <div className="ds-new-badge ds-discount-badge ds-new-badge--split">
      {mode === "both" ? [price, cut] : [cut, price]}
    </div>
  );
}

/** The discount badge, in the focused card's mode while the card has the focus. */
export function DiscountBadge(p: {
  game: Discounted;
  modes: BadgeModes;
  t: Translate;
  language: string;
}) {
  const { normal, focused } = p.modes;
  return (
    <div className="ds-new-badge-band" aria-hidden="true">
      {focused === normal ? null : (
        <div className="ds-badge-when-focused">
          <Pill mode={focused} game={p.game} t={p.t} language={p.language} />
        </div>
      )}
      <div className="ds-badge-when-resting">
        <Pill mode={normal} game={p.game} t={p.t} language={p.language} />
      </div>
    </div>
  );
}

/** The discount when the card has one to show, else the new badge when it is new. */
export function CardBadge(p: {
  discount?: Discounted;
  modes?: BadgeModes;
  showNew: boolean;
  t: Translate;
  language: string;
}) {
  if (p.discount && p.modes)
    return <DiscountBadge game={p.discount} modes={p.modes} t={p.t} language={p.language} />;
  if (!p.showNew) return null;
  return (
    <div className="ds-new-badge-band" aria-hidden="true">
      <ShNewBadge label={p.t("badge_new")} />
    </div>
  );
}
