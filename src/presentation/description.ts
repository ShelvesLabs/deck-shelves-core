// A game's short description for the hero and the screensaver. The place may still be fetching it
// when a screen first asks, so it is asked at once and every 400 ms until it comes, for 6 s at most.
import { useEffect, useState } from "react";
import type { EnvironmentPort, LibraryPort } from "../ports";

const EVERY_MS = 400;
const AT_MOST_MS = 6_000;

export function useShortDescription(
  appId: number | undefined,
  library: LibraryPort | undefined,
  timers: EnvironmentPort["timers"] | undefined,
): string | undefined {
  const [text, setText] = useState<string>();
  useEffect(() => {
    setText(undefined);
    const describe = library?.descriptions?.bind(library);
    if (appId === undefined || !describe || !timers) return;
    let waiting = true;
    let asking = false;
    let again: (() => void) | undefined;
    const stop = () => {
      waiting = false;
      again?.();
      giveUp();
    };
    const ask = () => {
      if (!waiting) return;
      again = timers.set(EVERY_MS, ask);
      // One question at a time: a slow answer is not asked again over itself.
      if (asking) return;
      asking = true;
      describe(appId).then(
        (d) => {
          asking = false;
          if (!waiting || !d.short) return;
          stop();
          setText(d.short);
        },
        () => {
          asking = false;
        },
      );
    };
    const giveUp = timers.set(AT_MOST_MS, stop);
    ask();
    return stop;
  }, [appId, library, timers]);
  return text;
}
