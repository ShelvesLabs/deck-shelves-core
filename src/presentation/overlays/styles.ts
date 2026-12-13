// The Home overlays' stylesheet, as text for the root that holds it: the search's field, the side
// menu's column and the screensaver's slides.
export const overlayCss = `
.ds-search-overlay {
  position: fixed;
  top: 38%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 9999;
  display: inline-flex;
  pointer-events: auto;
}
.ds-search-pill {
  max-width: 70vw;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: clamp(20px, 3vw, 30px);
  font-weight: 700;
  letter-spacing: 0.3px;
  transition: width 140ms ease;
}
/* Over the library's field, focused or not: the field is the pill itself. */
.ds-search-pill .sh-input,
.ds-search-pill .sh-input:is(.sh-focus-within, :focus-within) {
  width: 100%;
  padding: 0;
  margin: 0;
  background: transparent;
  border: none;
  box-shadow: none;
}
.ds-search-pill .sh-input .sh-input__field,
.ds-search-pill .sh-input:is(.sh-focus-within, :focus-within) .sh-input__field {
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0.35em 0.9em;
  border: none;
  outline: none;
  border-radius: 0.5em;
  background: rgba(0, 0, 0, 0.55);
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.1);
  color: white;
  caret-color: white;
  font: inherit;
  text-align: center;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
}
.ds-search-pill .sh-input .sh-input__field::placeholder { color: rgba(255, 255, 255, 0.55); }

.ds-sidenav {
  position: fixed;
  inset: 0;
  z-index: 9998;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  background: linear-gradient(to right, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0.55) 38%, rgba(0, 0, 0, 0) 62%);
  backdrop-filter: blur(6px);
}
.ds-sidenav__column {
  width: clamp(180px, 22vw, 280px);
  max-height: 78vh;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 0.2rem 0;
}
.ds-sidenav-row {
  padding: 10px calc(12px + 1.4vw);
  color: rgb(184, 188, 191);
  border-left: 2px solid transparent;
  cursor: pointer;
}
.ds-sidenav .ds-sidenav-row:is(.sh-focus, .gpfocus, :focus-visible) {
  color: white;
  border-left-color: var(--ds-accent);
  background: linear-gradient(90deg, color-mix(in srgb, var(--ds-accent) 40%, transparent) 0%, transparent 100%);
  outline: none;
  box-shadow: none;
}
.ds-sidenav-row[aria-disabled="true"] { opacity: 0.45; cursor: default; }
.ds-sidenav-row__content {
  display: flex;
  align-items: center;
  gap: 0.5em;
  min-width: 0;
}
.ds-sidenav .ds-sidenav-row:is(.sh-focus, .gpfocus, :focus-visible) .ds-sidenav-row__content {
  transform: scale(1.1);
  transform-origin: 12% 50%;
}
.ds-sidenav-row__icon { display: inline-flex; }
.ds-sidenav-row__label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-sidenav-row[data-ds-current="true"] .ds-sidenav-row__label {
  font-weight: 700;
  color: white;
}
.ds-sidenav__header {
  padding: 10px 14px 4px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.55;
}
.ds-sidenav__hint {
  padding: 8px 14px;
  font-style: italic;
  opacity: 0.55;
}

.ds-screensaver {
  position: fixed;
  inset: 0;
  z-index: 999999;
  overflow: hidden;
  background: #000;
}
.ds-screensaver__slide {
  position: absolute;
  inset: 0;
  animation: ds-screensaver-fade 900ms ease-in-out;
}
.ds-screensaver__art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ds-screensaver__logo {
  position: absolute;
  display: flex;
  flex-direction: column;
}
.ds-screensaver__logo-img {
  display: block;
  object-fit: contain;
  filter: drop-shadow(0 2px 10px rgba(0, 0, 0, 0.6));
}
.ds-screensaver__description {
  max-width: min(60vw, 700px);
  font-size: 1.15em;
  line-height: 1.35;
  color: rgba(255, 255, 255, 0.85);
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.7);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  text-overflow: ellipsis;
}
@keyframes ds-screensaver-fade { from { opacity: 0; } to { opacity: 1; } }
`;
