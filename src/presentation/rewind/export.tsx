// Saving a card or the summary as a picture: the shape, first the one of the card's layout, whether
// names show, and a preview that is the picture itself, drawn on the canvas the file is read from,
// the games' art added as it loads. The preview takes the room the dialog has left under its
// controls, so the whole picture and the buttons show at once.
import type { AccountScope } from "@deck-shelves/api";
import { ShButton, ShButtonSet, ShModal, ShSegmented, ShToggleRow } from "@shelveslabs/ui";
import { ShPicturePreview } from "@shelveslabs/ui/slides";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { PICTURE_FORMATS, type PictureFormat, pictureName } from "../../rewind/pictures";
import { copyImage } from "../clipboard";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { addressesOf, useTone } from "./art";
import type { Wording } from "./figures";
import { artKey, loadPictures, type Pictures, paintPicture, pngOf } from "./paint";
import { type Op, type PicturePlan, picturePlan } from "./picture";
import { pictureContent } from "./pictured";
import { firstLoaded } from "./tone";
import { keyGameOf, type Orientation, type Slide, slideName } from "./views";

type What = "card" | "summary";

export interface ExportAsked {
  readonly w: Wording;
  readonly slide: Slide;
  readonly scope: AccountScope;
  readonly orientation: Orientation;
}

const FORMATS = Object.keys(PICTURE_FORMATS) as PictureFormat[];
const FORMAT_OF: Readonly<Record<Orientation, PictureFormat>> = {
  horizontal: "wide",
  vertical: "story",
  square: "square",
};

const SUMMARY: Slide = { kind: "summary" };

const slideOf = (asked: ExportAsked, what: What) => (what === "card" ? asked.slide : SUMMARY);

interface Asked {
  readonly what: What;
  readonly hideNames: boolean;
  readonly format: PictureFormat;
  readonly tone?: string;
}

const planOf = (asked: ExportAsked, a: Asked) =>
  picturePlan(
    {
      ...pictureContent(asked.w, slideOf(asked, a.what), a.hideNames, asked.scope),
      ...(a.tone && { tone: a.tone }),
    },
    a.format,
  );

// The address of each art place's picture, as the Library port gives it.
async function sourcesOf(screen: Screen, plan: PicturePlan) {
  const places = plan.ops.filter(
    (op): op is Extract<Op, { kind: "art" }> => op.kind === "art" && op.appId !== undefined,
  );
  const found = await Promise.all(
    places.map(async (op) => {
      const art = await screen.facade.art.ask(op.appId as number);
      const src = await firstLoaded(addressesOf(art, op.look));
      return src ? ([artKey(op), src] as const) : undefined;
    }),
  );
  return new Map(found.filter((entry) => entry !== undefined));
}

// The art of the plan's games, loaded once per plan.
function usePictures(plan: PicturePlan): Pictures {
  const screen = useScreen();
  const [pictures, setPictures] = useState<Pictures>(new Map());
  useEffect(() => {
    let stop = () => {};
    let live = true;
    void sourcesOf(screen, plan).then((sources) => {
      if (live) stop = loadPictures(sources, setPictures);
    });
    return () => {
      live = false;
      stop();
    };
  }, [screen, plan]);
  return pictures;
}

function nameOf(asked: ExportAsked, what: What) {
  const { w, slide } = asked;
  return pictureName(w.edition.year, what === "card" ? slideName(w, slide) : w.t("rewind_summary"));
}

async function save(screen: Screen, canvas: HTMLCanvasElement | null, name: string) {
  const t = screen.texts.current();
  const png = canvas ? pngOf(canvas) : "";
  const saved = png ? await screen.facade.rewind.pictures.save(name, png) : undefined;
  toast(
    screen,
    saved ? "export" : "error",
    saved ? t("rewind_saved", { name: saved }) : t("rewind_failed"),
  );
  return saved !== undefined;
}

async function copy(screen: Screen, canvas: HTMLCanvasElement | null) {
  const t = screen.texts.current();
  const copied = canvas ? await copyImage(canvas) : false;
  toast(screen, copied ? "export" : "error", t(copied ? "rewind_copied" : "rewind_copy_failed"));
}

function ExportDialog(p: { asked: ExportAsked; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const onCard = p.asked.slide.kind !== "summary";
  const [what, setWhat] = useState<What>(onCard ? "card" : "summary");
  const [format, setFormat] = useState<PictureFormat>(FORMAT_OF[p.asked.orientation]);
  const [hideNames, setHideNames] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = PICTURE_FORMATS[format];
  const tone = useTone(keyGameOf(p.asked.w, slideOf(p.asked, what))?.appId);
  const plan = useMemo(
    () => planOf(p.asked, { what, hideNames, format, tone }),
    [p.asked, what, hideNames, format, tone],
  );
  const pictures = usePictures(plan);
  useEffect(() => {
    if (canvas.current) paintPicture(canvas.current, plan, pictures);
  }, [plan, pictures]);
  const confirm = () =>
    void save(screen, canvas.current, nameOf(p.asked, what)).then((ok) => ok && p.close());
  return (
    <ShModal
      title={t("rewind_export")}
      onCancel={p.close}
      onConfirm={confirm}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" variant="primary" onActivate={confirm}>
            {t("save")}
          </ShButton>
          <ShButton shape="wide" onActivate={() => void copy(screen, canvas.current)}>
            {t("rewind_copy_image")}
          </ShButton>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
        </ShButtonSet>
      }
    >
      {onCard ? (
        <ShSegmented
          ariaLabel={t("rewind_export_what")}
          value={what}
          onChange={setWhat}
          options={[
            { value: "card", label: t("rewind_export_card") },
            { value: "summary", label: t("rewind_export_summary") },
          ]}
        />
      ) : null}
      <ShSegmented
        ariaLabel={t("rewind_format")}
        value={format}
        onChange={setFormat}
        options={FORMATS.map((f) => ({ value: f, label: PICTURE_FORMATS[f].ratio }))}
      />
      <ShToggleRow label={t("rewind_hide_names")} checked={hideNames} onChange={setHideNames} />
      <div
        className="ds-rewind-export__preview"
        style={{ "--ds-export-ratio": `${size.width} / ${size.height}` } as CSSProperties}
      >
        <ShPicturePreview
          width={size.width}
          height={size.height}
          label={t("rewind_picture", { ratio: size.ratio })}
        >
          <canvas ref={canvas} />
        </ShPicturePreview>
      </div>
    </ShModal>
  );
}

/** Opens the picture export of the card shown, or of the summary on its own card. */
export function openExport(screen: Screen, asked: ExportAsked): void {
  screen.open((close) => <ExportDialog asked={asked} close={close} />);
}
