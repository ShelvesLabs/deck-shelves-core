// The badges plugins put on a game's card, at the art's lower left.
import type { GameBadge } from "@deck-shelves/api";
import { ShTag, type ShTagTone } from "@shelveslabs/ui";
import { useEffect, useReducer } from "react";
import type { CardBadges } from "../../badges/badges";

const TONES: Readonly<Record<NonNullable<GameBadge["tone"]>, ShTagTone>> = {
  neutral: "neutral",
  info: "info",
  positive: "ok",
  warning: "warning",
};

/** The card's badges; none where the row takes no plugin's. */
export function IntegrationBadges(p: { badges?: CardBadges; appId: number }) {
  return p.badges ? <Badges badges={p.badges} appId={p.appId} /> : null;
}

function Badges({ badges, appId }: { badges: CardBadges; appId: number }) {
  const [, heard] = useReducer((n: number) => n + 1, 0);
  useEffect(() => badges.subscribe(heard), [badges]);
  useEffect(() => badges.ask(appId), [badges, appId]);
  const shown = badges.of(appId);
  if (shown.length === 0) return null;
  return (
    <div className="ds-card-tags" data-ds-part="card-tags">
      {shown.map((b) => (
        <ShTag
          key={b.label}
          label={b.label}
          tone={TONES[b.tone ?? "neutral"] ?? "neutral"}
          filled
        />
      ))}
    </div>
  );
}
