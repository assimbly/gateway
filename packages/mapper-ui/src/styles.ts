/**
 * Encapsulated Shadow DOM styles for <assimbly-data-mapper>.
 * Maps --mapper-* tokens onto Assimbly Gateway / Fluxygen --app-* theme variables
 * with standalone light-mode defaults for zero-config portability.
 */
export const MAPPER_STYLES = `
:host {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 460px;
  font-family: var(--mapper-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
  font-size: 13px;
  color: var(--mapper-text, var(--app-text, #212529));
  background: var(--mapper-bg, var(--app-bg, #f6f7f9));
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  border-radius: 6px;
  overflow: hidden;
  box-sizing: border-box;
  position: relative;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.mapper-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* Top mini toolbar inside Web Component */
.mapper-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  flex-shrink: 0;
  flex-wrap: wrap;
}

.mapper-bar__group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.mapper-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: var(--mapper-hover, var(--app-hover, #e5e7eb));
  color: var(--mapper-text, var(--app-text, #212529));
}

.mapper-pill--code {
  background: color-mix(in srgb, var(--mapper-warning, var(--app-warning, #b58105)) 20%, transparent);
  color: var(--mapper-warning, var(--app-warning, #b58105));
}

.mapper-pill--ok {
  background: color-mix(in srgb, var(--mapper-success, var(--app-success, #198754)) 18%, transparent);
  color: var(--mapper-success, var(--app-success, #198754));
}

.mapper-pill--warn {
  background: color-mix(in srgb, var(--mapper-danger, var(--app-danger, #dc3545)) 18%, transparent);
  color: var(--mapper-danger, var(--app-danger, #dc3545));
}

.m-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  border-radius: 5px;
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  color: var(--mapper-text, var(--app-text, #212529));
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.m-btn:hover:not(:disabled) {
  background: var(--mapper-hover, var(--app-hover, #e5e7eb));
}

.m-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.m-btn--primary {
  background: var(--mapper-primary, var(--app-primary, #3e8acc));
  border-color: var(--mapper-primary, var(--app-primary, #3e8acc));
  color: var(--mapper-primary-contrast, var(--app-primary-contrast, #ffffff));
}

.m-btn--primary:hover:not(:disabled) {
  filter: brightness(0.94);
  background: var(--mapper-primary, var(--app-primary, #3e8acc));
}

.m-btn--danger {
  color: var(--mapper-danger, var(--app-danger, #dc3545));
  border-color: color-mix(in srgb, var(--mapper-danger, var(--app-danger, #dc3545)) 45%, transparent);
}

.m-btn--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--mapper-danger, var(--app-danger, #dc3545)) 12%, transparent);
}

.m-btn--sm {
  padding: 2px 7px;
  font-size: 11px;
}

/* Main workspace (3-column visual canvas OR ejected code mode) */
.mapper-main {
  flex: 1 1 auto;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
}

.mapper-canvas-grid {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(220px, 1fr) minmax(150px, 240px) minmax(220px, 1fr);
  position: relative;
  overflow: hidden;
}

.tree-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  border-right: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  z-index: 2;
}

.tree-pane--target {
  border-right: none;
  border-left: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
}

.tree-pane__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-code-bg, var(--app-code-bg, #f8f9fa));
  flex-shrink: 0;
}

.tree-pane__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.tree-pane__search {
  padding: 6px 8px;
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  flex-shrink: 0;
}

.m-input, .m-select, .m-textarea {
  width: 100%;
  padding: 5px 8px;
  font-size: 12px;
  font-family: inherit;
  color: var(--mapper-text, var(--app-text, #212529));
  caret-color: var(--mapper-text, var(--app-text, #212529));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  border-radius: 4px;
  outline: none;
  transition: border-color 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
}

.m-input, .m-textarea {
  cursor: text;
}

.m-input:focus, .m-select:focus, .m-textarea:focus {
  border-color: var(--mapper-primary, var(--app-primary, #3e8acc));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 26%, transparent);
  background: var(--mapper-surface-elevated, var(--app-surface-elevated, #ffffff));
}

.m-input--expr {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  padding: 6px 9px;
  border-left: 3px solid color-mix(in srgb, #7c3aed 55%, var(--mapper-border, var(--app-border, #dee2e6)));
}

.m-input--expr:focus {
  border-color: #7c3aed;
  border-left-color: #7c3aed;
  box-shadow: 0 0 0 3px color-mix(in srgb, #7c3aed 26%, transparent);
}

.m-textarea--mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  line-height: 1.45;
  resize: vertical;
}

.tree-pane__list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 4px 0;
}

.tree-empty {
  padding: 20px 14px;
  text-align: center;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 2px 8px;
  cursor: pointer;
  user-select: none;
  position: relative;
  border-left: 2px solid transparent;
}

.tree-row:hover {
  background: var(--mapper-hover, var(--app-hover, #e5e7eb));
}

.tree-row--selected {
  background: color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 16%, transparent);
  border-left-color: var(--mapper-primary, var(--app-primary, #3e8acc));
}

.tree-row--drop-active {
  background: color-mix(in srgb, var(--mapper-success, var(--app-success, #198754)) 18%, transparent);
  outline: 1px dashed var(--mapper-success, var(--app-success, #198754));
  outline-offset: -1px;
}

.tree-row__toggle {
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 10px;
}

.tree-row__toggle--spacer {
  visibility: hidden;
  pointer-events: none;
}

.tree-row__kind {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  font-weight: 700;
  padding: 0 4px;
  border-radius: 3px;
  flex-shrink: 0;
  background: var(--mapper-hover, var(--app-hover, #e5e7eb));
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
}

.tree-row__kind--attr {
  background: color-mix(in srgb, #6f42c1 18%, transparent);
  color: #6f42c1;
}

.tree-row__kind--arr {
  background: color-mix(in srgb, #0d9488 18%, transparent);
  color: #0d9488;
}

.tree-row__kind--num {
  background: color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 16%, transparent);
  color: var(--mapper-primary, var(--app-primary, #3e8acc));
}

.tree-row__kind--bool {
  background: color-mix(in srgb, var(--mapper-warning, var(--app-warning, #b58105)) 18%, transparent);
  color: var(--mapper-warning, var(--app-warning, #b58105));
}

.tree-row__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.tree-row__badge {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 16%, transparent);
  color: var(--mapper-primary, var(--app-primary, #3e8acc));
  flex-shrink: 0;
}

.tree-row__port {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid var(--mapper-border, var(--app-border, #adb5bd));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  flex-shrink: 0;
  cursor: crosshair;
  transition: transform 0.1s ease, border-color 0.1s ease, background 0.1s ease;
}

.tree-row__port:hover,
.tree-row__port--connected {
  border-color: var(--mapper-primary, var(--app-primary, #3e8acc));
  background: var(--mapper-primary, var(--app-primary, #3e8acc));
  transform: scale(1.18);
}

.tree-row__port--loop {
  border-color: #0d9488;
  background: #0d9488;
}

.tree-row__port--detachable {
  cursor: grab;
}

.tree-row__port--detachable:active {
  cursor: grabbing;
}

/* Middle SVG Bezier connection stage */
.bezier-stage {
  position: relative;
  background: radial-gradient(circle, color-mix(in srgb, var(--mapper-border, var(--app-border, #dee2e6)) 55%, transparent) 1px, transparent 1px);
  background-size: 16px 16px;
  overflow: hidden;
  z-index: 1;
}

.bezier-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 3;
}

.bezier-edge {
  fill: none;
  stroke: var(--mapper-primary, var(--app-primary, #3e8acc));
  stroke-width: 2;
  transition: stroke-width 0.1s ease, stroke 0.1s ease;
}

.bezier-edge--loop {
  stroke: #0d9488;
  stroke-width: 2.5;
}

.bezier-edge--expr {
  stroke: #7c3aed;
}

.bezier-edge--cond {
  stroke-dasharray: 5 3;
}

.bezier-edge--collapsed {
  stroke-dasharray: 2 3;
  opacity: 0.6;
}

.bezier-edge--selected {
  stroke-width: 3.5;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 50%, transparent));
}

.bezier-edge--draft {
  fill: none;
  stroke: var(--mapper-success, var(--app-success, #198754));
  stroke-width: 2.5;
  stroke-dasharray: 6 4;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--mapper-success, var(--app-success, #198754)) 45%, transparent));
}

.bezier-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 14;
  cursor: pointer;
  pointer-events: stroke;
}

.bezier-badge-group {
  cursor: pointer;
  pointer-events: all;
}

.bezier-badge-bg {
  fill: var(--mapper-surface, var(--app-surface, #ffffff));
  stroke: var(--mapper-primary, var(--app-primary, #3e8acc));
  stroke-width: 1.5;
}

.bezier-badge-bg--loop {
  stroke: #0d9488;
}

.bezier-badge-bg--expr {
  stroke: #7c3aed;
}

.bezier-badge-text {
  font-size: 9px;
  font-weight: 700;
  fill: var(--mapper-text, var(--app-text, #212529));
  text-anchor: middle;
  dominant-baseline: central;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

/* Eject-to-Code raw editor mode */
.code-mode-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: color-mix(in srgb, var(--mapper-warning, var(--app-warning, #b58105)) 14%, var(--mapper-surface, var(--app-surface, #ffffff)));
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  font-size: 12px;
}

.code-editor-wrap {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  background: var(--mapper-code-bg, var(--app-code-bg, #f8f9fa));
  overflow: hidden;
}

.code-editor__gutter {
  padding: 10px 8px;
  min-width: 40px;
  text-align: right;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  border-right: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  user-select: none;
  overflow: hidden;
}

.code-editor__input {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  padding: 10px 12px;
  border: none;
  outline: none;
  resize: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  background: transparent;
  color: var(--mapper-text, var(--app-text, #212529));
  tab-size: 2;
  white-space: pre;
  overflow: auto;
}

/* Bottom Inspector Drawer */
.inspector {
  flex: 0 0 auto;
  height: 264px;
  display: flex;
  flex-direction: column;
  border-top: 2px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
}

.inspector--collapsed {
  height: auto;
}

.inspector__tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-code-bg, var(--app-code-bg, #f8f9fa));
  flex-shrink: 0;
}

.inspector__tab-list {
  display: flex;
  gap: 2px;
}

.inspector__tab {
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 500;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  cursor: pointer;
}

.inspector__tab--active {
  color: var(--mapper-primary, var(--app-primary, #3e8acc));
  border-bottom-color: var(--mapper-primary, var(--app-primary, #3e8acc));
  font-weight: 600;
}

.inspector__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 10px 12px;
}

.props-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px 14px;
}

/* Link Editor 3-stage pipeline: Input (left) -> Transform / Expression (middle) -> Output (right) */
.link-pipeline {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) 28px minmax(280px, 1.5fr) 28px minmax(200px, 1fr);
  align-items: stretch;
  gap: 0;
  min-height: 100%;
}

@media (max-width: 820px) {
  .link-pipeline {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .link-arrow {
    transform: rotate(90deg);
    height: 20px;
  }
}

.link-stage {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  border-radius: 6px;
  background: var(--mapper-code-bg, var(--app-code-bg, #f8f9fa));
  overflow: hidden;
  min-width: 0;
}

.link-stage--input {
  border-top: 3px solid var(--mapper-primary, var(--app-primary, #3e8acc));
}

.link-stage--transform {
  border-top: 3px solid #7c3aed;
}

.link-stage--loop {
  border-top: 3px solid #0d9488;
}

.link-stage--output {
  border-top: 3px solid var(--mapper-success, var(--app-success, #198754));
}

.link-stage__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
}

.link-stage__tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.link-stage__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.link-stage__dot--input {
  background: var(--mapper-primary, var(--app-primary, #3e8acc));
}

.link-stage__dot--transform {
  background: #7c3aed;
}

.link-stage__dot--loop {
  background: #0d9488;
}

.link-stage__dot--output {
  background: var(--mapper-success, var(--app-success, #198754));
}

.link-stage__body {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px;
  min-width: 0;
}

.link-arrow {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  user-select: none;
  flex-shrink: 0;
}

.link-node-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-surface, var(--app-surface, #ffffff));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  min-width: 0;
}

.link-node-card--input {
  border-left: 3px solid var(--mapper-primary, var(--app-primary, #3e8acc));
}

.link-node-card--output {
  border-left: 3px solid var(--mapper-success, var(--app-success, #198754));
}

.link-node-card__path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
}

.link-transform-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 6px;
}

.link-stage__footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 4px;
}

.link-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 100%;
  min-height: 120px;
  text-align: center;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  padding: 12px;
}

.kbd-hint {
  display: inline-block;
  padding: 0 4px;
  margin-left: 4px;
  font-size: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  border-radius: 3px;
  border: 1px solid currentColor;
  opacity: 0.75;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-group--wide {
  grid-column: 1 / -1;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.source-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  background: color-mix(in srgb, var(--mapper-primary, var(--app-primary, #3e8acc)) 14%, transparent);
  color: var(--mapper-text, var(--app-text, #212529));
}

.source-chip__rm {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0 2px;
  font-weight: 700;
}

.preview-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  height: 100%;
  min-height: 145px;
}

.preview-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}

.preview-col__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.code-pre {
  margin: 0;
  padding: 8px 10px;
  flex: 1 1 auto;
  overflow: auto;
  border-radius: 4px;
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  background: var(--mapper-code-bg, var(--app-code-bg, #f8f9fa));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
}

.error-box {
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid var(--mapper-danger, var(--app-danger, #dc3545));
  background: color-mix(in srgb, var(--mapper-danger, var(--app-danger, #dc3545)) 10%, transparent);
  color: var(--mapper-danger, var(--app-danger, #dc3545));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
}

/* Modal overlay inside Shadow DOM */
.modal-backdrop {
  position: absolute;
  inset: 0;
  background: var(--app-overlay, rgba(0, 0, 0, 0.45));
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 20;
  padding: 16px;
}

.modal-card {
  width: min(580px, 100%);
  max-height: 92%;
  display: flex;
  flex-direction: column;
  background: var(--mapper-surface-elevated, var(--app-surface-elevated, #ffffff));
  border: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  border-radius: 8px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
  overflow: hidden;
}

.modal-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
  font-weight: 600;
}

.modal-card__body {
  padding: 12px 14px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.modal-card__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid var(--mapper-border, var(--app-border, #dee2e6));
}

.modal-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.muted {
  color: var(--mapper-text-muted, var(--app-text-muted, #6c757d));
}
`;
