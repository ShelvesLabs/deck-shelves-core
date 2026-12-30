// The core's own stylesheet, as text for the root that holds it: its names over the library's
// tokens, and the few pieces of its screens the library does not draw.
import { rewindCss } from "./rewind/style";

export const themeCss = `
/* Under :where(:root), with zero specificity, so a theme that already sets --ds-* on :root keeps
 * winning for the plugin's own rules. */
:where(:root) {
  --ds-surface: var(--sh-surface);
  --ds-surface-hi: var(--sh-surface-hi);
  --ds-surface-row: var(--sh-surface-row);
  --ds-page-bg: var(--sh-page-bg);
  --ds-border: var(--sh-border);
  --ds-border-strong: var(--sh-border-strong);
  --ds-text: var(--sh-text);
  --ds-text-dim: var(--sh-text-dim);
  --ds-text-faint: var(--sh-text-faint);
  --ds-link: var(--sh-link);
  --ds-accent: var(--sh-accent);
  --ds-accent-soft: var(--sh-accent-soft);
  --ds-danger: var(--sh-danger);
  --ds-danger-soft: var(--sh-danger-soft);
  --ds-warn: var(--sh-warning);
  /* Second spelling read by some plugin rules, always with their own fallback. */
  --ds-warning: var(--sh-warning);

  /* Callouts: note, tip and caution are the info, ok and warning tones. */
  --ds-callout-note: var(--sh-info);
  --ds-callout-note-soft: var(--sh-info-soft);
  --ds-callout-tip: var(--sh-ok);
  --ds-callout-tip-soft: var(--sh-ok-soft);
  --ds-callout-caution: var(--sh-warning);
  --ds-callout-caution-soft: var(--sh-warning-soft);

  --ds-radius-sm: var(--sh-radius-sm);
  --ds-radius-md: var(--sh-radius-md);
  --ds-radius-lg: var(--sh-radius-lg);
  --ds-gap-xs: var(--sh-gap-xs);
  --ds-gap-sm: var(--sh-gap-sm);
  --ds-gap-md: var(--sh-gap-md);
  --ds-gap-lg: var(--sh-gap-lg);
}

/* Only the plugin's own switches take its gradient; others keep the accent. The selector is the
 * plugin id the core passes to ShProvider, which the library writes to data-sh-plugin. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) {
  --sh-switch-on: var(--ds-accent-gradient, var(--sh-accent));
}

/* The panel's own pieces: a list row's name with its marks, a note with an icon, the footer. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-nameplate {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-nameplate--hidden {
  opacity: 0.55;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-nameplate__mark {
  display: inline-flex;
  flex: 0 0 auto;
  opacity: 0.75;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-nameplate__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-nameplate__summary {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--ds-text-dim);
}
/* A saved filter's line in the panel, inside the panel's margins with its menu at the end. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-saved-row {
  padding: 6px var(--sh-pad-x);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-saved-row > .ds-nameplate__name {
  flex: 1 1 auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-note {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  padding: 0 8px 4px 16px;
  padding-inline-start: calc(16px + var(--ds-note-indent, 0) * var(--sh-indent-step));
  font-size: 11px;
  line-height: 1.4;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-note[data-sh-indent="1"] {
  --ds-note-indent: 1;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-target {
  display: contents;
}
/* In the panel the field stays small, so it takes little room from the rows below it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search > .sh-search {
  --sh-btn-h: 32px;
  margin-block: 0 4px;
  margin-inline: var(--sh-pad-x);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search .sh-search__input {
  font-size: 13px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search-results {
  padding-bottom: 8px;
}
/* A result the level leaves undrawn carries its mark. Where the row has no room for the mark beside
 * the name, the mark goes under it, so the name keeps its words whole. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search-results .sh-row:has(> .sh-row__control > .sh-row__meta) {
  flex-wrap: wrap;
  row-gap: 2px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search-results .sh-row__text:has(~ .sh-row__control > .sh-row__meta) {
  flex-basis: 150px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search-results .sh-row__control:has(> .sh-row__meta) {
  flex: 0 1 auto;
  max-width: 100%;
  margin-inline-start: auto;
}
/* A page holds its own scroll under its tabs: the root fills the place
 * the client gives the page, the header and the tabs stay, and only the body scrolls. Moving the
 * focus down then never scrolls the client's window, which would take its top bar off screen and
 * open its dialogs out of place. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"][data-sh-surface="page"]) {
  height: 100%;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
/* The page paints nothing of its own, so the client's background, or a theme's, shows under it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page > .sh-page {
  flex: 1 1 auto;
  min-height: 0;
  background: none;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
/* The body starts under the tabs and 24 px from the sides, its rows as tall as the client's
 * fields. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__body {
  --sh-row-h: 46px;
  padding: 0 24px 40px;
}
/* The header stays compact, so more of the page shows: its circle buttons, its title and its room
 * above for the client's top bar. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__header {
  gap: 12px;
  padding: calc(env(safe-area-inset-top, 0px) + 64px) 16px 16px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__header .sh-circle-btn {
  width: 40px;
  height: 40px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__title {
  font-size: clamp(18px, 2.2vw, 22px);
  line-height: 1.3;
  letter-spacing: 0.2px;
}
/* The search sits in the header beside the title, a field as tall as the buttons, and its results
 * drop over the page under it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__extra {
  display: flex;
  flex: 0 1 280px;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__extra > .ds-search {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .ds-search > .sh-search {
  --sh-btn-h: 40px;
  margin: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .ds-search .sh-search__input {
  font-size: var(--sh-fs-md);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .ds-search-results {
  position: absolute;
  top: calc(100% + var(--sh-gap-lg));
  right: 0;
  z-index: 4;
  width: min(520px, 90vw);
  max-height: 60vh;
  overflow-y: auto;
  padding: 4px 0;
  border-radius: var(--ds-radius-md);
  border: 1px solid var(--ds-border-strong);
  background: var(--ds-page-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
}
${rewindCss}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-note--center {
  justify-content: center;
  padding: 4px 12px 8px;
  font-size: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-preview-line {
  display: block;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-preview-group {
  padding: 10px 16px 4px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-error-text {
  font-size: 11px;
  opacity: 0.6;
  word-break: break-word;
}
/* In the panel a notice's buttons take the panel's whole width, one under the other. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-wide-actions .sh-banner__content {
  flex: 1 1 auto;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-wide-actions .sh-btn-set {
  flex-direction: column;
  align-items: stretch;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-wide-actions .sh-btn {
  width: 100%;
}
/* The panel's list tools stay on one line of small buttons, so the list keeps its room, instead of
 * stacking at the width of an action. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tool-row {
  box-sizing: border-box;
  padding: 6px var(--sh-pad-x);
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tool-row > .sh-btn {
  min-width: 0;
  height: 32px;
  min-height: 32px;
}
/* A row that opens another place stays short, its label on one line in the narrow panel. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-short-row {
  --sh-row-h: 40px;
  padding-block: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-native-end {
  margin-bottom: var(--sh-gap-xs);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-short-row .sh-row__label {
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* The active profile's list sits at the end of its row, not under its label, so the row stays one
 * line tall. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-profile-pick .sh-row__control:has(> .sh-pill) {
  flex: 0 1 auto;
}
/* A section's own buttons take the arrow's place, small circles, so the header keeps one
 * line. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-collapsible__header:has(> .sh-collapsible__after) .sh-collapsible__main > .sh-collapsible__chevron {
  display: none;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-collapsible__header:has(> .sh-collapsible__after)::after {
  content: "▼" / "";
  flex: 0 0 12px;
  font-size: 9px;
  opacity: 0.75;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-collapsible[data-sh-open="true"] > .sh-collapsible__header:has(> .sh-collapsible__after)::after {
  content: "▲" / "";
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-collapsible__after .sh-btn[data-sh-shape="square"] {
  width: 32px;
  height: 32px;
  min-height: 32px;
  border-radius: var(--sh-radius-round);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 4px 16px;
  font-size: 18px;
  font-weight: 700;
}
/* The name and the buttons keep their size, and the buttons end where the panel's rows end. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-title-row__name {
  flex: none;
  margin-right: auto;
  white-space: nowrap;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-title-row > .sh-btn {
  flex: none;
}
/* The level takes the room between them, in the tag's own size: the whole name or its short form,
 * whichever fits, the other one measured out of sight (and out of the screen reader's way). */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-tag {
  position: relative;
  display: flex;
  flex: 1 1 0;
  align-items: center;
  min-width: 0;
  overflow: hidden;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-tag > * {
  flex: none;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-tag[data-ds-form="full"] > :last-child,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-tag[data-ds-form="short"] > :first-child,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-tag[data-ds-form="none"] > * {
  position: absolute;
  visibility: hidden;
}
/* The interface level's choice of three: a strip on a track, the chosen option a selected tab,
 * spanning the row under its label with three options of one width. Focus comes last so it wins
 * over the chosen option. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row {
  --ds-level-pad: 3px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row .sh-segmented {
  display: flex;
  flex: 1 1 100%;
  gap: 2px;
  padding: var(--ds-level-pad);
  border-radius: var(--sh-look-radius-md, var(--sh-radius-md));
  background: var(--sh-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row .sh-segmented__opt {
  flex: 1 1 0;
  padding: 0 8px;
  border-radius: var(--sh-seg-opt-radius, calc(var(--sh-look-radius-md, var(--sh-radius-md)) - var(--ds-level-pad)));
  background: transparent;
  color: var(--sh-look-text, var(--sh-text));
  font-size: var(--sh-fs-sm);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row .sh-segmented__opt[aria-checked="true"] {
  background: var(--sh-look-control-bg, var(--sh-control-bg));
  color: var(--sh-text-strong);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row .sh-segmented__opt:is(.sh-focus, .gpfocus, :focus-visible) {
  background: var(--sh-ctl-focus-bg, var(--sh-focus));
  color: var(--sh-ctl-focus-text, var(--sh-text-on-focus));
}
/* In the column the row's eye sits at the end of the strip, as tall as the strip, so the two share
 * one centre instead of the eye centring on the label and the strip together. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-level-row .sh-row__after {
  align-self: flex-end;
  min-height: calc(var(--sh-segment-h) + 2 * var(--ds-level-pad));
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-loading {
  padding: 16px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-footer {
  text-align: center;
  padding: 6px 12px calc(env(safe-area-inset-bottom, 0px) + 8px);
  font-size: 11px;
  line-height: 15px;
  color: var(--ds-text-faint);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-dialog-layer {
  position: fixed;
  inset: var(--ds-status-bar-height, 40px) 0 var(--ds-footer-bar-height, 42px);
  container-type: size;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
}
/* The library's menu hangs from its trigger. Opened for a card it has none: it sits in the middle
 * of what the client's bars leave, which scrolls a menu taller than it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-own-menu {
  position: fixed;
  inset: var(--ds-status-bar-height, 40px) 0 var(--ds-footer-bar-height, 42px);
  display: flex;
  overflow-y: auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-own-menu > .sh-menu {
  position: relative;
  inset: auto;
  margin: auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-recovery {
  margin-top: 14px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-hide-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-hide-row__rows {
  flex: 1 1 auto;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-list-label {
  padding: 6px 16px;
  font-size: 13px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-file-status {
  font-size: 12px;
  line-height: 1.4;
  word-break: break-all;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-file-status__path {
  opacity: 0.75;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-file-status__state {
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-file-status__state--wrong {
  color: var(--ds-danger);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-folder {
  display: flex;
  gap: 8px;
  align-items: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-folder__path {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  color: var(--ds-text-dim);
  word-break: break-all;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-header {
  padding-bottom: 8px;
}
/* The name's label in small capitals, as the client's field labels are. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-header .sh-field__label {
  font-size: 13px;
  font-weight: 400;
  letter-spacing: 0.5px;
  text-transform: uppercase;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-count {
  padding: 4px 0 0;
  font-size: 12px;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-count[data-ds-empty="true"] {
  color: var(--ds-warn);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-hint {
  padding: 4px 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-heading {
  padding: 4px 0;
  font-size: 13px;
  font-weight: 600;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-unit {
  font-size: 13px;
  color: var(--ds-text-dim);
  white-space: nowrap;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-source {
  padding: 4px 0;
  border-bottom: 1px solid var(--ds-border);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-area {
  margin-bottom: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-area--divided {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--ds-border);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-saved-filters {
  margin-bottom: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-preview {
  margin-top: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-mark {
  display: inline-flex;
  flex-shrink: 0;
  margin-inline-start: auto;
}
/* The way and each condition sit in cards, so each reads as one piece; the ways' labels wrap rather
 * than widen their buttons. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match {
  margin-top: 6px;
  padding: 4px 16px 12px;
  border-radius: var(--ds-radius-md);
  background: var(--ds-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match > .sh-row {
  padding-inline: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match__ways {
  display: flex;
  gap: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match__ways > * {
  flex: 1 1 0;
  min-width: 0;
  height: auto;
  min-height: 44px;
  padding-block: 6px;
  text-align: center;
  white-space: normal;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition {
  margin-top: 6px;
  border: 1px solid var(--ds-border);
  border-radius: var(--ds-radius-md);
  background: var(--ds-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition > .sh-collapsible__header .sh-collapsible__title {
  font-size: inherit;
  font-weight: 600;
  letter-spacing: 0;
  text-transform: none;
  color: inherit;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-actions {
  display: flex;
  gap: 8px;
  padding: 6px 0 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-negated .sh-btn {
  color: var(--ds-accent);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-conditions__add {
  margin-top: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-inner {
  margin: 4px 0 0 8px;
  padding-left: 8px;
  border-left: 2px solid var(--ds-border);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 4px 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-mark {
  width: 14px;
  flex-shrink: 0;
  text-align: center;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-mark--on {
  color: var(--sh-ok);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-label {
  min-width: 0;
  overflow-wrap: anywhere;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-pick-note {
  margin-inline-start: auto;
  font-size: 11px;
  opacity: 0.6;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule {
  padding: 4px 0 8px;
  border-top: 1px solid var(--ds-border);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-note {
  font-size: 12px;
  opacity: 0.7;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-picks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-pick {
  flex: 1 1 46%;
  min-width: 130px;
  display: flex;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-pick > .sh-btn {
  flex: 1 1 auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-pick--on > .sh-btn {
  background: var(--ds-accent);
  color: #fff;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-pair {
  flex: 1 1 100%;
  display: flex;
  align-items: center;
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-swap {
  flex-shrink: 0;
  opacity: 0.5;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-rule-kind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 1.15;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-line {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding: 4px 8px 12px 0;
  align-items: stretch;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card {
  flex-shrink: 0;
  width: 200px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--ds-border);
  border-radius: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card--open {
  width: 360px;
  border-color: var(--ds-accent);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  opacity: 0.8;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card__featured {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--ds-border);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card__text {
  width: 140px;
  height: 140px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  overflow-wrap: anywhere;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-card__marks {
  display: flex;
  gap: 4px;
  font-size: 10px;
  opacity: 0.7;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-pick {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-pick__path {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-deco-add {
  flex-shrink: 0;
  align-self: center;
  width: 56px;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  border: 1px dashed var(--ds-border);
  border-radius: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-collapsible--box {
  margin-block-end: var(--sh-gap-lg);
}
/* A group that does not fold sits in a card, so it stands apart from the next: its title, the
 * description under it, then the rest in the order written, rows a search can reach included.
 * Inside a folding section a group stays plain; a dialog's sections take the same cards. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) {
  gap: 8px;
  margin-block-end: var(--sh-gap-lg);
  padding: 12px 14px;
  border: 1px solid var(--ds-border);
  border-radius: var(--ds-radius-lg);
  background: var(--ds-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) > .sh-section__header {
  min-height: 0;
  padding: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) .sh-section__title {
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) > :not(.sh-section__header, .sh-section__note),
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) > .ds-target > * {
  order: 1;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) :is(.ds-page, .ds-sections) .sh-section[data-sh-variant="page"]:not(.sh-collapsible__content *) > .sh-section__note {
  margin-top: -4px;
  padding: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-hint {
  margin: 2px 0 8px;
  font-size: 12px;
  opacity: 0.6;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-stat-kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sh-gap-lg);
}
/* The Statistics blocks sit side by side from the Deck's width up, where the library would stack
 * them until a wider page, so a screen holds more of them; a row with room left widens its blocks
 * to the edge. */
@container sh-page (min-width: 600px) {
  :where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block-grid {
    display: flex;
    flex-wrap: wrap;
  }
  :where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block {
    flex: 1 1 100%;
  }
  :where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block[data-sh-span="half"] {
    flex-basis: calc(50% - var(--sh-gap-lg));
  }
  :where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block[data-sh-span="third"] {
    flex-basis: calc(33.333% - var(--sh-gap-lg));
  }
  :where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-stat-kpis {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
/* Each chart or list of the Statistics sits in its own card, so the blocks of a row line up and
 * stand apart; columns are square at both ends. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block > .sh-section {
  box-sizing: border-box;
  height: 100%;
  padding: 6px 4px;
  border-radius: var(--ds-radius-lg);
  background: var(--ds-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block > .sh-section > .sh-section__header .sh-section__title {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: normal;
  text-transform: none;
  color: var(--ds-text);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block > .sh-section > .sh-section__header > .sh-hairline {
  display: none;
}
/* Fourteen days in a third of the page: every day's number shows whole, a little smaller. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-trend-chart .sh-column-chart__label {
  overflow: visible;
  text-overflow: clip;
  font-size: 10px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page :is(.sh-column-chart__bar, .sh-column-chart__part:last-child) {
  border-radius: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-stat-mark > .sh-btn {
  border-radius: 50%;
}
/* A chart keeps to its title's inset, and a block's rows stand apart, as in the rest of the page. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block > .sh-section > :is(.sh-chart, .sh-meter) {
  padding-inline: var(--sh-pad-x);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-block .sh-kv {
  gap: var(--sh-gap-sm);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-empty {
  padding: 8px;
  font-size: 12px;
  font-style: italic;
  opacity: 0.55;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > :not(.ds-target),
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > .ds-target > * {
  flex: 1 1 0;
  min-width: 0;
}
/* The add button is as tall as the switch row beside it, and keeps the same room below. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > .sh-btn-set {
  align-self: stretch;
  margin-block-end: var(--sh-row-gap-page);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > .sh-btn-set .sh-btn {
  min-height: 0;
  align-self: stretch;
}
/* A square button beside a field keeps its size; the field takes the rest. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > .sh-btn[data-sh-shape="square"] {
  flex: 0 0 auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-version-line {
  padding: 8px 12px;
  text-align: center;
  font-size: 11px;
  opacity: 0.6;
}
/* The shelves sit in a card, the rows close under its title, each a lighter panel with its type in
 * its own color, so the kinds tell apart at a glance, and the two lists side by side. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-columns > .sh-columns {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-list .sh-reorder {
  gap: 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-list .sh-row {
  gap: 10px;
  min-height: 0;
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--ds-radius-md);
  background-color: var(--ds-surface);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-list .sh-tag {
  height: auto;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: rgba(120, 180, 255, 0.95);
  background: rgba(120, 180, 255, 0.16);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-list .sh-tag[data-sh-tone="warning"] {
  color: rgba(255, 200, 90, 0.95);
  background: rgba(255, 200, 90, 0.16);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-line {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  line-height: 1.3;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-line__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-line__source,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-snapshot-counts {
  font-size: 11px;
  opacity: 0.6;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-snapshot-counts {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 10px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-integration-name,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-count {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-binding {
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-binding--collides {
  border-color: var(--sh-danger, rgba(255, 80, 80, 0.45));
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-binding__error,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-binding__collision {
  font-size: 12px;
  color: var(--sh-danger, rgb(255, 120, 120));
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-binding__double {
  font-size: 11px;
  opacity: 0.7;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-capture {
  display: flex;
  justify-content: center;
  padding: 16px;
  font-size: 15px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-capture__raw {
  font-family: monospace;
  font-size: 11px;
  opacity: 0.6;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
  padding: 8px;
  border: 1px solid var(--ds-border);
  border-radius: 8px;
}
/* The tiles of a card: the icon over the name, whole, and the mark in the corner, clear of both. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card .sh-tile {
  align-items: center;
  gap: 4px;
  padding: 8px 6px;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card .sh-tile__head {
  justify-content: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card .sh-tile__title {
  overflow: visible;
  white-space: normal;
  font-size: 12px;
  font-weight: 400;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card .sh-tile__check {
  position: absolute;
  top: 2px;
  right: 2px;
}
/* The machine's figures as tiles: the model across, the others two to a row. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-specs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-spec {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-spec__label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  opacity: 0.55;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-spec__value {
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-card__title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  opacity: 0.8;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-diag-config {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
  opacity: 0.75;
  overflow-wrap: anywhere;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-cache-size {
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__action,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__why {
  display: block;
}
/* Choice cards: centered, the title wrapping instead of being cut, the description in small type
 * under it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile {
  align-items: center;
  gap: 5px;
  padding: 12px 8px 10px;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile__body {
  align-items: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile__head {
  flex-wrap: wrap;
  justify-content: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile__head > .sh-tag {
  position: absolute;
  top: 6px;
  right: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile__title {
  white-space: normal;
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.2;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles .sh-tile__desc {
  -webkit-line-clamp: 3;
  font-size: 10px;
  line-height: 1.3;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds.sh-tile-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
/* The assistant's cards show their whole description, their mark in small type clear of the icon,
 * and focus by a thin accent border, which leaves the description readable. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds .sh-tile__desc {
  display: block;
  overflow: visible;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds .sh-tile {
  padding-top: 20px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds .sh-tile:is(.sh-focus, .gpfocus, :focus-visible) {
  box-shadow: 0 0 0 1px var(--ds-accent);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds .sh-tile__head > .sh-tag {
  top: 4px;
  right: 4px;
  height: 16px;
  padding: 0 6px;
  font-size: 10px;
  letter-spacing: 0;
  text-transform: none;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tiles--thirds .sh-tile-grid__title {
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  opacity: 0.7;
}
/* The editor's tabs are a little tighter than a page's, so the strip holds them on one line
 * wherever the dialog has the room. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-header ~ .sh-pill-tabs .sh-pill-tabs__list {
  gap: 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-editor-header ~ .sh-pill-tabs .sh-pill-tab {
  gap: 6px;
  padding: 0 12px;
}
/* The templates are buttons two by two, the icon beside a label that wraps. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-templates .sh-tile-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-templates .sh-tile {
  flex-direction: row;
  justify-content: center;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 6px;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-templates > .sh-tile {
  margin-bottom: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-templates .sh-tile__icon {
  width: auto;
  height: auto;
  background: none;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-templates .sh-tile__title {
  white-space: normal;
  overflow-wrap: anywhere;
  font-size: 13px;
  font-weight: 400;
  line-height: 18px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__action {
  font-size: 11px;
  opacity: 0.8;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__why {
  font-size: 10px;
  opacity: 0.55;
}
/* The guide's reading text is small and spaced, so a long page reads as text rather than rows. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-text-block:not([data-sh-kind="heading"], [data-sh-kind="subheading"]) {
  padding-block: 15px;
  font-size: 13px;
  line-height: 19px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-text-block > .sh-text-body {
  font-size: inherit;
  line-height: inherit;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-doc-note {
  font-size: 11px;
  opacity: 0.6;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-support {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 8px 0;
  padding: 12px 14px;
  border: 1px solid var(--ds-border);
  border-radius: 10px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-support__side {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
/* The assistant's steps sit together in the middle of the dialog, under its title. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-steps {
  justify-content: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-steps__step {
  flex: 0 1 auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .sh-steps__step:not(:last-child)::after {
  flex: 0 0 48px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-hero,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-step,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-final {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 4px 0 8px;
  text-align: center;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-hero__title,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-step__title {
  font-size: 15px;
  font-weight: 700;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-hero__desc,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-step__body {
  max-width: 470px;
  font-size: 12px;
  opacity: 0.8;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-counts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-step__icon {
  display: flex;
  color: var(--ds-accent);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-progress {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 11px;
  opacity: 0.6;
}
`;
