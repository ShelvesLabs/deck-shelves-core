// The user's wish for less motion, by one rule for the drawing and the slides: the browser's
// preference, or the place's own word. Neither one's no takes back the other's yes.
import { useCallback, useSyncExternalStore } from "react";
import type { AppearancePort } from "../ports";

const nothing = () => {};

// A place that throws has not said, so the screens still draw.
function askedOf(place: AppearancePort | undefined): boolean {
  try {
    return place?.reducedMotion?.current() === true;
  } catch {
    return false;
  }
}

function heardFrom(motion: AppearancePort["reducedMotion"], heard: () => void): () => void {
  try {
    return motion?.subscribe(heard) ?? nothing;
  } catch {
    return nothing;
  }
}

/** Whether to draw nothing moving in this window now. */
export const lessMotion = (view: Window, place: AppearancePort | undefined): boolean =>
  askedOf(place) || view.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Whether the place says less motion was asked for, drawn again when that changes. */
export function useLessMotionAsked(place: AppearancePort | undefined): boolean {
  const motion = place?.reducedMotion;
  const subscribe = useCallback((heard: () => void) => heardFrom(motion, heard), [motion]);
  const read = () => askedOf(place);
  return useSyncExternalStore(subscribe, read, read);
}

/** What the library's rules do under the browser's preference, for when the place is the one that
 *  says it. */
export const stillCss = `
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :where(*) { transition: none !important; animation: none !important; }
`;
