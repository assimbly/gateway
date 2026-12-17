import { NgClass } from '@angular/common';
import { Component, input, output, viewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { EditorName, EditorPath, EditorPathPart } from 'app/shared/editor';

/** Header row of the Script editor, matching the Mapper, Flow and API editor headers. */
@Component({
  selector: 'jhi-script-editor-header',
  templateUrl: './script-editor-header.component.html',
  imports: [NgClass, FontAwesomeModule, NgbTooltip, EditorName, EditorPath],
})
export class ScriptEditorHeaderComponent {
  readonly nameControl = input.required<FormControl<string>>();
  /** The levels above the Script before its name: the Scripts, or the Flow it was opened from. */
  readonly path = input<EditorPathPart[]>([]);
  readonly languageLabel = input('');
  readonly saving = input(false);
  readonly unsaved = input(false);
  readonly submitted = input(false);

  readonly save = output();

  private readonly nameField = viewChild(EditorName);

  nameInvalid(): boolean {
    const name = this.nameControl();
    return name.invalid && (name.dirty || this.submitted());
  }

  focusName(): void {
    this.nameField()?.focus();
  }
}
