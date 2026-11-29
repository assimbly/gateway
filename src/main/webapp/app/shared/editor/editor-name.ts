import { Component, ElementRef, input, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

/**
 * The name at the top of an editor, such as a Flow's or an API's: a field that looks like a title until it is hovered
 * or typed in. The editor's header places it and shows the hint of a missing name under it, with the id
 * `<inputId>_hint`.
 */
@Component({
  selector: 'jhi-editor-name',
  imports: [ReactiveFormsModule, FontAwesomeModule],
  templateUrl: './editor-name.html',
})
export default class EditorName {
  readonly control = input.required<FormControl<string>>();
  readonly inputId = input.required<string>();
  /** What the field is, for a screen reader: it has no visible label. */
  readonly label = input.required<string>();
  readonly placeholder = input('');
  /** The name is missing and the user should know by now. */
  readonly invalid = input(false);

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  focus(): void {
    this.field().nativeElement.focus();
  }
}
