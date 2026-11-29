import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AlertService } from 'app/core/util/alert.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { SendTemplateService } from 'app/shared/send/send-template.service';

import { IApi, IApiOperation } from './api.model';
import { ApiService } from './api.service';
import { HandlerFlowState, HandlerFlowsService } from './handler-flows.service';
import { OperationTryComponent } from './operation-try.component';

describe('Try it', () => {
  const operation: IApiOperation = {
    id: 8,
    method: 'POST',
    path: '/{id}',
    fullPath: '/customers/{id}',
    handlerFlowId: 40,
    handlerFlowName: 'updateCustomer',
    parameters: [
      { name: 'id', in: 'path', type: 'string', required: true },
      { name: 'X-Trace', in: 'header', type: 'string', required: false },
    ],
    declaredResponses: [],
  };
  const api: IApi = { id: 5, name: 'Customers', basePath: '/customers', operations: [operation] };
  const answer = {
    status: 200,
    headers: { ':status': '200', 'content-type': 'text/plain' },
    body: 'ok',
    durationMillis: 12,
    url: 'http://x/customers/7',
  };

  let fixture: ComponentFixture<OperationTryComponent>;
  let handlerState: HandlerFlowState;
  let apiService: { tryOperation: jest.Mock };
  let flowService: { configureAndStart: jest.Mock; resume: jest.Mock };

  beforeEach(() => {
    handlerState = { status: 'inactive', draft: false };
    apiService = { tryOperation: jest.fn(() => of(answer)) };
    flowService = {
      configureAndStart: jest.fn(() => of({ body: '{"flow": {"event": "started"}}' })),
      resume: jest.fn(() => of({ body: '{"flow": {"event": "resumed"}}' })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: apiService },
        { provide: FlowService, useValue: flowService },
        { provide: HandlerFlowsService, useValue: { state: () => of(handlerState) } },
        { provide: SendTemplateService, useValue: {} },
        { provide: AlertService, useValue: {} },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(OperationTryComponent);
    fixture.componentRef.setInput('api', api);
    fixture.componentRef.setInput('operation', operation);
    fixture.detectChanges();
  });

  const text = (selector: string): string | undefined =>
    fixture.nativeElement.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

  it('starts a stopped Handler Flow, then calls the Operation with what was filled in, and shows the answer', () => {
    const started = jest.fn();
    fixture.componentInstance.started.subscribe(started);
    fixture.componentInstance.values = { 'path:id': '7', 'header:X-Trace': 'abc' };
    fixture.componentInstance.body = '{"name": "Ann"}';

    fixture.nativeElement.querySelector('[data-cy="try-send"]').click();
    fixture.detectChanges();

    expect(flowService.configureAndStart).toHaveBeenCalledWith(40);
    expect(started).toHaveBeenCalled();
    expect(apiService.tryOperation).toHaveBeenCalledWith(5, 8, {
      pathParameters: { id: '7' },
      query: {},
      headers: { 'X-Trace': 'abc' },
      body: '{"name": "Ann"}',
    });
    expect(text('[data-cy="try-result"]')).toContain('in 12 ms');
    expect(fixture.nativeElement.querySelector('[data-cy="try-result"] strong').textContent).toBe('200');
    expect(text('[data-cy="try-result"]')).toContain('content-type');
    expect(text('[data-cy="try-result"]')).not.toContain(':status');
  });

  it('calls a running Handler Flow at once, on Ctrl+Enter too, and resumes a paused one', () => {
    handlerState = { status: 'active', draft: false };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true }));
    expect(flowService.configureAndStart).not.toHaveBeenCalled();
    expect(apiService.tryOperation).toHaveBeenCalledTimes(1);

    handlerState = { status: 'paused', draft: false };
    fixture.componentInstance.send();
    expect(flowService.resume).toHaveBeenCalledWith(40);
    expect(apiService.tryOperation).toHaveBeenCalledTimes(2);
  });

  it("doesn't call an Operation whose Handler Flow is a Draft, and says how to go on", () => {
    handlerState = { status: 'inactive', draft: true };
    fixture.componentRef.setInput('state', handlerState);
    fixture.detectChanges();
    expect(text('[data-cy="try-draft"]')).toContain('Finish updateCustomer');

    fixture.componentInstance.send();
    fixture.detectChanges();

    expect(flowService.configureAndStart).not.toHaveBeenCalled();
    expect(apiService.tryOperation).not.toHaveBeenCalled();
    expect(text('[data-cy="try-error"]')).toBe('The Handler Flow updateCustomer is a Draft: finish it to call this Operation.');
  });

  it("says why the Handler Flow didn't start, and doesn't call the Operation", () => {
    const failed = JSON.stringify({ flow: { status: 'failed', message: 'Port 9000 is in use.' } });
    flowService.configureAndStart.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500, error: failed })));

    fixture.componentInstance.send();
    fixture.detectChanges();

    expect(apiService.tryOperation).not.toHaveBeenCalled();
    expect(text('[data-cy="try-error"]')).toBe('The Handler Flow updateCustomer could not be started. Port 9000 is in use.');
  });

  it('sends headers of the user and leaves Send to the page, on APIs → Send', () => {
    handlerState = { status: 'active', draft: false };
    fixture.componentRef.setInput('extraHeaders', true);
    fixture.componentRef.setInput('sendButton', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-cy="try-send"]')).toBeNull();
    fixture.componentInstance.headers = [
      { key: 'Authorization', value: 'Bearer t' },
      { key: 'X-Trace', value: 'from the row' },
    ];
    fixture.componentInstance.values = { 'header:X-Trace': 'from the parameter' };

    fixture.componentInstance.send();

    expect(apiService.tryOperation.mock.calls[0][2].headers).toEqual({ Authorization: 'Bearer t', 'X-Trace': 'from the parameter' });
  });

  it('keeps what was typed when the same Operation is read again, and starts empty for another one', () => {
    fixture.componentInstance.values = { 'path:id': '7' };
    fixture.componentRef.setInput('operation', { ...operation });
    fixture.detectChanges();
    expect(fixture.componentInstance.values).toEqual({ 'path:id': '7' });

    fixture.componentRef.setInput('operation', { ...operation, id: 9 });
    fixture.detectChanges();
    expect(fixture.componentInstance.values).toEqual({});
  });
});
