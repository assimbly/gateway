import { ChangeDetectorRef, Component, OnChanges, SimpleChanges, inject, output, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { CodemirrorModule } from '@ctrl/ngx-codemirror';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { NgSelectModule } from '@ng-select/ng-select';
import { Observable, tap } from 'rxjs';

import { ThemeService } from 'app/core/theme';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import {
  DEFAULT_MEDIA_TYPE,
  IApi,
  IApiDeclaredResponse,
  IApiOperation,
  IApiParameter,
  METHODS,
  PARAMETER_TYPES,
  handlerFlowQueryParams,
} from './api.model';
import { ApiService, errorMessage } from './api.service';
import { HandlerFlowState } from './handler-flows.service';
import { tidyPath, withPathParameters } from './path-parameters';
import { schemaFromExampleText } from './schema-from-example';

/** Where a schema is edited: the request, or the Declared response at this index. */
type SchemaTarget = 'request' | number;

/** The parts of the panel, one shown at a time so the form stays short. */
type OperationTab = 'general' | 'parameters' | 'request' | 'responses';

/**
 * An Operation beside the API editor's list of Operations, in Design: its contract (method, path, parameters, media
 * types, request schema and Declared responses), each on a tab of its own, and Open Handler Flow. The editor's Save
 * saves it, with `saveRequest`; calling it is in the editor's Test mode. Path parameters follow the path as it is typed.
 */
@Component({
  selector: 'jhi-operation-panel',
  templateUrl: './operation-panel.component.html',
  imports: [NgTemplateOutlet, FormsModule, RouterModule, FontAwesomeModule, CodemirrorModule, NgSelectModule],
})
export class OperationPanelComponent implements OnChanges {
  readonly api = input.required<IApi>();
  /** The Operation to edit; none for a new one. */
  readonly operation = input<IApiOperation>();
  readonly state = input<HandlerFlowState>();
  /** The full URL the Operation is served on, once known; its path links to it. */
  readonly url = input<string>();

  readonly deleted = output<void>();

  private readonly apiService = inject(ApiService);
  private readonly themeService = inject(ThemeService);
  private readonly modalService = inject(NgbModal);
  /** The panel is OnPush: what a request answers is shown once it is marked. */
  private readonly cdr = inject(ChangeDetectorRef);

  readonly methods = METHODS;
  readonly parameterTypes = PARAMETER_TYPES;
  /** The common media types to pick from; another one can be typed. */
  readonly mediaTypes = [
    'application/json',
    'application/xml',
    'text/plain',
    'text/csv',
    'text/html',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
    'application/octet-stream',
  ];
  /** A typed media type is used as it is, as a plain value like the listed ones. */
  readonly addMediaType = (term: string): string => term.trim();
  readonly tabs: { id: OperationTab; label: string; icon: string }[] = [
    { id: 'general', label: 'General', icon: 'sliders' },
    { id: 'parameters', label: 'Parameters', icon: 'list' },
    { id: 'request', label: 'Request', icon: 'arrow-right' },
    { id: 'responses', label: 'Responses', icon: 'arrow-left' },
  ];

  activeTab: OperationTab = 'general';

  draft!: IApiOperation;
  /** The draft a new Operation starts as, to tell whether the user changed it. */
  private newDraft?: string;
  saving = false;
  message?: string;

  /** The schema whose "Generate from example JSON" is open, with the example typed so far. */
  exampleFor?: SchemaTarget;
  exampleText = '';
  exampleError?: string;
  /** The Declared responses whose schema editor is open, by index. */
  openSchemas = new Set<number>();

  /** The Operation shown last; another one starts on General again, a save of the same one keeps the tab. */
  private shownId?: number;
  private optionsTheme = '';
  private optionsCache?: Record<string, unknown>;

  get isNew(): boolean {
    return !this.operation()?.id;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['operation'] && this.draft) {
      // The same Operation with, say, its Handler Flow's status read again: what is being typed stays.
      return;
    }
    const operation = this.operation();
    if (operation?.id === undefined || operation.id !== this.shownId) {
      this.activeTab = 'general';
    }
    this.shownId = operation?.id;
    this.draft = operation
      ? structuredClone(operation)
      : {
          method: 'GET',
          path: '/',
          parameters: [],
          declaredResponses: [],
          requestMediaType: DEFAULT_MEDIA_TYPE,
          responseMediaType: DEFAULT_MEDIA_TYPE,
        };
    this.newDraft = operation ? undefined : JSON.stringify(this.draft);
    this.message = undefined;
    this.exampleFor = undefined;
    this.openSchemas = new Set();
  }

  /** The open tab's name over its card, in capitals like the cards of the Flow editor. */
  tabTitle(): string {
    return this.tabs.find(tab => tab.id === this.activeTab)!.label.toUpperCase();
  }

  jsonEditorOptions(): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    if (!this.optionsCache || this.optionsTheme !== theme) {
      this.optionsTheme = theme;
      this.optionsCache = { mode: { name: 'javascript', json: true }, lineNumbers: true, lineWrapping: true, theme };
    }
    return this.optionsCache;
  }

  onPathChange(path: string): void {
    this.draft.path = path;
    this.draft.parameters = withPathParameters(path, this.draft.parameters);
  }

  /**
   * On leaving the Path field, and before a save: a path the user typed gets its one leading / and loses doubled
   * slashes, so `/{name}` pasted after the / of a new Operation is `/{name}`. A saved path they didn't touch stays.
   */
  tidyDraftPath(): void {
    const tidy = tidyPath(this.draft.path);
    if (tidy !== this.draft.path && this.draft.path !== this.operation()?.path) {
      this.onPathChange(tidy);
    }
  }

  addParameter(): void {
    this.draft.parameters = [...this.draft.parameters, { name: '', in: 'query', type: 'string', required: false }];
  }

  removeParameter(parameter: IApiParameter): void {
    this.draft.parameters = this.draft.parameters.filter(p => p !== parameter);
  }

  addResponse(): void {
    const used = new Set(this.draft.declaredResponses.map(r => r.status));
    const status = ['200', '201', '204', '400', '404'].find(s => !used.has(s)) ?? '';
    this.draft.declaredResponses = [...this.draft.declaredResponses, { status, description: '' }];
  }

  removeResponse(response: IApiDeclaredResponse): void {
    this.draft.declaredResponses = this.draft.declaredResponses.filter(r => r !== response);
    this.openSchemas = new Set();
  }

  toggleSchema(index: number): void {
    const open = new Set(this.openSchemas);
    if (!open.delete(index)) {
      open.add(index);
    }
    this.openSchemas = open;
  }

  openExample(target: SchemaTarget): void {
    this.exampleFor = this.exampleFor === target ? undefined : target;
    this.exampleText = '';
    this.exampleError = undefined;
  }

  generateSchema(): void {
    const result = schemaFromExampleText(this.exampleText);
    if ('error' in result) {
      this.exampleError = result.error;
      return;
    }
    if (this.exampleFor === 'request') {
      this.draft.requestSchema = result.schema;
    } else if (typeof this.exampleFor === 'number') {
      this.draft.declaredResponses[this.exampleFor].schema = result.schema;
      this.openSchemas = new Set([...this.openSchemas, this.exampleFor]);
    }
    this.exampleFor = undefined;
  }

  /** Saves the Operation, for the editor's Save; a failure is for the editor to show. */
  saveRequest(): Observable<IApiOperation> {
    // a save with Ctrl+S comes while the Path field still has the cursor
    this.tidyDraftPath();
    this.saving = true;
    this.message = undefined;
    const request = this.isNew
      ? this.apiService.createOperation(this.api().id!, this.draft)
      : this.apiService.updateOperation(this.api().id!, this.draft);
    return request.pipe(
      tap({
        next: () => {
          this.saving = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.saving = false;
          this.cdr.markForCheck();
        },
      }),
    );
  }

  delete(): void {
    const operation = this.operation()!;
    const message = `Delete Operation '${operation.method} ${operation.fullPath}'? Its Handler Flow ${operation.handlerFlowName} is deleted too. This cannot be undone.`;
    void confirmChoice(this.modalService, 'Delete Operation', message, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice !== 'delete') {
        return;
      }
      this.apiService.deleteOperation(this.api().id!, operation.id!).subscribe({
        next: () => this.deleted.emit(),
        error: error => {
          this.message = errorMessage(error);
          this.cdr.markForCheck();
        },
      });
    });
  }

  readonly handlerFlowQueryParams = handlerFlowQueryParams;

  /**
   * Whether there is something to save: a contract that differs from the saved one, or a new Operation the user filled
   * in. One added and left as it is has nothing to save, so it doesn't become a `GET /` with a Handler Flow on its own.
   */
  hasUnsavedChanges(): boolean {
    const operation = this.operation();
    return JSON.stringify(this.draft) !== (operation ? JSON.stringify(operation) : this.newDraft);
  }
}
