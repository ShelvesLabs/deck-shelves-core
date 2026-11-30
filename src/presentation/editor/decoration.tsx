// The Decoration tab: the shelf's decoration cards in one line, one of them open with its mode,
// text or image, size, link, shadow and hero art, and the button that adds one.
import {
  ShArtBox,
  ShButton,
  ShButtonSet,
  ShDropdownRow,
  ShFocusable,
  ShTextField,
  ShToggleRow,
} from "@shelveshub/ui";
import { useId, useState } from "react";
import {
  type DecorationMode,
  hasContent,
  IMAGE_EXTENSIONS,
  linkUrl,
  MAX_TEXT,
  modeOf,
  withLinkUrl,
  withMode,
} from "../../editor/decorations";
import type { DecorationDraft } from "../../editor/shelf-draft";
import { useImage, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { Hint } from "./fields";

function ImageBox(p: { src: string | undefined; empty: string; size: number }) {
  return <ShArtBox src={useImage(p.src)} title={p.empty} ratio="square" width={p.size} />;
}

function Closed(p: { card: DecorationDraft; at: number; open: () => void; t: Translate }) {
  const { card, t } = p;
  const linked = !!(card.link && (card.link.type === "url" ? card.link.value : ""));
  const textOnly = !!card.text && !card.image;
  return (
    <ShFocusable className="ds-deco-card" onActivate={p.open} okLabel={t("decoration_card_select")}>
      <div className="ds-deco-card__head">
        <span>{`${t("decoration_card_label")} #${p.at + 1}`}</span>
        {card.size === "featured" ? (
          <span className="ds-deco-card__featured">{t("decoration_size_featured")}</span>
        ) : null}
      </div>
      {textOnly ? (
        <div className="ds-deco-card__text">“{card.text}”</div>
      ) : (
        <ImageBox src={card.image} empty={t("decoration_image_preview_empty")} size={140} />
      )}
      <div className="ds-deco-card__marks">
        {linked ? <span>🔗</span> : null}
        {card.heroImage ? <span>🎨</span> : null}
        {card.placeholder ? <span>▢</span> : null}
      </div>
    </ShFocusable>
  );
}

/** A picked image: its path or the hint, the browse button while the place has a picker, and the
 *  image itself. */
function ImagePick(p: {
  value: string | undefined;
  hint: string;
  empty: string;
  onPick: (path: string) => void;
}) {
  const { facade } = useScreen();
  const t = useTexts();
  const [picking, setPicking] = useState(false);
  const picker = facade.ports.filePicker;
  const browse = async () => {
    if (!picker) return;
    setPicking(true);
    try {
      const start = await facade.images.folder();
      const path = await picker.pickFile({ start, extensions: IMAGE_EXTENSIONS });
      if (path) p.onPick(path);
    } finally {
      setPicking(false);
    }
  };
  return (
    <>
      <div className="ds-deco-pick">
        <span className="ds-deco-pick__path">{p.value ? p.value : p.hint}</span>
        {picker ? (
          <ShButton busy={picking ? t("working") : undefined} onActivate={() => void browse()}>
            {t("decoration_image_browse")}
          </ShButton>
        ) : null}
      </div>
      <ImageBox src={p.value} empty={p.empty} size={80} />
    </>
  );
}

function Open(p: {
  card: DecorationDraft;
  at: number;
  change: (next: DecorationDraft) => void;
  remove: () => void;
  done: () => void;
  t: Translate;
}) {
  const { card, t } = p;
  const textId = useId();
  const linkId = useId();
  const mode = modeOf(card);
  const content = hasContent(card);
  const url = linkUrl(card);
  const set = (patch: Partial<DecorationDraft>) => p.change({ ...card, ...patch });
  return (
    <ShFocusable className="ds-deco-card ds-deco-card--open" flow="vertical" onCancel={p.done}>
      <div className="ds-deco-card__head">
        <span>{`${t("decoration_card_label")} #${p.at + 1}`}</span>
      </div>
      <ShDropdownRow<DecorationMode>
        label={t("decoration_mode")}
        menuTitle={t("decoration_mode")}
        options={[
          { value: "none", label: t("decoration_mode_none") },
          { value: "text", label: t("decoration_mode_text") },
          { value: "image", label: t("decoration_mode_image") },
        ]}
        value={mode}
        onChange={(next) => p.change(withMode(card, next))}
      />
      {mode === "text" ? (
        <ShTextField
          id={textId}
          label={t("decoration_text")}
          value={card.text ?? ""}
          onChange={(text) => set({ text: text.slice(0, MAX_TEXT) })}
        />
      ) : null}
      {mode === "image" ? (
        <ImagePick
          value={card.image}
          hint={t("decoration_image_pick_hint")}
          empty={t("decoration_image_preview_empty")}
          onPick={(image) => set({ image })}
        />
      ) : null}
      <ShDropdownRow<"normal" | "featured">
        label={t("decoration_size")}
        menuTitle={t("decoration_size")}
        options={[
          { value: "normal", label: t("decoration_size_normal") },
          { value: "featured", label: t("decoration_size_featured") },
        ]}
        value={card.size ?? "normal"}
        onChange={(size) => set({ size })}
      />
      <ShToggleRow
        label={t("decoration_placeholder")}
        checked={card.placeholder === true}
        onChange={(placeholder) => set({ placeholder })}
      />
      {content ? (
        <ShTextField
          id={linkId}
          label={t("decoration_link_url")}
          value={url}
          onChange={(next) => p.change(withLinkUrl(card, next))}
        />
      ) : null}
      {content && url ? (
        <ShDropdownRow<"never" | "onFocus" | "always">
          label={t("decoration_shadow_mode")}
          menuTitle={t("decoration_shadow_mode")}
          options={[
            { value: "never", label: t("decoration_shadow_never") },
            { value: "onFocus", label: t("decoration_shadow_on_focus") },
            { value: "always", label: t("decoration_shadow_always") },
          ]}
          value={card.shadowMode ?? "never"}
          onChange={(shadow) => set({ shadowMode: shadow === "never" ? undefined : shadow })}
        />
      ) : null}
      {content ? (
        <>
          <ShToggleRow
            label={t("decoration_hero_enable")}
            checked={typeof card.heroImage === "string"}
            onChange={(on) => set({ heroImage: on ? (card.heroImage ?? "") : undefined })}
          />
          {typeof card.heroImage === "string" ? (
            <ImagePick
              value={card.heroImage}
              hint={t("decoration_hero_pick_hint")}
              empty={t("decoration_hero_preview_empty")}
              onPick={(heroImage) => set({ heroImage })}
            />
          ) : null}
        </>
      ) : null}
      <ShButtonSet fill>
        <ShButton onActivate={p.done}>{t("decoration_card_done")}</ShButton>
        <ShButton onActivate={p.remove}>{t("remove")}</ShButton>
      </ShButtonSet>
    </ShFocusable>
  );
}

export function DecorationTab(p: {
  cards: readonly DecorationDraft[];
  onCards: (next: DecorationDraft[]) => void;
  /** Adds a card at the preview's focused place, and what else the first card brings. */
  onAdd: () => void;
}) {
  const t = useTexts();
  const [open, setOpen] = useState<number | null>(null);
  const change = (at: number, next: DecorationDraft) =>
    p.onCards(p.cards.map((c, i) => (i === at ? next : c)));
  const remove = (at: number) => {
    p.onCards(p.cards.filter((_, i) => i !== at));
    if (open === at) setOpen(null);
    else if (open !== null && open > at) setOpen(open - 1);
  };
  const add = () => {
    p.onAdd();
    setOpen(p.cards.length);
  };
  return (
    <div className="ds-deco">
      <Hint>{t("decoration_intro")}</Hint>
      <ShFocusable flow="horizontal" className="ds-deco-line">
        {p.cards.map((card, at) =>
          open === at ? (
            <Open
              // biome-ignore lint/suspicious/noArrayIndexKey: cards have no id; the place is the key
              key={at}
              card={card}
              at={at}
              change={(next) => change(at, next)}
              remove={() => remove(at)}
              done={() => setOpen(null)}
              t={t}
            />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: cards have no id; the place is the key
            <Closed key={at} card={card} at={at} open={() => setOpen(at)} t={t} />
          ),
        )}
        <ShFocusable
          className="ds-deco-add"
          onActivate={add}
          okLabel={t("decoration_add")}
          aria-label={t("decoration_add")}
        >
          +
        </ShFocusable>
      </ShFocusable>
    </div>
  );
}
