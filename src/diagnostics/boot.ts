// The start block of the Diagnostics' copied text: how the start came, how long its parts took,
// how the Home's first draw went and what the smart shelves start from.
import type { MeasuresSnapshot } from "./measures";
import { DASH } from "./system";

export interface BootFacts {
  /** The first start since the client started; undefined when the place cannot tell. */
  readonly newSession?: boolean;
  readonly safeMode: boolean;
  /** The size of the smart shelves' answers kept for the next start, in characters. */
  readonly keptChars: number;
}

export interface BootLabels {
  readonly title: string;
  readonly origin: string;
  readonly phases: string;
  readonly firstDraw: string;
  readonly seeded: string;
}

const ms = (v: number) => `${v.toFixed(0)}ms`;

function originOf(newSession: boolean | undefined): string {
  if (newSession === undefined) return DASH;
  return newSession ? "cold" : "warm";
}

function phasesOf(m: MeasuresSnapshot): string {
  const critical = `critical ${m.startMs === undefined ? DASH : ms(m.startMs)}`;
  const mount = m.firstMount
    ? `mount +${ms(m.firstMount.atMs)}/${ms(m.firstMount.ms)}`
    : `mount ${DASH}`;
  return `${critical} · ${mount}`;
}

function firstDrawOf(m: MeasuresSnapshot, safeMode: boolean): string {
  if (safeMode) return "off: Safe Mode";
  return m.firstMount ? "ok" : "pending";
}

const kb = (chars: number) => (chars < 1024 ? `${chars} B` : `~${Math.round(chars / 1024)} KB`);

export function bootLines(m: MeasuresSnapshot, facts: BootFacts, labels: BootLabels): string[] {
  return [
    `${labels.title}:`,
    `  ${labels.origin}: ${originOf(facts.newSession)}`,
    `  ${labels.phases}: ${phasesOf(m)}`,
    `  ${labels.firstDraw}: ${firstDrawOf(m, facts.safeMode)}`,
    `  ${labels.seeded}: ${kb(facts.keptChars)}`,
  ];
}
