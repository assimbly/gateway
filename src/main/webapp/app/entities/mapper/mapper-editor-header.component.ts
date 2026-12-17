import { NgClass } from '@angular/common';
import { Component, computed, input, output, viewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { EditorMode, EditorName, EditorPath, EditorPathPart, ModeToggle } from 'app/shared/editor';

/** Header row of the Visual Data Mapper editor, matching Flow and API editor headers. */
@Component({
  selector: 'jhi-mapper-editor-header',
  templateUrl: './mapper-editor-header.component.html',
  imports: [NgClass, FontAwesomeModule, NgbTooltip, EditorName, EditorPath, ModeToggle],
})
export class MapperEditorHeaderComponent {
  readonly nameControl = input.required<FormControl<string>>();
  /** The levels above the Mapper before its name: the Mappers, or the Flow it was opened from. */
  readonly path = input<EditorPathPart[]>([]);
  readonly mappingMode = input<'visual' | 'code'>('visual');
  readonly mode = input<EditorMode>('design');
  readonly saving = input(false);
  readonly unsaved = input(false);
  readonly submitted = input(false);

  readonly save = output();
  readonly modeChange = output<EditorMode>();

  readonly toggleBlocked = computed(() => (this.saving() ? 'Saving…' : null));

  private readonly nameField = viewChild(EditorName);

  nameInvalid(): boolean {
    const name = this.nameControl();
    return name.invalid && (name.dirty || this.submitted());
  }

  focusName(): void {
    this.nameField()?.focus();
  }
}
