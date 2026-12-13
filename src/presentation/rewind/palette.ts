// The recap's drawn marks, an emblem per chapter and per personality, as path data both the
// screen's SVG and the picture's canvas draw, and the colors a picture is drawn in.
import type { ChapterId } from "../../rewind/edition";

export type Field = ChapterId | "summary";

/** The ground a picture is laid on, its tile and the accent, the client's own colors: a picture
 *  leaves the screen, so it does not carry a theme. */
export const PICTURE_COLORS = {
  ground: "#0e141b",
  tile: "#313d53",
  accent: "#1a9fff",
} as const;

/** The ground with some of it seen through, for a veil over art. */
export const groundAt = (alpha: number) => `rgba(14, 20, 27, ${alpha})`;

/** One part of an emblem on a 100 by 100 box: filled with the card's tone, filled with a veil of
 *  white, or drawn as a white line. */
export interface Mark {
  readonly d: string;
  readonly paint: "tone" | "veil" | "line";
}

const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;

const round = (n: number) => Math.round(n * 10) / 10;

// Twelve rays round a disc, one per month.
const rays = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return `M${round(50 + 30 * c)} ${round(50 + 30 * s)}L${round(50 + 44 * c)} ${round(50 + 44 * s)}`;
}).join("");

// Two strands crossing four times, with the rungs between them.
const strand = (phase: number) =>
  Array.from({ length: 21 }, (_, i) => {
    const y = 8 + i * 4.2;
    const x = 50 + 22 * Math.sin((i / 20) * Math.PI * 3 + phase);
    return `${i ? "L" : "M"}${round(x)} ${round(y)}`;
  }).join("");
const rungs = Array.from({ length: 7 }, (_, i) => {
  const t = (i * 3 + 1.5) / 20;
  const y = round(8 + t * 84);
  const x = 22 * Math.sin(t * Math.PI * 3);
  return `M${round(50 + x)} ${y}L${round(50 - x)} ${y}`;
}).join("");

const loop = "M50 16a34 34 0 1 1 -30 18M50 16l-12 -6M50 16l-6 12";

export const CHAPTER_MARKS: Readonly<Record<Field, readonly Mark[]>> = {
  universe: [
    { d: circle(50, 50, 18), paint: "tone" },
    { d: ellipse(50, 50, 44, 14), paint: "line" },
    { d: ellipse(50, 50, 32, 40), paint: "line" },
    { d: circle(88, 44, 5), paint: "veil" },
    { d: circle(30, 14, 4), paint: "veil" },
  ],
  year: [
    { d: circle(50, 50, 22), paint: "tone" },
    { d: rays, paint: "line" },
  ],
  shelves: [
    { d: `${rect(10, 30, 80, 4)}${rect(10, 60, 80, 4)}${rect(10, 90, 80, 4)}`, paint: "veil" },
    { d: `${rect(16, 8, 9, 22)}${rect(28, 14, 7, 16)}${rect(52, 40, 10, 20)}`, paint: "tone" },
    { d: `${rect(38, 10, 8, 20)}${rect(66, 44, 8, 16)}${rect(24, 70, 12, 20)}`, paint: "line" },
    { d: `${rect(42, 74, 8, 16)}${rect(70, 66, 9, 24)}`, paint: "tone" },
  ],
  discoveries: [
    { d: "M50 6L58 42L94 50L58 58L50 94L42 58L6 50L42 42Z", paint: "tone" },
    { d: circle(50, 50, 30), paint: "line" },
    { d: circle(84, 16, 4), paint: "veil" },
  ],
  home: [
    { d: "M12 48L50 14L88 48V90H12Z", paint: "veil" },
    { d: "M12 48L50 14L88 48", paint: "line" },
    { d: `${rect(30, 50, 17, 14)}${rect(53, 50, 17, 14)}${rect(30, 68, 17, 14)}`, paint: "tone" },
    { d: rect(53, 68, 17, 14), paint: "line" },
  ],
  dna: [
    { d: strand(0), paint: "line" },
    { d: strand(Math.PI), paint: "line" },
    { d: rungs, paint: "line" },
    { d: `${circle(50, 22, 5)}${circle(50, 50, 5)}${circle(50, 78, 5)}`, paint: "tone" },
  ],
  summary: [
    { d: circle(50, 50, 40), paint: "veil" },
    { d: loop, paint: "line" },
    { d: circle(50, 50, 12), paint: "tone" },
  ],
};

export const PERSONALITY_MARKS: Readonly<Record<string, readonly Mark[]>> = {
  explorer: [
    { d: circle(50, 50, 40), paint: "line" },
    { d: "M50 12L60 50L50 88L40 50Z", paint: "tone" },
    { d: "M12 50L50 44L88 50L50 56Z", paint: "veil" },
  ],
  curator: [
    { d: rect(16, 22, 46, 60), paint: "veil" },
    { d: rect(30, 14, 46, 60), paint: "line" },
    { d: rect(42, 30, 44, 58), paint: "tone" },
  ],
  architect: [
    { d: `${rect(12, 12, 76, 76)}M12 38H88M12 62H88M38 12V88M62 12V88`, paint: "line" },
    { d: "M20 80L80 80L20 20Z", paint: "tone" },
  ],
  collector: [
    { d: `${rect(14, 62, 22, 22)}${rect(39, 62, 22, 22)}${rect(64, 62, 22, 22)}`, paint: "tone" },
    { d: `${rect(26, 37, 22, 22)}${rect(52, 37, 22, 22)}`, paint: "line" },
    { d: rect(39, 12, 22, 22), paint: "tone" },
  ],
  minimalist: [
    { d: circle(50, 50, 36), paint: "line" },
    { d: circle(50, 50, 8), paint: "tone" },
  ],
  multiverseTraveler: [
    { d: circle(36, 40, 24), paint: "line" },
    { d: circle(64, 40, 24), paint: "line" },
    { d: circle(50, 64, 24), paint: "line" },
    { d: circle(50, 48, 8), paint: "tone" },
  ],
  rediscoverer: [
    { d: circle(50, 50, 40), paint: "veil" },
    { d: loop, paint: "line" },
    { d: circle(50, 50, 9), paint: "tone" },
  ],
  completionist: [
    { d: circle(50, 50, 40), paint: "tone" },
    { d: "M30 52L44 66L72 36", paint: "line" },
  ],
};

export const personalityMarks = (id: string) => PERSONALITY_MARKS[id] ?? CHAPTER_MARKS.dna;
