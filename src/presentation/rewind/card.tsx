// One slide of the recap as a card of its own: the client's dark ground tinted by the game the slide
// is about, that game's art behind it, the chapter's name over it, and what the slide says, laid
// out for a wide, tall or square card. The same card draws in the story, in the archive and,
// through the picture, in a saved file.
import type { AccountScope } from "@deck-shelves/api";
import type { CSSProperties } from "react";
import type { Personality } from "../../rewind/edition";
import { Backdrop, Emblem, GameArt, Shelved, useTone } from "./art";
import { ListFigure, PartOf, Stat } from "./charts";
import {
  type FigureView,
  numberText,
  partialText,
  periodText,
  summaryFigures,
  type Wording,
} from "./figures";
import { CHAPTER_MARKS, personalityMarks } from "./palette";
import {
  backdropOf,
  chapterGames,
  chapterText,
  earnedBy,
  fieldOf,
  keyGameOf,
  type Orientation,
  openerOf,
  partOf,
  posterGames,
  type Slide,
  slideFigures,
  topOf,
} from "./views";

type NumberFigure = Extract<FigureView, { kind: "number" }>;
type List = Extract<FigureView, { kind: "list" }>;

const isNumber = (f: FigureView): f is NumberFigure => f.kind === "number";
const isList = (f: FigureView): f is List => f.kind === "list";

const ON_SHELVES = 8;

function Opener({ w, slide }: { w: Wording; slide: Extract<Slide, { kind: "opener" }> }) {
  const { figures, persona } = openerOf(w, slide.chapter);
  const games = chapterGames(w, slide.chapter).slice(0, ON_SHELVES);
  return (
    <div className="ds-rewind-opener" data-rw-art={games.length ? "true" : undefined}>
      {games.length ? (
        <Shelved games={games} />
      ) : (
        <Emblem marks={CHAPTER_MARKS[slide.chapter]} className="ds-rewind-opener__emblem" />
      )}
      <div className="ds-rewind-opener__text">
        <p className="ds-rewind-opener__at">{chapterText(w, slide)}</p>
        <h2 className="ds-rewind-opener__title">{w.t(`rewind_ch_${slide.chapter}`)}</h2>
        {persona ? <p className="ds-rewind-opener__persona">{persona}</p> : null}
        <div className="ds-rewind-opener__figures">
          {figures.map((f, i) => (
            <Stat key={f.id} figure={f} lead={i === 0} />
          ))}
        </div>
      </div>
    </div>
  );
}

function TopGame({ w, slide }: { w: Wording; slide: Extract<Slide, { kind: "top" }> }) {
  const top = topOf(w, slide.card);
  if (!top) return null;
  return (
    <div className="ds-rewind-top">
      <GameArt appId={top.entry.appId} name={top.entry.name} look="tall" />
      <div className="ds-rewind-top__text">
        <p className="ds-rewind-top__place">
          <span className="ds-rewind-top__number">1</span>
          {w.t("rewind_top_game")}
        </p>
        <h2 className="ds-rewind-top__name">{top.entry.name}</h2>
        <div className="ds-rewind-top__figures">
          <Stat
            figure={{
              kind: "number",
              id: "launches",
              value: top.value,
              label: w.t("rewind_m_launches"),
            }}
            lead
          />
          {top.playtime ? (
            <Stat
              figure={{
                kind: "number",
                id: "playtime",
                value: top.playtime,
                label: w.t("rewind_m_playtime"),
              }}
            />
          ) : null}
        </div>
        {top.share ? <ShareBar w={w} share={top.share} /> : null}
      </div>
    </div>
  );
}

function ShareBar({ w, share }: { w: Wording; share: { text: string; value: number } }) {
  return (
    <p className="ds-rewind-share">
      <span className="ds-rewind-share__track" aria-hidden="true">
        <span className="ds-rewind-share__fill" style={{ width: `${share.value * 100}%` }} />
      </span>
      <span className="ds-rewind-share__text">
        {w.t("rewind_share_launches", { share: share.text })}
      </span>
    </p>
  );
}

// A lone count shows the part it is of its whole.
const lonePart = (w: Wording, numbers: readonly NumberFigure[], lists: readonly List[]) =>
  numbers.length === 1 && !lists.length && numbers[0] ? partOf(w, numbers[0]) : undefined;

function Figures({ w, figures }: { w: Wording; figures: readonly FigureView[] }) {
  const numbers = figures.filter(isNumber);
  const lists = figures.filter(isList);
  const part = lonePart(w, numbers, lists);
  return (
    <div className="ds-rewind-figs" data-rw-numbers={numbers.length} data-rw-lists={lists.length}>
      {numbers.length ? (
        <div className="ds-rewind-figs__numbers">
          {numbers.map((f, i) => (
            <Stat key={f.id} figure={f} lead={i === 0} />
          ))}
        </div>
      ) : null}
      {part ? <PartOf part={part} /> : null}
      {lists.map((f) => (
        <ListFigure key={f.id} figure={f} />
      ))}
    </div>
  );
}

