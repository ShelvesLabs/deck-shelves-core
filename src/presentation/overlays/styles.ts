// The Home overlays' stylesheet, as text for the root that holds it: the search's field, the side
// menu's column and the screensaver's slides.
export const overlayCss = `
/* The layer over the shelf nav; the width the clean pill takes is set by the field. */
.ds-search-width { display: contents; }
.ds-search-overlay { z-index: 9999; }
.ds-search-pill .sh-overlay-search__box {
  top: 38%;
  width: var(--ds-search-ch);
  max-width: 70vw;
  transform: translate(-50%, -50%);
  color: white;
  font-size: clamp(20px, 3vw, 30px);
  font-weight: 700;
  letter-spacing: 0.3px;
  transition: width 140ms ease;
}
/* Over the library's field, focused or not: the field is the pill itself. */
.ds-search-pill .sh-search,
.ds-search-pill .sh-search:is(.sh-focus-within, :focus-within) {
  min-height: 0;
  padding: 0;
  border-radius: 0.5em;
  background: rgba(0, 0, 0, 0.55);
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.55), inset 0 0 0 1px rgba(255, 255, 255, 0.1);
}
.ds-search-pill .sh-search__icon { display: none; }
.ds-search-pill .sh-search .sh-search__input,
.ds-search-pill .sh-search:is(.sh-focus-within, :focus-within) .sh-search__input {
  height: auto;
  padding: 0.35em 0.9em;
  color: white;
  caret-color: white;
  font-size: inherit;
  text-align: center;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
}
.ds-search-pill .sh-search__input::placeholder { color: rgba(255, 255, 255, 0.55); }

.ds-sidenav {
  z-index: 9998;
  background: linear-gradient(to right, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0.55) 38%, rgba(0, 0, 0, 0) 62%);
  backdrop-filter: blur(6px);
}
.ds-sidenav .sh-side-nav__column {
  width: clamp(180px, 22vw, 280px);
  max-height: 78vh;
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
