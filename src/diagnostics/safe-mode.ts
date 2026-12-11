// The Safe Mode line of the Diagnostics section, its copy and the problem report: on or off, what
// turned it on, and the last boots oldest first.
import type { BootOutcome } from "../home/boots";

export interface SafeModeState {
  readonly on: boolean;
  /** The boots turned it on; otherwise the place asked for it. */
  readonly fromBoots: boolean;
  readonly marks: readonly BootOutcome[];
}

export interface SafeModeWords {
  readonly label: string;
  readonly off: string;
  readonly boots: string;
  readonly place: string;
  readonly complete: string;
  readonly incomplete: string;
}

/** The words of the report, which reads in English whatever the user's language. */
export const ENGLISH_SAFE_MODE: SafeModeWords = {
  label: "Safe Mode",
  off: "off",
  boots: "on, after starts that did not finish",
  place: "on, asked at start",
  complete: "complete",
  incomplete: "incomplete",
};

/** What `safeMode` of the started core says now. */
export function safeModeState(safeMode: {
  current(): boolean;
  fromBoots(): boolean;
  marks(): readonly BootOutcome[];
}): SafeModeState {
  return { on: safeMode.current(), fromBoots: safeMode.fromBoots(), marks: safeMode.marks() };
}

function statusOf(state: SafeModeState, words: SafeModeWords): string {
  if (!state.on) return words.off;
  return state.fromBoots ? words.boots : words.place;
}

/** The value after the label: the status, then the boots, when there are any. */
export function safeModeValue(state: SafeModeState, words: SafeModeWords): string {
  const status = statusOf(state, words);
  if (state.marks.length === 0) return status;
  return `${status} · ${state.marks.map((mark) => words[mark]).join(", ")}`;
}

export const safeModeLine = (state: SafeModeState, words: SafeModeWords) =>
  `${words.label}: ${safeModeValue(state, words)}`;
