// The rows' and cards' stylesheet, as text for the root that holds it. The measures and the corner
// come in as variables on each row; a theme that sets the same --ds-* names keeps winning. A font is
// set by its parts: a shorthand holding a variable is dropped whole when the variable falls back to a
// keyword such as inherit.
/** The room the rows keep at both sides of the Home, kept too by what lines up with them. */
export const ROW_INSET = "2.8vw";

export const shelfCss = `
.deck-shelves-root { background: transparent; }

.ds-shelf {
  position: relative;
  margin-bottom: 12px;
  overflow: hidden;
  scroll-margin-top: 60px;
  scroll-margin-bottom: 52px;
}
.ds-shelf[data-ds-compact="true"] { margin-bottom: -6px; }
.ds-shelf--dimmed { opacity: 0.45; transition: opacity 0.18s ease; }

.ds-shelf-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  padding: 0 ${ROW_INSET};
  color: var(--ds-native-heading-color, var(--sh-text));
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.5px;
  user-select: none;
  cursor: pointer;
}
button.ds-shelf-title {
  width: 100%;
  border: 0;
  background: none;
  font-family: inherit;
  text-align: inherit;
}
.ds-shelf-title[data-ds-title-position="center"] { justify-content: center; }
.ds-shelf-title[data-ds-title-position="right"] { justify-content: flex-end; }
.ds-shelf-title--locked { cursor: default; pointer-events: none; }

.ds-row-scroll {
  display: flex;
  flex-wrap: nowrap;
  gap: var(--ds-card-gap, 12px);
  overflow-x: auto;
  overflow-y: visible;
  padding: 16px 0 var(--ds-label-room, 60px) ${ROW_INSET};
  scrollbar-width: none;
}
.ds-row-scroll::-webkit-scrollbar { display: none; }
.ds-row-scroll--placeholder { overflow: hidden; padding-bottom: 24px; }
/* A card in the client's own look comes forward when focused; each card's own box gives it the
 * depth, seen from the card's middle, so it grows in place as the client's cards do. */
.ds-card-box { display: flex; flex-shrink: 0; align-self: flex-start; perspective: 300px; }
.ds-card-box:has(> .ds-card:focus, > .ds-card.sh-focus, > .ds-card:hover) { z-index: 12; }
.ds-row-end { min-width: ${ROW_INSET}; min-height: 1px; flex-shrink: 0; pointer-events: none; }

.ds-card,
.ds-card-slot,
.ds-placeholder-card {
  position: relative;
  flex-shrink: 0;
  width: var(--ds-card-w, 134px);
  height: var(--ds-card-h, 201px);
  border-radius: var(--ds-card-radius, var(--sh-corner, 0px));
}
.ds-card--featured,
.ds-card-slot--featured { width: var(--ds-feat-w, 430px); }
.ds-placeholder-card {
  background: linear-gradient(313deg, rgba(51, 51, 51, 0.45), rgba(85, 85, 85, 0.45));
}

.ds-card {
  padding: 0;
  margin: 0;
  overflow: visible;
  cursor: pointer;
  background: var(--ds-card-bg, rgba(50, 50, 55, 0.55));
  scroll-margin-top: 90px;
  scroll-margin-bottom: 52px;
  scroll-margin-inline-end: ${ROW_INSET};
  transition:
    filter 0.4s cubic-bezier(0, 0.73, 0.48, 1),
    box-shadow 0.4s cubic-bezier(0, 0.73, 0.48, 1),
    transform 0.4s cubic-bezier(0, 0.73, 0.48, 1);
}
.ds-card--end,
.ds-card--decoration { background: transparent; }
.ds-card:focus,
.ds-card.sh-focus,
.ds-card:hover {
  outline: none;
  transform: scale(1.025);
  box-shadow: rgba(0, 0, 0, 0.5) 0 16px 24px 0;
  z-index: 12;
}
.ds-card--no-shadow,
.ds-card--no-shadow:focus,
.ds-card--no-shadow.sh-focus,
.ds-card--no-shadow:hover,
.ds-card--no-shadow .ds-card-art,
.ds-card--shadow-on-focus,
.ds-card--shadow-on-focus .ds-card-art { box-shadow: none; }
.ds-card--shadow-on-focus:focus,
.ds-card--shadow-on-focus.sh-focus,
.ds-card--shadow-on-focus:hover { box-shadow: 0 8px 16px rgba(0, 0, 0, 0.5); }

.ds-card-frame { position: relative; height: var(--ds-card-art-h, 100%); border-radius: inherit; }
.ds-card-art {
  position: absolute;
  inset: 0;
  height: var(--ds-card-art-h, 100%);
  overflow: hidden;
  border-radius: inherit;
  background: var(--ds-card-bg, rgba(50, 50, 55, 0.55));
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.25);
  filter: brightness(var(--ds-card-dim, 0.9));
  transition: filter 0.4s cubic-bezier(0, 0.73, 0.48, 1);
}
.ds-card:focus .ds-card-art,
.ds-card.sh-focus .ds-card-art,
.ds-card:hover .ds-card-art { filter: brightness(1); z-index: 2; }
.ds-card--featured .ds-card-art { height: var(--ds-feat-art-h, 100%); }
.ds-card-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.ds-card-img[data-ds-loaded="true"] { opacity: 1; }
.ds-card-img--next { position: absolute; inset: 0; }
.ds-card--featured .ds-card-img { object-position: center top; }
.ds-card-shimmer {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  border-radius: inherit;
  background: linear-gradient(90deg, rgba(90, 90, 90, 0.18) 0%, rgba(160, 160, 160, 0.32) 50%, rgba(90, 90, 90, 0.18) 100%);
  background-size: 200% 100%;
  animation: ds-shelf-shimmer 2s ease-in-out 4 forwards;
}
@keyframes ds-shelf-shimmer {
  0% { background-position: 0% 0%; opacity: 0; }
  40% { opacity: 1; }
  100% { background-position: -200% 0%; opacity: 0; }
}
.ds-card--text .ds-card-art { background: var(--sh-page-bg, rgb(14, 20, 27)); }
.ds-card-text {
  position: absolute;
  inset: 10%;
  overflow: hidden;
  font-size: 16px;
  text-align: center;
  word-break: break-word;
}
.ds-card--featured .ds-card-text { font-size: 20px; }

/* Above the card's art and marks. */
.ds-new-badge-band {
  position: absolute;
  top: -2px;
  left: 0;
  right: 0;
  height: 24px;
  z-index: 1000;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  pointer-events: none;
}
.ds-new-badge {
  padding: 2px 12px;
  border-radius: var(--ds-new-badge-radius, var(--sh-corner, 0px));
  background: var(--ds-new-badge-bg, var(--sh-new-badge-bg, var(--sh-accent)));
  color: var(--ds-new-badge-color, var(--sh-text-on-accent, #fff));
  font-family: var(--sh-font, inherit);
  font-size: 10px;
  font-weight: 700;
  line-height: 20px;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  box-shadow: rgb(37, 53, 83) 0 1px 8px 0;
}

.ds-discount-badge { background: var(--ds-discount-badge-bg, #2a7f2a); }
.ds-new-badge.ds-new-badge--split { display: flex; padding: 0; letter-spacing: 0; overflow: hidden; }
.ds-new-badge--split > span { padding: 2px 6px; }
.ds-new-badge--split > .ds-new-badge__price { background: rgba(0, 0, 0, 0.3); }
.ds-badge-when-focused { display: none; }
.ds-card:focus .ds-badge-when-focused,
.ds-card.sh-focus .ds-badge-when-focused,
.ds-badge-lifted .ds-badge-when-focused { display: block; }
.ds-card:focus .ds-badge-when-focused ~ .ds-badge-when-resting,
.ds-card.sh-focus .ds-badge-when-focused ~ .ds-badge-when-resting,
.ds-badge-lifted .ds-badge-when-focused ~ .ds-badge-when-resting { display: none; }
/* Where the Home has a layer over the focus ring, the focused card's badge is drawn there. */
.ds-card[data-ds-badge-lifted="true"] > .ds-new-badge-band { visibility: hidden; }
.ds-badge-layer { position: absolute; inset: 0; pointer-events: none; }
/* The client's own badge rises toward the viewer as its card takes the focus, in the card's own
 * perspective; the lifted one does the same from the card's place at rest. */
.ds-badge-lifted { position: absolute; perspective: 300px; }
.ds-badge-lifted > .ds-new-badge-band { transition: transform 0.32s cubic-bezier(0, 0.73, 0.48, 1); }
.ds-badge-lifted[data-ds-badge-risen="true"] > .ds-new-badge-band { transform: translateZ(28px); }
/* The editor's preview is the row at a smaller scale: its badges shrink with its cards, and it keeps
 * only a gap at its sides, the dialog's own room being around it. */
.ds-editor-preview .ds-new-badge-band { transform: scale(var(--ds-card-scale, 1)); transform-origin: 50% 0; }
.ds-editor-preview .ds-shelf-title { padding-inline: var(--ds-card-gap, 12px); }
.ds-editor-preview .ds-row-scroll { padding-inline-start: var(--ds-card-gap, 12px); }
.ds-editor-preview .ds-row-end { min-width: var(--ds-card-gap, 12px); }

.ds-compat {
  position: absolute;
  right: calc(4px * var(--ds-card-scale, 1));
  bottom: calc(4px * var(--ds-card-scale, 1));
  z-index: 3;
  display: var(--ds-compat-display, flex);
  align-items: center;
  width: 40px;
  height: 20px;
  padding: 2px;
  border-radius: 20px;
  background: rgba(0, 0, 0, 0.7);
  pointer-events: none;
  opacity: 0;
  transform: scale(var(--ds-card-scale, 1));
  transform-origin: 100% 100%;
}
.ds-card:focus .ds-compat,
.ds-card.sh-focus .ds-compat,
.ds-card:hover .ds-compat {
  opacity: var(--ds-compat-opacity, 1);
  transition: opacity 0.6s cubic-bezier(0, 0.73, 0.48, 1);
}
.ds-compat svg { flex-shrink: 0; width: 20px; height: 20px; }
.ds-compat-device {
  display: inline-flex;
  color: var(--ds-compat-device, rgb(220, 222, 223));
  opacity: 0.84;
}
.ds-compat.ds-compat--client {
  width: auto;
  height: auto;
  padding: 0;
  background: none;
  color: var(--ds-compat-device, rgb(220, 222, 223));
}
.ds-compat-verdict { display: inline-flex; }
.ds-compat-verified .ds-compat-verdict { color: var(--ds-compat-verified, rgb(89, 191, 64)); }
.ds-compat-playable .ds-compat-verdict { color: var(--ds-compat-playable, rgb(255, 200, 44)); }
.ds-compat-unsupported .ds-compat-verdict { color: var(--ds-compat-unsupported, rgb(220, 222, 223)); }
.ds-compat--controller {
  width: 24px;
  justify-content: center;
  border-radius: 10px;
  background: var(--ds-compat-bg, rgb(14, 20, 27));
  color: var(--ds-compat-device, rgba(255, 255, 255, 0.84));
}

.ds-friend-avatars {
  --ds-friend-avatar-size: max(14px, calc(var(--ds-card-art-h, 201px) * 0.116));
  position: absolute;
  left: calc(100% - var(--ds-friend-avatar-size) - 2px);
  top: calc(100% - var(--ds-friend-avatar-size) * 0.26);
  z-index: 4;
  display: flex;
  gap: 3px;
  pointer-events: none;
}
.ds-friend-avatar {
  position: relative;
  width: var(--ds-friend-avatar-size);
  height: var(--ds-friend-avatar-size);
  flex-shrink: 0;
  box-shadow: 2px 2px 8px 1px rgba(0, 0, 0, 0.3);
}
.ds-friend-avatar-img { display: block; width: 100%; height: 100%; object-fit: cover; background: #1b2838; }
.ds-friend-avatar-status {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 9%;
  min-height: 2px;
  background: var(--ds-native-heading-color, var(--sh-ok));
}

.ds-card-label {
  position: absolute;
  top: var(--ds-card-art-h, 100%);
  left: 0;
  width: 100%;
  padding-top: 10px;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.ds-card-label[data-ds-align="center"] { align-items: center; }
.ds-card-label[data-ds-align="bottom"] { align-items: flex-end; }
.ds-card:focus .ds-card-label,
.ds-card.sh-focus .ds-card-label,
.ds-card:hover .ds-card-label { opacity: 1; }
.ds-shelf[data-ds-info-above="true"] .ds-card-label { display: none; }
.ds-card-label-text { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
.ds-card-icon { width: 20px; height: 20px; flex-shrink: 0; object-fit: contain; border-radius: 2px; }
.ds-card-label-name {
  width: 100%;
  color: var(--ds-native-heading-color, var(--sh-text));
  line-height: 1.2;
  font-weight: bold;
  white-space: nowrap;
}
.ds-card-label-name[data-ds-position="center"] { text-align: center; overflow: hidden; text-overflow: ellipsis; }
.ds-card-label-name[data-ds-position="right"] { text-align: right; overflow: hidden; text-overflow: ellipsis; }
.ds-card-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  opacity: 0.7;
  font-size: 0.75em;
  line-height: 1.3;
  font-weight: bold;
  text-transform: uppercase;
  white-space: nowrap;
}
.ds-card-label--compact .ds-card-status { display: none; }
.ds-card-status-why {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-card-tags {
  position: absolute;
  left: var(--sh-gap-xs);
  bottom: var(--sh-gap-xs);
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sh-gap-xs);
  /* The compatibility mark keeps the lower right. */
  max-width: 60%;
  pointer-events: none;
}
[data-ds-playtime-position="center"] .ds-card-status { justify-content: center; }
[data-ds-playtime-position="right"] .ds-card-status { justify-content: flex-end; }
.ds-card-status-icon { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; flex-shrink: 0; }
.ds-card-status-play { color: var(--ds-native-heading-color, var(--sh-ok)); }
.ds-card-status-friends {
  overflow: hidden;
  color: var(--ds-native-heading-color, var(--sh-ok));
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.5px;
  line-height: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-card-description {
  position: absolute;
  top: 100%;
  z-index: 5;
  width: min(calc(var(--ds-card-w, 134px) * 4 + var(--ds-card-gap, 12px) * 3), 72vw);
  margin-top: 2px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  font-size: calc(0.7em * var(--ds-desc-scale, 1));
  font-weight: normal;
  line-height: 1.2;
  text-overflow: ellipsis;
  text-transform: none;
  white-space: normal;
  pointer-events: none;
}
.ds-card-description[data-ds-position="left"] { left: 0; text-align: left; }
.ds-card-description[data-ds-position="center"] { left: 50%; transform: translateX(-50%); text-align: center; }
.ds-card-description[data-ds-position="right"] { right: 0; text-align: right; }

.ds-card-selection {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 4;
  height: var(--ds-card-art-h, 100%);
  border-radius: inherit;
  pointer-events: none;
}
.ds-card-selection--highlight { box-shadow: 0 0 0 2px var(--sh-ok); color: var(--sh-ok); }
.ds-card-selection--hidden { box-shadow: 0 0 0 2px var(--sh-danger); color: var(--sh-danger); }
.ds-card-selection--added { box-shadow: 0 0 0 2px var(--sh-info); color: var(--sh-info); }
.ds-card-selection--grabbed {
  box-shadow: 0 0 0 2px var(--sh-warning), 0 0 0 5px color-mix(in srgb, var(--sh-warning) 35%, transparent);
}
.ds-card-selection__shade { position: absolute; inset: 0; border-radius: inherit; background: rgba(0, 0, 0, 0.45); }
.ds-card-selection__icon { position: absolute; top: 4px; left: 4px; display: inline-flex; }

.ds-end-card-art,
.ds-decoration-art {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: 100%;
  color: rgba(255, 255, 255, 0.92);
}
.ds-end-card-art {
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  background: linear-gradient(313deg, rgba(51, 51, 51, 0.667), rgba(85, 85, 85, 0.667));
}
.ds-more-card-text { font-size: 16px; font-weight: 400; line-height: 1.35; text-align: center; white-space: pre-line; }
.ds-refresh-icon,
.ds-end-card-icon { display: inline-flex; }
.ds-refresh-spinning { animation: ds-refresh-spin 0.7s cubic-bezier(0.4, 0.05, 0.4, 1); }
@keyframes ds-refresh-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.ds-decoration-art { background: transparent; filter: none; box-shadow: none; }
.ds-decoration-art--filled {
  background: linear-gradient(313deg, rgba(51, 51, 51, 0.55), rgba(85, 85, 85, 0.55));
}
.ds-decoration-img { display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
.ds-decoration-img[data-ds-fit="cover"] { object-fit: cover; }
.ds-decoration-text {
  padding: 0 12px;
  font-family: var(--sh-font, inherit);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}

.ds-shelf-unavailable { padding: 10px 16px; opacity: 0.75; }
.ds-shelf-unavailable__title { margin-bottom: 4px; font-size: 14px; font-weight: 600; }
.ds-shelf-unavailable__text { font-size: 12px; }

.ds-shelf[data-ds-hero="true"] { overflow: visible; background: transparent; }
.ds-shelf[data-ds-full-page="true"] {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.ds-shelf[data-ds-full-page="true"] > .ds-row-scroll { margin-bottom: 48px; }
.ds-shelf > .ds-shelf-title, .ds-shelf > .ds-row-scroll { position: relative; z-index: 1; }

.ds-hero-box {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(-1 * var(--ds-hero-rise, 140px));
  bottom: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.5s cubic-bezier(0.17, 0.45, 0.14, 0.83);
  -webkit-mask-image: linear-gradient(
      to bottom,
      transparent 0,
      rgba(0, 0, 0, 0.01) calc(var(--ds-hero-fade) * 0.2),
      rgba(0, 0, 0, 0.085) calc(var(--ds-hero-fade) * 0.5),
      rgba(0, 0, 0, 0.4) calc(var(--ds-hero-fade) * 0.86),
      rgba(0, 0, 0, 0.7) calc(var(--ds-hero-fade) * 0.95),
      rgba(0, 0, 0, 0.92) var(--ds-hero-fade),
      #000 calc(var(--ds-hero-fade) + 40px)
    ),
    linear-gradient(
      to top,
      transparent calc(var(--ds-hero-fade) * 0.16),
      rgba(0, 0, 0, 0.45) calc(var(--ds-hero-fade) * 0.64),
      #000 var(--ds-hero-fade)
    );
  -webkit-mask-composite: source-in;
  mask-composite: intersect;
}
.ds-hero-box--first {
  -webkit-mask-image: linear-gradient(to top, transparent 16px, rgba(0, 0, 0, 0.45) 64px, #000 100px);
}
.ds-hero-box[data-ds-hero-shown="true"] { opacity: 1; }
.ds-backdrop {
  position: fixed;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.5s cubic-bezier(0.17, 0.45, 0.14, 0.83);
  -webkit-mask-image: linear-gradient(to top, rgba(0, 0, 0, 0.35) 0, #000 60%);
}
.ds-backdrop[data-ds-shown="true"] { opacity: 1; }
.ds-hero-fill { position: absolute; inset: 0; background: var(--sh-page-bg, #000); }
.ds-hero-art {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(1.03);
  transition:
    opacity 0.5s cubic-bezier(0.17, 0.45, 0.14, 0.83),
    transform 0.5s cubic-bezier(0.17, 0.45, 0.14, 0.83);
}
.ds-hero-art--front { opacity: 1; transform: scale(1); }
.ds-hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 18%;
  opacity: 0;
  transition: opacity 0.06s;
  animation: ds-hero-zoom 25s steps(125) infinite alternate;
}
.ds-hero-img[data-ds-loaded="true"] { opacity: 1; }
.deck-shelves-root[data-ds-idle="true"] .ds-hero-img { animation-play-state: paused; }
@keyframes ds-hero-zoom {
  from { scale: 1; }
  to { scale: 1.06; }
}

.ds-hero-label {
  position: absolute;
  left: 40px;
  bottom: 310px;
  z-index: 2;
  max-width: 100%;
  pointer-events: none;
  opacity: 0;
  transition:
    opacity 0.4s cubic-bezier(0.17, 0.45, 0.14, 0.83),
    left 0.2s ease;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.8);
}
.ds-hero-label[data-ds-placed="true"] { bottom: calc(var(--ds-card-h) + var(--ds-label-room) + 4px); }
.ds-hero-label[data-ds-shown="true"] { opacity: 1; }
.ds-hero-label__name {
  font-size: 22px;
  font-weight: 800;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-hero-label__status {
  margin-top: 2px;
  font-size: 14.67px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.5);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.ds-hero-column {
  position: absolute;
  left: 24px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.4s cubic-bezier(0.17, 0.45, 0.14, 0.83);
}
.ds-hero-column[data-ds-side="right"] { left: auto; right: 24px; align-items: flex-end; }
.ds-hero-column[data-ds-side="center"] { left: 50%; transform: translateX(-50%); align-items: center; }
.ds-hero-column[data-ds-shown="true"] { opacity: 1; }
.ds-hero-logo { display: flex; align-items: flex-end; max-width: 100%; }
.ds-hero-logo img {
  max-height: 100%;
  max-width: 100%;
  object-fit: contain;
  filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.6));
}
.ds-hero-description {
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.85);
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.8);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ds-hero-description[data-ds-position="center"] { text-align: center; }
.ds-hero-description[data-ds-position="right"] { text-align: right; }
`;
