// Dates and times as the screens' language writes them: the browser's own locale stays English
// on the Deck whatever language the client shows.
import { languageOf } from "../languages";
import type { Presentation } from "./facade";

export function dateTimeOf(facade: Presentation): (ms: number) => string {
  const language = languageOf(facade.ports.environment?.locale?.current());
  return (ms) => new Date(ms).toLocaleString(language);
}
