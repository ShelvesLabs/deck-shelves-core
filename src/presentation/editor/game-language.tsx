// The fields of a game language condition: the language, the client's own first, a switch for
// each kind of support, how they join, and a note on what is not known yet.
import { type ShChoiceOption, ShDropdownRow, ShToggleRow } from "@shelveslabs/ui";
import type { Condition } from "../../conditions";
import { LANGUAGE_KINDS, type LanguageNote, languageNotes } from "../../editor/conditions";
import { GAME_LANGUAGES } from "../../providers/game";
import { CURRENT_LANGUAGE } from "../../shelves/client-language";
import { useReading, useScreen } from "../screen";
import type { Translate } from "../texts";
import { Hint, withUnavailable } from "./fields";

type Doc = Record<string, unknown>;

const NOTE_TEXTS: Readonly<Record<LanguageNote, string>> = {
  unavailable: "filter_game_language_note_unavailable",
  offline: "filter_game_language_note_offline",
  asking: "filter_game_language_note_asking",
  unanswered: "filter_game_language_note_unanswered",
  negated: "filter_game_language_note_negated",
};

function namesIn(language: string): Intl.DisplayNames | undefined {
  try {
    return new Intl.DisplayNames([language], { type: "language", languageDisplay: "standard" });
  } catch {
    return undefined;
  }
}

// A language by its name in the user's own, the variant told apart; by its tag where the platform
// has no name for it.
function namer(language: string): (tag: string) => string {
  const names = namesIn(language);
  return (tag) => {
    try {
      const name = names?.of(tag) ?? tag;
      return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
    } catch {
      return tag;
    }
  };
}

/** The language list: the client's own first, then the platform's languages and the store's
 *  others, each part by name; a stored language none of them names is kept as unavailable. */
export function languageChoices(
  t: Translate,
  language: string,
  client: string | undefined,
  stored: string,
): ShChoiceOption<string>[] {
  const name = namer(language);
  const byName = (tags: readonly string[]) =>
    tags
      .map((tag) => ({ value: tag, label: name(tag) }))
      .sort((a, b) => a.label.localeCompare(b.label, language));
  const current = client
    ? t("filter_game_language_current", { language: name(client) })
    : t("filter_game_language_current_unknown");
  const listed = [
    { value: CURRENT_LANGUAGE, label: current },
    ...byName(GAME_LANGUAGES.platform),
    ...byName(GAME_LANGUAGES.store),
  ];
  return withUnavailable(t, listed, [stored]);
}

function Notes(p: { t: Translate; condition: Condition; onlineFeaturesOn: boolean }) {
  const { languages } = useScreen().facade;
  const pending = useReading(languages.pending);
  const unanswered = useReading(languages.unanswered);
  const state = {
    available: languages.available,
    onlineFeaturesOn: p.onlineFeaturesOn,
    pending,
    unanswered,
  };
  return (
    <>
      {languageNotes(p.condition, state).map((note) => (
        <Hint key={note}>{p.t(NOTE_TEXTS[note], { count: pending || unanswered })}</Hint>
      ))}
    </>
  );
}

export function GameLanguageFields(p: {
  t: Translate;
  language: string;
  onlineFeaturesOn: boolean;
  condition: Condition;
  o: Doc;
  patch(options: Doc): void;
}) {
  const { t, o, patch } = p;
  const client = useReading(useScreen().facade.languages.client);
  const stored = String(o.language ?? "");
  const asksForOne = stored === CURRENT_LANGUAGE && client === undefined;
  return (
    <>
      <ShDropdownRow
        label={t("filter_game_language_language")}
        description={asksForOne ? t("filter_game_language_pick") : undefined}
        menuTitle={t("filter_game_language_language")}
        options={languageChoices(t, p.language, client, stored)}
        value={stored}
        line="none"
        onChange={(language) => patch({ language })}
      />
      {LANGUAGE_KINDS.map((kind) => (
        <ShToggleRow
          key={kind}
          label={t(`filter_game_language_${kind}`)}
          checked={o[kind] === true}
          line="none"
          onChange={(on) => patch({ [kind]: on ? true : undefined })}
        />
      ))}
      <ShDropdownRow
        label={t("filter_match_label")}
        menuTitle={t("filter_match_label")}
        options={[
          { value: "any", label: t("filter_game_language_any") },
          { value: "all", label: t("filter_game_language_all") },
        ]}
        value={o.match === "all" ? "all" : "any"}
        line="none"
        onChange={(match) => patch({ match })}
      />
      <Notes t={t} condition={p.condition} onlineFeaturesOn={p.onlineFeaturesOn} />
    </>
  );
}
