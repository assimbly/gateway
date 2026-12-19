import { Component, inject, input, output } from '@angular/core';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbModal, NgbOffcanvas, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { isPlainKey, isTypingTarget } from 'app/shared/keyboard';

/** An editor designs what it edits, or runs and tests what was saved. */
export type EditorMode = 'design' | 'test';

/**
 * The Design / Test toggle in the centre of an editor's header. T switches too, but not while typing, and not while a
 * dialog or drawer on top of the editor has the keys. A click closes its hint, which would otherwise stay over the
 * tabs of the mode just opened for as long as the pointer rests on the toggle.
 */
@Component({
  selector: 'jhi-mode-toggle',
  imports: [FontAwesomeModule, NgbTooltip],
  templateUrl: './mode-toggle.html',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export default class ModeToggle {
  readonly mode = input<EditorMode>('design');
  /** What the toggle calls the editing mode: Design in a visual editor, Code in the Route editor. */
  readonly designLabel = input('Design');
  readonly designIcon = input<IconProp>('pencil-alt');
  /** Why the mode can't be switched now, shown on hover, or null when it can. */
  readonly blocked = input<string | null>(null);

  /** The toggle, or its T key, asks for the other mode. */
  readonly modeChange = output<EditorMode>();

  private readonly modals = inject(NgbModal);
  private readonly offcanvas = inject(NgbOffcanvas);

  toggle(): void {
    if (this.blocked() === null) {
      this.modeChange.emit(this.mode() === 'design' ? 'test' : 'design');
    }
  }

  onKeydown(event: KeyboardEvent): void {
    const covered = this.modals.hasOpenModals() || this.offcanvas.hasOpenOffcanvas();
    if (!covered && (isPlainKey(event, 't') || isPlainKey(event, 'T')) && !isTypingTarget(event.target)) {
      event.preventDefault();
      this.toggle();
    }
  }
}
