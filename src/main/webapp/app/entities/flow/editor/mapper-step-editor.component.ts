import { Component, OnChanges, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { IDataMapping, formatMimeBadge } from 'app/entities/mapper/mapper.model';

export interface MapperStepSelection {
  uri: string;
  options: string;
}

/** Extracts `mapperId` from a Step's `key=value&...` options string. */
export function parseMapperIdOption(options: string | null | undefined): string {
  if (!options) {
    return '';
  }
  for (const part of options.split('&')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx) === 'mapperId') {
      return part.slice(idx + 1).trim();
    }
  }
  return '';
}

/** The id of the mapping a Mapper Step uses, by its `mapperId` option, its `mapper-<id>` path or its name; '' when it is none of `mappings`. */
export function selectedMapperId(mappings: IDataMapping[], uri: string | null | undefined, options: string | null | undefined): string {
  const known = (id: string): boolean => mappings.some(m => m.id != null && String(m.id) === id);
  const idFromOptions = parseMapperIdOption(options);
  if (idFromOptions && known(idFromOptions)) {
    return idFromOptions;
  }

  const uriValue = (uri ?? '').trim();
  if (uriValue) {
    const idMatch = /^mapper-(\d+)$/i.exec(uriValue);
    if (idMatch && known(idMatch[1])) {
      return idMatch[1];
    }
    const byName = mappings.find(m => m.name === uriValue) ?? mappings.find(m => m.name.toLowerCase() === uriValue.toLowerCase());
    if (byName?.id != null) {
      return String(byName.id);
    }
  }

  return '';
}

/**
 * The right-hand panel for a Mapper Step: lets the user pick a saved DataSonnet mapping from Mapper
 * and open the Visual Data Mapper editor directly to edit it.
 */
@Component({
  selector: 'jhi-mapper-step-editor',
  templateUrl: './mapper-step-editor.component.html',
  imports: [FormsModule, RouterLink, FontAwesomeModule],
})
export class MapperStepEditorComponent implements OnChanges {
  readonly uri = input<string | null>();
  readonly options = input<string | null>();
  readonly mappings = input<IDataMapping[]>([]);
  readonly problem = input<string>();
  readonly deletable = input(false);
  /** The saved Flow of the Step, which the Mapper editor's path leads back to; a new Flow has none yet. */
  readonly flowId = input<number>();

  readonly selectionChange = output<MapperStepSelection>();
  readonly remove = output();

  selectedMapperId = '';

  ngOnChanges(): void {
    this.selectedMapperId = selectedMapperId(this.mappings(), this.uri(), this.options());
  }

  get selectedMapping(): IDataMapping | undefined {
    if (!this.selectedMapperId) {
      return undefined;
    }
    return this.mappings().find(m => m.id != null && String(m.id) === this.selectedMapperId);
  }

  get missingReference(): string | undefined {
    if (this.selectedMapping) {
      return undefined;
    }
    const configured = (this.uri() ?? '').trim() || parseMapperIdOption(this.options());
    return configured || undefined;
  }

  formatMime(mimeType: string | undefined | null): string {
    return formatMimeBadge(mimeType);
  }

  emit(): void {
    const selected = this.selectedMapping;
    if (!selected?.id) {
      this.selectionChange.emit({ uri: '', options: '' });
      return;
    }
    this.selectionChange.emit({
      uri: selected.name,
      options: `mapperId=${selected.id}`,
    });
  }
}
