// Where the recap is opened from: a row per edition in the Statistics tab, the newest one in the
// panel in its season, and a toast once for each new edition. Each plays the story over the screen
// the user is on, and a row's X opens the edition's archive. None of them shows without the Pages
// port, and the recap does not open while a game runs.
import { ShNavRow, ShTag } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import { inSeason } from "../../rewind/calendar";
import type { EditionEntry } from "../../rewind/rewind";
import { RewindIcon } from "../icons";
import { type PREVIEW, useDoc } from "../pages/page";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { rangeText } from "./figures";
import { heldOf, useLocale } from "./held";
import { RewindShelfArt } from "./notice";
import { openStory } from "./story";

type Doc = Record<string, unknown>;

async function play(screen: Screen, year?: number | typeof PREVIEW) {
  const held = await heldOf(screen.facade, year);
  if (held) openStory(screen, held);
  else toast(screen, "error", screen.texts.current()("rewind_failed"));
}

/** Plays a year's edition, the newest without one, or the preview; false when it could not. */
export function openRewind(screen: Screen, year?: number | typeof PREVIEW): boolean {
  if (!screen.edition.pages) return false;
  if (screen.facade.ports.environment?.device?.read().gameRunning === true) {
    toast(screen, "info", screen.texts.current()("rewind_game_running"));
    return false;
  }
  void play(screen, year);
  return true;
}

function useEditions(): readonly EditionEntry[] {
  const { facade } = useScreen();
  const [entries, setEntries] = useState<readonly EditionEntry[]>([]);
  useEffect(() => {
    let live = true;
    const read = () => void facade.rewind.editions().then((found) => live && setEntries(found));
    read();
    const stop = facade.rewind.subscribe(read);
    return () => {
      live = false;
      stop();
    };
  }, [facade]);
  return entries;
}

function EditionRow({ entry }: { entry: EditionEntry }) {
  const screen = useScreen();
  const t = useTexts();
  const locale = useLocale();
  const period = rangeText(t, locale, entry.period);
  return (
    <ShNavRow
      icon={<RewindIcon size={16} />}
      label={t("rewind_title", { year: entry.year })}
      description={entry.kind === "preview" ? `${period} · ${t("rewind_preview")}` : period}
      meta={entry.seen ? undefined : <ShTag tone="accent" label={t("settings_suggestions_new")} />}
      okLabel={t("rewind_play")}
      onActivate={() => openRewind(screen, entry.year)}
      secondaryLabel={t("rewind_archive")}
      onSecondary={() => screen.edition.pages?.open("rewind", String(entry.year))}
    />
  );
}

/** One row per edition held, newest first. */
export function RewindRows() {
  const screen = useScreen();
  const entries = useEditions();
  if (!screen.edition.pages) return null;
  return (
    <>
      {entries.map((entry) => (
        <EditionRow key={entry.year} entry={entry} />
      ))}
    </>
  );
}

const seasonal = (screen: Screen, doc: Doc | undefined) =>
  screen.edition.pages !== undefined &&
  doc?.rewindSeasonalEntry !== false &&
  inSeason(screen.facade.rewind.today());

/** The newest edition in the panel, from its release day to 6 January. */
export function RewindPanelRow() {
  const screen = useScreen();
  const doc = useDoc();
  const [newest] = useEditions();
  return newest && seasonal(screen, doc) ? <EditionRow entry={newest} /> : null;
}

async function tellNewest(screen: Screen) {
  const { facade } = screen;
  if (!seasonal(screen, facade.document.current() as Doc | undefined)) return;
  const [newest] = await facade.rewind.editions();
  if (!newest || newest.seen || !(await facade.rewind.toldOnce(newest))) return;
  const t = screen.texts.current();
  toast(screen, "rewind", t("rewind_ready_toast", { year: newest.year }), undefined, {
    onActivate: () => openRewind(screen, newest.year),
    picture: <RewindShelfArt />,
  });
}

/** Toasts once when a new edition is held, in its season. */
export function toastNewEditions(screen: Screen): () => void {
  const tell = () =>
    void tellNewest(screen).catch((error) =>
      screen.facade.logger.error("rewind: the toast was not shown", {
        error: String(error),
      }),
    );
  tell();
  return screen.facade.rewind.subscribe(tell);
}
