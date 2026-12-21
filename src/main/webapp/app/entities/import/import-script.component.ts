import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { errorMessage } from 'app/entities/api/api.service';
import { EditorPath, EditorPathPart } from 'app/shared/editor';

import { DEFAULT_SCRIPT_LANGUAGE, SCRIPT_LANGUAGES } from 'app/entities/script/script-language';

import { baseName, languageOfFile } from './import-files';
import { ImportService } from './import.service';
import { ImportSourceComponent } from './import-source.component';

/** Import a script file as a new Script, which a code Step in any Flow can use, and open it in the Script editor. */
@Component({
  selector: 'jhi-import-script',
  templateUrl: './import-script.component.html',
  styleUrl: './import.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [FormsModule, FontAwesomeModule, ImportSourceComponent, EditorPath],
})
export class ImportScriptComponent {
  private readonly importService = inject(ImportService);

  readonly path: EditorPathPart[] = [{ label: 'Import', link: '/import' }];

  readonly languages = SCRIPT_LANGUAGES;

  readonly text = signal('');
  readonly fileName = signal<string | undefined>(undefined);
  readonly language = signal(DEFAULT_SCRIPT_LANGUAGE);
  readonly name = signal('');
  readonly importing = signal(false);
  readonly error = signal<string | undefined>(undefined);
  readonly canImport = computed(() => !!this.text().trim() && !this.importing());

  /** A chosen file suggests the language by its extension, and names the Script unless the user already did. */
  onFileChosen(file: File): void {
    const language = languageOfFile(file.name);
    if (language) {
      this.language.set(language);
    }
    if (!this.name().trim()) {
      this.name.set(baseName(file.name));
    }
  }

  start(): void {
    this.error.set(undefined);
    this.importing.set(true);
    this.importService.importScript(this.text(), this.language(), this.name()).subscribe({
      next: script => {
        this.importing.set(false);
        void this.importService.openScript(script);
      },
      error: (error: unknown) => {
        this.importing.set(false);
        this.error.set(`Couldn't import ${this.fileName() ?? 'the script'}: ${errorMessage(error)}`);
      },
    });
  }
}
