import { Component, computed, input, output, viewChild } from '@angular/core';
import { NgClass } from '@angular/common';
import { FormControl } from '@angular/forms';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { EditorMode, EditorName, EditorPath, EditorPathPart, ModeToggle } from 'app/shared/editor';
import { ApiStatus } from './api-status';

/**
 * The header row of the API editor, with the look of the Flow editor's: the API's name with Save beside it, how many
 * of its Operations run, and the Design / Test toggle. Design edits the API and its Operations; Test calls them.
 */
@Component({
  selector: 'jhi-api-editor-header',
  templateUrl: './api-editor-header.component.html',
  imports: [NgClass, FontAwesomeModule, NgbTooltip, EditorName, EditorPath, ModeToggle],
})
export class ApiEditorHeaderComponent {
  readonly nameControl = input.required<FormControl<string>>();
  /** The levels above the API before its name: its Integration, and the Flow it was opened from. */
  readonly path = input<EditorPathPart[]>([]);
  /** A summary of the Handler Flows' statuses; a new API has none yet. */
  readonly status = input<ApiStatus>();
  /** The API isn't saved yet: it has nothing to test. */
  readonly isNew = input(false);
  readonly mode = input<EditorMode>('design');
  readonly saving = input(false);
  readonly unsaved = input(false);
  /** Whether the user tried to save, after which a missing name is an error rather than a hint. */
  readonly submitted = input(false);

  readonly save = output<void>();
  readonly modeChange = output<EditorMode>();

  private readonly nameField = viewChild(EditorName);

  /** Why the toggle can't switch now, or null when it can. Switching to Test saves the API when needed. */
  readonly toggleBlocked = computed(() => {
    if (this.saving()) {
      return 'Saving…';
    }
    return this.isNew() && this.mode() === 'design' ? 'Save the API to test it.' : null;
  });

  nameInvalid(): boolean {
    const name = this.nameControl();
    return name.invalid && (name.dirty || this.submitted());
  }

  focusName(): void {
    this.nameField()?.focus();
  }
}
