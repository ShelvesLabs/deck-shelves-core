// What a slide's picture holds, in the user's words: the same figures and games the card shows,
// the game the slide is about behind it, and the personalities with the games that earned them.
import type { AccountScope } from "@deck-shelves/api";
import type { Personality } from "../../rewind/edition";
import { type FigureView, numberText, periodText, summaryFigures, type Wording } from "./figures";
import { personalityMarks } from "./palette";
import type { Persona, PictureBody, PictureContent } from "./picture";
import {
  backdropOf,
  chapterGames,
  chapterText,
  earnedBy,
  fieldOf,
  keyGameOf,
  openerOf,
  partOf,
  posterGames,
  type Slide,
  slideFigures,
  topOf,
} from "./views";

const SHELVED = 8;

export function personaOf(w: Wording, p: Personality, role: string): Persona {
  const evidence = w.t("rewind_evidence", {
    value: numberText(w, p.value),
    threshold: numberText(w, p.threshold),
  });
  return {
    marks: personalityMarks(p.id),
    role: w.t(role),
    name: w.t(`rewind_p_${p.id}`),
    desc: w.t(`rewind_p_${p.id}_desc`),
    evidence: `${evidence} · ${periodText(w)}`,
    score: p.score,
  };
}

function personas(w: Wording) {
  const { main, second } = w.edition.personalities;
  return [
    ...(main ? [personaOf(w, main, "rewind_personality_main")] : []),
    ...(second ? [personaOf(w, second, "rewind_personality_second")] : []),
  ];
}

function topBody(w: Wording, slide: Extract<Slide, { kind: "top" }>): PictureBody {
  const top = topOf(w, slide.card);
  if (!top) return { kind: "figures", figures: [] };
  const figures: FigureView[] = [
    { kind: "number", id: "launches", value: top.value, label: w.t("rewind_m_launches") },
    ...(top.playtime
      ? [
          {
            kind: "number",
            id: "playtime",
            value: top.playtime,
            label: w.t("rewind_m_playtime"),
          } as const,
        ]
      : []),
  ];
  return {
    kind: "top",
    entry: top.entry,
    heading: w.t("rewind_top_game"),
    figures,
    ...(top.share && {
      share: {
        text: w.t("rewind_share_launches", { share: top.share.text }),
        value: top.share.value,
      },
    }),
  };
}

function summaryBody(w: Wording): PictureBody {
  const figures = summaryFigures(w).filter((f) => f.id.startsWith("deck-shelves."));
  const { main } = w.edition.personalities;
  return {
    kind: "summary",
    figures,
    games: posterGames(w, figures),
    ...(main && { persona: personaOf(w, main, "rewind_personality_main") }),
  };
}

function openerBody(w: Wording, slide: Extract<Slide, { kind: "opener" }>): PictureBody {
  const { figures, persona } = openerOf(w, slide.chapter);
  return {
    kind: "opener",
    at: chapterText(w, slide),
    heading: w.t(`rewind_ch_${slide.chapter}`),
    figures,
    ...(persona && { persona }),
    games: chapterGames(w, slide.chapter).slice(0, SHELVED),
  };
}

function figuresBody(w: Wording, figures: readonly FigureView[]): PictureBody {
  const [only] = figures;
  const part = figures.length === 1 && only?.kind === "number" ? partOf(w, only) : undefined;
  return { kind: "figures", figures, ...(part && { part }) };
}

function bodyOf(w: Wording, slide: Slide, scope?: AccountScope): PictureBody {
  if (slide.kind === "opener") return openerBody(w, slide);
  if (slide.kind === "top") return topBody(w, slide);
  if (slide.kind === "summary") return summaryBody(w);
  if (slide.card.id === "personality")
    return { kind: "dna", personas: personas(w), games: earnedBy(w).slice(0, SHELVED) };
  return figuresBody(w, slideFigures(w, slide, scope));
}

/** What the picture of a slide holds; with the names hidden, no art backs it. */
export function pictureContent(
  w: Wording,
  slide: Slide,
  hideNames: boolean,
  scope?: AccountScope,
): PictureContent {
  const game = hideNames ? undefined : keyGameOf(w, slide);
  const backdrop = game && backdropOf(slide);
  return {
    field: fieldOf(slide),
    kicker: slide.kind === "summary" ? w.t("rewind_summary") : w.t(`rewind_ch_${slide.chapter}`),
    title: w.t("rewind_title", { year: w.edition.year }),
    period: periodText(w),
    body: bodyOf(w, slide, scope),
    hideNames,
    ...(game && backdrop && { backdrop: { entry: game, full: backdrop === "full" } }),
  };
}