function Persona({ w, p, main }: { w: Wording; p: Personality; main: boolean }) {
  return (
    <div className="ds-rewind-persona" data-rw-main={main ? "true" : undefined}>
      <p className="ds-rewind-persona__role">
        <Emblem marks={personalityMarks(p.id)} className="ds-rewind-persona__emblem" />
        {w.t(main ? "rewind_personality_main" : "rewind_personality_second")}
      </p>
      <h2 className="ds-rewind-persona__name">{w.t(`rewind_p_${p.id}`)}</h2>
      <p className="ds-rewind-persona__desc">{w.t(`rewind_p_${p.id}_desc`)}</p>
      <p className="ds-rewind-persona__evidence">
        <span className="ds-rewind-persona__gauge" aria-hidden="true">
          <span
            className="ds-rewind-persona__fill"
            style={{ width: `${Math.min(p.score, 2) * 50}%` }}
          />
        </span>
        {`${w.t("rewind_evidence", {
          value: numberText(w, p.value),
          threshold: numberText(w, p.threshold),
        })} · ${periodText(w)}`}
      </p>
    </div>
  );
}

function Dna({ w }: { w: Wording }) {
  const { main, second } = w.edition.personalities;
  const games = earnedBy(w).slice(0, ON_SHELVES);
  return (
    <div className="ds-rewind-dna" data-rw-art={games.length ? "true" : undefined}>
      {games.length ? <Shelved games={games} /> : null}
      <div className="ds-rewind-dna__text">
        {main ? <Persona w={w} p={main} main /> : null}
        {second ? <Persona w={w} p={second} main={false} /> : null}
      </div>
    </div>
  );
}

function Poster({ w }: { w: Wording }) {
  const figures = summaryFigures(w);
  const numbers = figures.filter(isNumber).filter((f) => f.id.startsWith("deck-shelves."));
  const [games, shelves] = [
    figures.find((f) => f.id.endsWith("launchesByGame")),
    figures.find((f) => f.id.endsWith("shelfUses")),
  ];
  const main = w.edition.personalities.main;
  return (
    <div className="ds-rewind-poster">
      <h2 className="ds-rewind-poster__title">{w.t("rewind_title", { year: w.edition.year })}</h2>
      <p className="ds-rewind-poster__period">{partialText(w) ?? periodText(w)}</p>
      <div className="ds-rewind-poster__collage">
        {posterGames(w, figures).map((e) => (
          <GameArt key={e.key} appId={e.appId} name={e.name} look="tall" />
        ))}
      </div>
      <div className="ds-rewind-poster__numbers">
        {numbers.map((f) => (
          <Stat key={f.id} figure={f} />
        ))}
      </div>
      {main ? <Persona w={w} p={main} main /> : null}
      <div className="ds-rewind-poster__lists">
        {[games, shelves].map((f) =>
          f?.kind === "list" ? <PosterList key={f.id} figure={f} /> : null,
        )}
      </div>
    </div>
  );
}

function PosterList({ figure }: { figure: List }) {
  return (
    <section className="ds-rewind-poster__list">
      <h3 className="ds-rewind-list__title">{figure.label}</h3>
      <ol>
        {figure.entries.map((e) => (
          <li key={e.key}>
            <span className="ds-rewind-poster__name">{e.name}</span>
            <span className="ds-rewind-poster__value">{e.value}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Body({ w, slide, scope }: { w: Wording; slide: Slide; scope?: AccountScope }) {
  if (slide.kind === "opener") return <Opener w={w} slide={slide} />;
  if (slide.kind === "top") return <TopGame w={w} slide={slide} />;
  if (slide.kind === "summary") return <Poster w={w} />;
  if (slide.card.id === "personality") return <Dna w={w} />;
  return <Figures w={w} figures={slideFigures(w, slide, scope)} />;
}

const kickerOf = (w: Wording, slide: Slide) =>
  slide.kind === "summary" ? w.t("rewind_summary") : w.t(`rewind_ch_${slide.chapter}`);

/** A slide drawn as a card. */
export function RewindCard(p: {
  w: Wording;
  slide: Slide;
  orientation: Orientation;
  scope?: AccountScope;
}) {
  const field = fieldOf(p.slide);
  const game = keyGameOf(p.w, p.slide);
  const tone = useTone(game?.appId);
  const backdrop = game ? backdropOf(p.slide) : undefined;
  return (
    <article
      className="ds-rewind-slide"
      data-rw-chapter={field}
      data-rw-kind={p.slide.kind === "card" ? p.slide.card.id : p.slide.kind}
      data-rw-orientation={p.orientation}
      style={tone ? ({ "--rw-tone": tone } as CSSProperties) : undefined}
    >
      {backdrop ? <Backdrop appId={game?.appId} full={backdrop === "full"} /> : null}
      <p className="ds-rewind-slide__kicker">
        <Emblem marks={CHAPTER_MARKS[field]} className="ds-rewind-slide__mark" />
        {kickerOf(p.w, p.slide)}
      </p>
      <div className="ds-rewind-slide__body">
        <Body w={p.w} slide={p.slide} scope={p.scope} />
      </div>
    </article>
  );
}
