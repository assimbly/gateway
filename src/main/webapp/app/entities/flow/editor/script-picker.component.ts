import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { scriptLanguageLabel, starterScript } from 'app/entities/script/script-language';
import { IScript } from 'app/entities/script/script.model';
import { ScriptService, scriptErrorMessage } from 'app/entities/script/script.service';

import { ScriptStepSelection, scriptIdOption, scriptSelection, scriptsOfLanguage, uniqueScriptName } from './code-step';

/** Which Script of a language a Step uses, and New script, for a code Step's panel and a Set body Step alike. */
@Component({
  selector: 'jhi-script-picker',
  templateUrl: './script-picker.component.html',
  imports: [FontAwesomeModule],
})
export class ScriptPickerComponent {
  private readonly scriptService = inject(ScriptService);
  private readonly destroyRef = inject(DestroyRef);

  readonly language = input<string | null>();
  /** The Step's options, which name the Script it uses. */
  readonly options = input<string | null>();
  readonly scripts = input<IScript[]>([]);
  /** A new Script is named after the Flow. */
  readonly flowName = input<string | null>();
  /** The choice of no Script. */
  readonly placeholder = input('Choose a Script…');
  /** A code Step needs a Script, so the list is marked while it names none. */
  readonly required = input(false);
  readonly selectId = input('script-step-select');

  readonly selectionChange = output<ScriptStepSelection>();
  /** A Script was made here, so the Flow editor knows it before the Step uses it. */
  readonly created = output<IScript>();

  readonly creating = signal(false);
  readonly createError = signal<string | undefined>(undefined);

  readonly languageLabel = computed(() => scriptLanguageLabel(this.language()?.toLowerCase()));
  readonly languageScripts = computed(() => scriptsOfLanguage(this.scripts(), this.language()));
  readonly selectedScript = computed(() => {
    const id = scriptIdOption(this.options());
    return id ? this.languageScripts().find(script => String(script.id) === id) : undefined;
  });

  choose(id: string): void {
    const script = this.languageScripts().find(s => String(s.id) === id);
    this.selectionChange.emit(script ? scriptSelection(script) : { uri: '', options: '' });
  }

  /** Makes a Script named `<Flow> <Language>` with the language's starter, and selects it. */
  newScript(): void {
    const language = this.language()?.toLowerCase() ?? '';
    const name = uniqueScriptName(`${this.flowName()?.trim() ?? ''} ${this.languageLabel()}`.trim(), this.scripts());
    this.creating.set(true);
    this.createError.set(undefined);
    this.scriptService
      .create({ name, language, content: starterScript(language) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: script => {
          this.creating.set(false);
          this.created.emit(script);
          this.selectionChange.emit(scriptSelection(script));
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createError.set(scriptErrorMessage(error));
        },
      });
  }
}
