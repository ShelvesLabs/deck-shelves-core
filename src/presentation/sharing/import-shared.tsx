// The "Import shared" dialog: a code or the two copied lines pasted in, or a JSON file chosen,
// read before the preview, with the reason when it is no share this version reads.
import { ShModal, ShTextField } from "@shelveslabs/ui";
import { useEffect, useId, useState } from "react";
import { Browse, DialogButtons, useBusy } from "../dialog-parts";
import { pickFile } from "../file-picker";
import { type HandlerEntry, inFolder } from "../files";
import { openSnapshotPreview } from "../import-preview";
import { SHARE_ID } from "../../sharing/register";
import { type Screen, useScreen, useTexts } from "../screen";

/** Reads a share through the import handler and previews what it gives, as the Shelves toolbar's
 *  import type does. */
export async function importShared(screen: Screen): Promise<void> {
  const handler = screen.facade.registrations.find<HandlerEntry>("importHandler", SHARE_ID);
  const text = handler ? await askSharedText(screen) : undefined;
  if (!handler || text === undefined) return;
  const found = await screen.facade.files.previewThrough(handler.descriptor, text);
  openSnapshotPreview(screen, screen.texts.current()("share_import_title"), found);
}

/** The text the user gives, once it reads as a share; none when the dialog closes without it. */
export function askSharedText(screen: Screen): Promise<string | undefined> {
  return new Promise((resolve) => {
    inFolder(screen, (folder) =>
      screen.open((close) => <ImportSharedDialog folder={folder} close={close} done={resolve} />),
    );
  });
}

function ImportSharedDialog(p: {
  folder: string;
  close: () => void;
  done: (text?: string) => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const id = useId();
  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<string>();
  const [busy, run] = useBusy();
  // Closed any way but by a read, the import answers nothing.
  useEffect(() => () => p.done(undefined), [p.done]);
  const read = (value: string) =>
    run(async () => {
      const why = await screen.facade.sharing.refusal(value);
      if (why) return setRefusal(why);
      p.done(value);
      p.close();
    });
  const fromFile = (path: string) =>
    void screen.facade.files.readText(path).then((content) => {
      if (content === undefined) setRefusal("not_share");
      else read(content);
    });
  const label = t("share_read");
  return (
    <ShModal
      title={t("share_import_title")}
      onCancel={p.close}
      onConfirm={() => read(text)}
      confirmHint={label}
      closeModal={p.close}
      actions={
        <DialogButtons
          cancel={t("cancel")}
          confirm={busy ? `${label}…` : label}
          onCancel={p.close}
          onConfirm={() => read(text)}
        />
      }
    >
      <ShTextField
        id={id}
        label={t("share_import_field")}
        description={refusal ? t(`share_error_${refusal}`) : t("share_import_hint")}
        value={text}
        onChange={(value) => {
          setText(value);
          setRefusal(undefined);
        }}
        autoFocus
      />
      <Browse
        label={t("share_choose_file")}
        pick={() => pickFile(screen, { start: p.folder, extensions: ["json"] })}
        done={fromFile}
      />
    </ShModal>
  );
}
