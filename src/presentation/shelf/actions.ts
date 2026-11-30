// The actions of the cards on screen, by shelf and app, for a binding that the card's own presses
// do not reach (a combination, or a button the focus does not name).
import { createContext } from "react";
import type { CardAction } from "./look";

export type CardActions = Readonly<Record<CardAction, () => void>>;

export function cardActions() {
  const held = new Map<string, () => CardActions | undefined>();
  const key = (shelfId: string, appId: number) => `${shelfId}:${appId}`;
  return {
    /** Holds a card's actions while it is drawn; the answer lets them go. */
    hold(shelfId: string, appId: number, get: () => CardActions | undefined): () => void {
      const k = key(shelfId, appId);
      held.set(k, get);
      return () => {
        if (held.get(k) === get) held.delete(k);
      };
    },
    of: (shelfId: string, appId: number) => held.get(key(shelfId, appId))?.(),
  };
}

export type CardActionsHeld = ReturnType<typeof cardActions>;

export const CardActionsContext = createContext<CardActionsHeld | undefined>(undefined);
