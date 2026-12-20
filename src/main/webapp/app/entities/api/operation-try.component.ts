import { ChangeDetectorRef, Component, OnChanges, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, map, of, switchMap, throwError } from 'rxjs';

import { FlowFailure, failureOfError, flowFailureOf } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { isRunShortcut } from 'app/shared/keyboard';
import SendHeadersEditor from 'app/shared/send/send-headers-editor';
import { SendHeader, headersToJson } from 'app/shared/send/send-headers';
import { IApi, IApiOperation, IApiParameter, ITryResponse, handlerFlowQueryParams } from './api.model';
import { ApiService, errorMessage } from './api.service';
import { HandlerFlowState, HandlerFlowsService } from './handler-flows.service';
import { exampleFromSchema } from './schema-from-example';

/**
 * Test panel: calls a saved Operation on its real path on the runtime and shows the answer. Run starts a stopped Handler
 * Flow first, as Run does in the Flow editor; a Draft can't start, so it can't be called. The API editor shows it in
 * Test, and APIs → Send for any Operation, there with headers of the user's own.
 */
@Component({
  selector: 'jhi-operation-try',
  templateUrl: './operation-try.component.html',
  imports: [FormsModule, RouterModule, FontAwesomeModule, SendHeadersEditor],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class OperationTryComponent implements OnChanges {
  readonly api = input.required<IApi>();
  readonly operation = input.required<IApiOperation>();
  /** The Handler Flow's state as the page knows it, to say beforehand that a Draft can't be called. */
  readonly state = input<HandlerFlowState>();
  /** Headers besides the Operation's own header parameters, as on APIs → Send. */
  readonly extraHeaders = input(false);
  /** The Run button under the request; APIs → Send has its own Send in its toolbar. */
  readonly sendButton = input(true);

  /** Send started or resumed the Handler Flow: its status changed. */
  readonly started = output<void>();

  values: Record<string, string> = {};
  body = '';
  headers: SendHeader[] = [];
  sending = false;
  result?: ITryResponse;
  error?: string;

  readonly handlerFlowQueryParams = handlerFlowQueryParams;

  private readonly apiService = inject(ApiService);
  private readonly flowService = inject(FlowService);
  private readonly handlerFlows = inject(HandlerFlowsService);
  private readonly modals = inject(NgbModal);
  /** OnPush: what a request answers is shown once it is marked. */
  private readonly cdr = inject(ChangeDetectorRef);
  private shownId?: number;

  ngOnChanges(): void {
    const operation = this.operation();
    if (operation.id !== this.shownId) {
      // Another Operation starts empty; the same one, read again after a save or a start, keeps what was typed.
      this.shownId = operation.id;
      this.values = {};
      this.body = exampleBody(operation);
      this.result = undefined;
      this.error = undefined;
    }
  }

  get hasBody(): boolean {
    return this.operation().method !== 'GET' && this.operation().method !== 'HEAD';
  }

  key(parameter: IApiParameter): string {
    return `${parameter.in}:${parameter.name}`;
  }

  /** Ctrl+Enter (Cmd+Enter) sends, also while typing; a dialog on top of the page keeps the key. */
  onKeydown(event: KeyboardEvent): void {
    if (isRunShortcut(event) && !this.modals.hasOpenModals()) {
      event.preventDefault();
      this.send();
    }
  }

  send(): void {
    if (this.sending) {
      return;
    }
    const api = this.api();
    const operation = this.operation();
    const valuesIn = (where: IApiParameter['in']): Record<string, string> =>
      Object.fromEntries(operation.parameters.filter(p => p.in === where).map(p => [p.name, this.values[this.key(p)] ?? '']));
    this.sending = true;
    this.result = undefined;
    this.error = undefined;
    this.startHandlerFlow(api, operation)
      .pipe(
        switchMap(() =>
          this.apiService.tryOperation(api.id!, operation.id!, {
            pathParameters: valuesIn('path'),
            query: valuesIn('query'),
            headers: { ...(this.extraHeaders() ? headersToJson(this.headers) : {}), ...valuesIn('header') },
            body: this.hasBody ? this.body || undefined : undefined,
          }),
        ),
      )
      .subscribe({
        next: result => {
          this.sending = false;
          this.result = result;
          this.cdr.markForCheck();
        },
        error: (error: unknown) => {
          this.sending = false;
          this.error = error instanceof Error ? error.message : errorMessage(error);
          this.cdr.markForCheck();
        },
      });
  }

  responseHeaders(result: ITryResponse): { name: string; value: string }[] {
    return Object.entries(result.headers)
      .filter(([name]) => name !== ':status')
      .map(([name, value]) => ({ name, value }));
  }

  /** Makes the Handler Flow run: it is read fresh, as it may have been started or stopped elsewhere. */
  private startHandlerFlow(api: IApi, operation: IApiOperation): Observable<unknown> {
    const flowId = operation.handlerFlowId;
    if (!flowId) {
      return of(undefined);
    }
    return this.handlerFlows.state(api, operation).pipe(
      switchMap(state => {
        if (state.status === 'active') {
          return of(undefined);
        }
        if (state.draft) {
          return throwError(() => new Error(`The Handler Flow ${operation.handlerFlowName} is a Draft: finish it to call this Operation.`));
        }
        const start = state.status === 'paused' ? this.flowService.resume(flowId) : this.flowService.configureAndStart(flowId);
        return start.pipe(
          // The runtime says why a Flow didn't start in its answer, also when that answer is an error.
          catchError((error: HttpErrorResponse) => throwError(() => startFailed(operation, failureOfError(error.error)))),
          map(response => {
            const failure = flowFailureOf(response.body);
            if (failure) {
              throw startFailed(operation, failure);
            }
            this.started.emit();
          }),
        );
      }),
    );
  }
}

function startFailed(operation: IApiOperation, failure: FlowFailure): Error {
  return new Error(`The Handler Flow ${operation.handlerFlowName} could not be started. ${failure.summary}`);
}

/** The request schema's example, as a body to start from. */
function exampleBody(operation: IApiOperation): string {
  if (!operation.requestSchema) {
    return '';
  }
  try {
    return JSON.stringify(exampleFromSchema(JSON.parse(operation.requestSchema)), null, 2);
  } catch {
    return '';
  }
}
