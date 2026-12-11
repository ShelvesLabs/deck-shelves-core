// The core's own stylesheet, as text for the root that holds it: its names over the library's
// tokens, and the few pieces of its screens the library does not draw.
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-note {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  padding: 0 8px 4px 16px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ds-text-dim);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-target {
  display: contents;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search > .sh-search {
  margin-inline: var(--sh-pad-x);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-search-results {
  padding-bottom: 8px;
}
/* The pages hold their own scroll, so the client's top bar and footer stay; the field takes a
 * line of its own above the tabs, its results under it. */
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page {
  height: 100%;
  overflow-y: auto;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .sh-page__tabs {
  flex-wrap: wrap;
  row-gap: 10px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .ds-search {
  flex: 1 0 100%;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page .ds-search > .sh-search {
  margin-inline: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-note--center {
  justify-content: center;
  padding: 4px 12px 8px;
  font-size: 12px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-preview-line {
  display: block;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-error-text {
  font-size: 11px;
  opacity: 0.6;
  word-break: break-word;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 4px 16px;
  font-size: 18px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-title-row__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match__ways {
  display: flex;
  gap: 8px;
  padding-bottom: 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-condition-match__ways > * {
  flex: 1 1 0;
  min-width: 0;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-row-buttons {
  display: flex;
  flex: 0 0 auto;
  gap: 4px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-hint {
  margin: 2px 0 8px;
  font-size: 12px;
  opacity: 0.6;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-page-row > :is(:not(.ds-target), .ds-target > *) {
  flex: 1 1 0;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-version-line {
  padding: 8px 12px;
  text-align: center;
  font-size: 11px;
  opacity: 0.6;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-line {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-shelf-line__title {
  display: flex;
  align-items: center;
  gap: 8px;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__name,
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__why {
  display: block;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-suggestion__why {
  font-size: 10px;
  opacity: 0.55;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-assistant-have {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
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
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-dots {
  display: inline-flex;
  gap: 5px;
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.25);
}
:where([data-sh-plugin="io.github.shelveslabs.deck-shelves"]) .ds-tour-dot--on {
  background: var(--ds-accent);
}
`;
