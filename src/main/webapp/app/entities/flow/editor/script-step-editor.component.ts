import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { scriptLanguageLabel } from 'app/entities/script/script-language';
import { IScript } from 'app/entities/script/script.model';
import { ScriptService, scriptErrorMessage } from 'app/entities/script/script.service';

import { ScriptStepSelection, scriptIdOption, scriptSelection, scriptsOfLanguage, uniqueScriptName } from './code-step';
import { ScriptPickerComponent } from './script-picker.component';

/** The side panel of a code Step: which Script of its language it runs, and the way to that Script's editor. */
@Component({
  selector: 'jhi-script-step-editor',
  templateUrl: './script-step-editor.component.html',
  imports: [RouterLink, FontAwesomeModule, ScriptPickerComponent],
})
export class ScriptStepEditorComponent {
  private readonly scriptService = inject(ScriptService);
  private readonly destroyRef = inject(DestroyRef);

  /** The language of the Step's Script, or of the code it holds itself. */
  readonly language = input<string | null>();
  readonly uri = input<string | null>();
  readonly options = input<string | null>();
  /** The Step still holds its code itself, in its uri, from before Scripts; it can only be moved to a Script. */
  readonly holdsOwnCode = input(false);
  /** A Script the Step's code moves to is named after the Step. */
  readonly stepName = input<string | null>();
  readonly scripts = input<IScript[]>([]);
  /** False when the Scripts could not be read, so the Step's Script is unknown rather than gone. */
  readonly scriptsLoaded = input(true);
  /** A new Script is named after the Flow. */
  readonly flowName = input<string | null>();
  /** The saved Flow of the Step, which the Script editor's path leads back to; a new Flow has none yet. */
  readonly flowId = input<number>();
  readonly problem = input<string>();
  readonly deletable = input(false);

  readonly selectionChange = output<ScriptStepSelection>();
  /** A Script was made here, so the Flow editor knows it before the Step uses it. */
  readonly created = output<IScript>();
  readonly remove = output();

  readonly moving = signal(false);
  readonly moveError = signal<string | undefined>(undefined);

  readonly languageLabel = computed(() => scriptLanguageLabel(this.language()?.toLowerCase()));
  readonly selectedScript = computed(() => {
    const id = scriptIdOption(this.options());
    return id ? scriptsOfLanguage(this.scripts(), this.language()).find(script => String(script.id) === id) : undefined;
  });
  /** What the Step still calls a Script that is gone: its name in the path, or else its id. */
  readonly missingScript = computed(() => {
    const id = scriptIdOption(this.options());
    return id && !this.selectedScript() ? this.uri()?.trim() || id : undefined;
  });

  /** Makes a Script of the code the Step holds, named after the Step or else `<Flow> <Language>`, and has the Step use it. */
  moveToScript(): void {
    const base = this.stepName()?.trim() || `${this.flowName()?.trim() ?? ''} ${this.languageLabel()}`.trim();
    this.moving.set(true);
    this.moveError.set(undefined);
    this.scriptService
      .create({ name: uniqueScriptName(base, this.scripts()), language: this.language()?.toLowerCase() ?? '', content: this.uri() ?? '' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: script => {
          this.moving.set(false);
          this.created.emit(script);
          this.selectionChange.emit(scriptSelection(script));
        },
        error: (error: unknown) => {
          this.moving.set(false);
          this.moveError.set(scriptErrorMessage(error));
        },
      });
  }
}
