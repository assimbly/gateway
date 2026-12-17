import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { scriptLanguageLabel, starterScript } from 'app/entities/script/script-language';
import { IScript } from 'app/entities/script/script.model';
import { ScriptService, scriptErrorMessage } from 'app/entities/script/script.service';

import { scriptIdOption } from './code-step';

export interface ScriptStepSelection {
  uri: string;
  options: string;
}

/** The side panel of a code Step: which Script of its language it runs, and the way to that Script's editor. */
@Component({
  selector: 'jhi-script-step-editor',
  templateUrl: './script-step-editor.component.html',
  imports: [RouterLink, FontAwesomeModule],
})
export class ScriptStepEditorComponent {
  private readonly scriptService = inject(ScriptService);
  private readonly destroyRef = inject(DestroyRef);

  /** The Step's Component, which is the language of its Script. */
  readonly language = input<string | null>();
  readonly uri = input<string | null>();
  readonly options = input<string | null>();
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

  readonly creating = signal(false);
  readonly createError = signal<string | undefined>(undefined);

  readonly languageLabel = computed(() => scriptLanguageLabel(this.language()?.toLowerCase()));
  readonly languageScripts = computed(() => {
    const language = this.language()?.toLowerCase();
    return this.scripts()
      .filter(script => script.language?.toLowerCase() === language)
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  readonly selectedScript = computed(() => {
    const id = scriptIdOption(this.options());
    return id ? this.languageScripts().find(script => String(script.id) === id) : undefined;
  });
  /** What the Step still calls a Script that is gone: its name in the path, or else its id. */
  readonly missingScript = computed(() => {
    const id = scriptIdOption(this.options());
    return id && !this.selectedScript() ? this.uri()?.trim() || id : undefined;
  });

  choose(id: string): void {
    const script = this.languageScripts().find(s => String(s.id) === id);
    this.selectionChange.emit(script ? selectionOf(script) : { uri: '', options: '' });
  }

  newScript(): void {
    const language = this.language()?.toLowerCase() ?? '';
    this.creating.set(true);
    this.createError.set(undefined);
    this.scriptService
      .create({ name: this.freeName(), language, content: starterScript(language) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: script => {
          this.creating.set(false);
          this.created.emit(script);
          this.selectionChange.emit(selectionOf(script));
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createError.set(scriptErrorMessage(error));
        },
      });
  }

  /** `<Flow> <Language>`, numbered when a Script of any language has that name already: names are unique whatever the case. */
  private freeName(): string {
    const base = `${this.flowName()?.trim() ?? ''} ${this.languageLabel()}`.trim();
    const taken = new Set(this.scripts().map(script => script.name.toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      name = `${base} ${n}`;
    }
    return name;
  }
}

function selectionOf(script: IScript): ScriptStepSelection {
  return { uri: script.name, options: `scriptId=${script.id}` };
}
