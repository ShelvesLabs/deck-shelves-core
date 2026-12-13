// The Share dialog: the items with what stays out of each, "Include game lists", the folder of the
// file, then "Copy code", "Save file" and "Cancel".
import { ShButton, ShButtonSet, ShModal, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import { CODE_LIMIT } from "../../sharing/code";
import type { ShareChoice, ShareDraftItem } from "../../sharing/package";
import { SHARE_ID } from "../../sharing/register";
import { copyText } from "../clipboard";
import { FolderRow, Lines, useBusy, useKeySet } from "../dialog-parts";
import { type HandlerEntry, inFolder } from "../files";
import { joinPath } from "../folders";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";

const SHARE_FILE = "deck-shelves-share.json";

/** Shares the chosen items, each switched on; without a choice, every item, each switched off. */
export function openShareDialog(screen: Screen, chosen?: readonly ShareChoice[]): void {
  inFolder(screen, (folder) =>
    screen.open((close) => <ShareDialog chosen={chosen} folder={folder} close={close} />),
  );
}

/** The Share entry of a row's menu. */
export const shareEntry = (screen: Screen, t: Translate, choice: ShareChoice) => ({
  id: "share",
  label: t("share_action"),
  onSelect: () => openShareDialog(screen, [choice]),
});

const keyOf = (c: ShareChoice) => `${c.kind}:${c.id}`;

// The targets of the alerts switched on: they go with them, switched on and locked.
function lockedBy(items: readonly ShareDraftItem[], on: ReadonlySet<string>): Set<string> {
  const targets = items.filter((item) => item.target && on.has(keyOf(item)));
  return new Set(targets.map((item) => keyOf(item.target as ShareChoice)));
}

function itemLines(t: Translate, item: ShareDraftItem, gameLists: boolean): string[] {
  const lines = item.leftOut.map((why) => t(`share_left_${why}`));
  if (gameLists && item.games > 0) lines.push(t("share_games_listed", { count: item.games }));
  return lines;
}

// The package of the chosen items, through the share export handler.
async function packageOf(screen: Screen, chosen: readonly ShareChoice[], gameLists: boolean) {
  const { registrations, sharing } = screen.facade;
  const handler = registrations.find<HandlerEntry>("exportHandler", SHARE_ID)?.descriptor;
  const out = await handler?.export?.(JSON.stringify(sharing.bundle(chosen, gameLists)));
  return typeof out === "string" ? out : undefined;
}

/** "Deck Shelves:" with the first item's title and "+N" for the others, then the code. */
export function clipboardText(t: Translate, titles: readonly string[], code: string): string {
  const more = titles.length > 1 ? ` +${titles.length - 1}` : "";
  return `${t("share_clipboard_title", { title: titles[0] ?? "" })}${more}\n${code}`;
}

async function codeOf(screen: Screen, picked: readonly ShareDraftItem[], gameLists: boolean) {
  const json = await packageOf(screen, picked, gameLists);
  return json ? screen.facade.sharing.encode(json) : undefined;
}

function told(screen: Screen, done: boolean, kind: "copy" | "export", success: string) {
  const t = screen.texts.current();
  toast(screen, done ? kind : "error", t(done ? success : "toast_failed_export"));
  return done;
}

// Copies the two lines; false, copying nothing, for a code too long for a chat.
async function copied(screen: Screen, picked: readonly ShareDraftItem[], gameLists: boolean) {
  const code = await codeOf(screen, picked, gameLists);
  if (code && code.length > CODE_LIMIT) return false;
  const t = screen.texts.current();
  const done =
    code !== undefined &&
    (await copyText(
      clipboardText(
        t,
        picked.map((i) => i.title),
        code,
      ),
    ));
  told(screen, done, "copy", "share_copied");
  return true;
}

async function saved(
  screen: Screen,
  picked: readonly ShareDraftItem[],
  gameLists: boolean,
  folder: string,
) {
  const json = await packageOf(screen, picked, gameLists);
  const path = joinPath(folder, SHARE_FILE);
  const done =
    json !== undefined &&
    (await screen.facade.files.writeText(path, JSON.stringify(JSON.parse(json), null, 2)));
  return told(screen, done, "export", "toast_exported_file");
}

function useShare(screen: Screen, picked: readonly ShareDraftItem[], gameLists: boolean) {
  const [tooLong, setTooLong] = useState(false);
  return {
    tooLong,
    copy: () => copied(screen, picked, gameLists).then((fits) => setTooLong(!fits)),
    save: (folder: string) => saved(screen, picked, gameLists, folder),
  };
}

function ShareButtons(p: {
  ready: boolean;
  onCopy: () => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTexts();
  return (
    <ShButtonSet fill>
      <ShButton shape="wide" variant="primary" disabled={!p.ready} onActivate={p.onCopy}>
        {t("share_copy_code")}
      </ShButton>
      <ShButton shape="wide" disabled={!p.ready} onActivate={p.onSave}>
        {t("share_save_file")}
      </ShButton>
      <ShButton shape="wide" onActivate={p.onCancel}>
        {t("cancel")}
      </ShButton>
    </ShButtonSet>
  );
}

function ShareDialog(p: { chosen?: readonly ShareChoice[]; folder: string; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const [gameLists, setGameLists] = useState(true);
  const items = screen.facade.sharing.draft(gameLists, p.chosen);
  const [on, toggle] = useKeySet(() => (p.chosen ? items.map(keyOf) : []));
  const [folder, setFolder] = useState(p.folder);
  const locked = lockedBy(items, on);
  const picked = items.filter((item) => on.has(keyOf(item)) || locked.has(keyOf(item)));
  const share = useShare(screen, picked, gameLists);
  const [, run] = useBusy();
  return (
    <ShModal
      title={t("share_title")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShareButtons
          ready={picked.length > 0}
          onCopy={() => run(share.copy)}
          onSave={() => run(() => share.save(folder).then((done) => done && p.close()))}
          onCancel={p.close}
        />
      }
    >
      {items.map((item) => (
        <ShToggleRow
          key={keyOf(item)}
          label={item.title || "—"}
          description={<Lines lines={itemLines(t, item, gameLists)} />}
          checked={on.has(keyOf(item)) || locked.has(keyOf(item))}
          disabled={locked.has(keyOf(item))}
          onChange={(checked) => toggle(keyOf(item), checked)}
        />
      ))}
      <ShToggleRow
        label={t("share_include_game_lists")}
        checked={gameLists}
        line="thick"
        onChange={setGameLists}
      />
      {share.tooLong ? <div className="ds-note">{t("share_too_long")}</div> : null}
      <FolderRow folder={folder} onChange={setFolder} />
    </ShModal>
  );
}
